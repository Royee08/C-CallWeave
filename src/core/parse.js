const vscode = require('vscode');
const { compileExcludes } = require('./exclude');
const fs = require('fs').promises;
const path = require('path');
const { print } = require('../frame/channel');
const { getDatabaseManager } = require('./database');
const { getParserManager } = require('./parser');

/** @typedef {import('./database').FunctionDefinition} FunctionDefinition */
/** @typedef {import('./database').FunctionDefinitions} FunctionDefinitions */
/** @typedef {import('./database').FunctionCalls} FunctionCalls */

/**
 * 递归遍历目录并解析代码文件
 * @param {string} dir 要扫描的目录路径
 * @param {boolean} forceRescan 是否强制重新扫描
 * @param {((current: number, total: number, filename: string) => void) | null} progressCallback 进度回调函数 (current, total, filename)
 */
async function traverseDirectory(dir, forceRescan = false, progressCallback = null) {
    const dbManager = getDatabaseManager();
    const parserManager = getParserManager();
    const config = vscode.workspace.getConfiguration('callweave', vscode.Uri.file(dir));
    const excludes = compileExcludes(config.get('exclude', {}));
    if (!forceRescan && await dbManager.getExcludeSignature() !== excludes.signature) {
        print('info', 'Exclude patterns changed. Rebuilding index.');
        forceRescan = true;
    }

    /** @type {FunctionDefinitions} */
    let functionDefinitions = Object.create(null);
    /** @type {FunctionCalls} */
    let functionCalls = Object.create(null);
    let lastScanTime = 0;

    // 加载已有数据和上次扫描时间戳
    if (!forceRescan) {
        try {
            functionDefinitions = Object.assign(Object.create(null), await dbManager.getAllDefinitions());
            functionCalls = Object.assign(Object.create(null), await dbManager.getAllCalls());
            lastScanTime = await dbManager.getLastScanTime();
        } catch(error) {
            // 文件不存在时强制全量扫描
            forceRescan = true;
            print('error', 'Failed to load existing database, performing full scan.', error);
        }
    }

    // 处理单个文件
    /**
     * @param {string} filePath 文件的绝对路径
     */
    async function processFile(filePath) {
        // 相对路径以扫描根目录为基准，与数据库中保存的 filePath 保持一致
        const relativePath = path.relative(dir, filePath);

        // 使用新的解析器解析文件
        try {
            const parseResult = await parserManager.parseFile(filePath);
            
            // 记录函数定义
            for (const funcDef of parseResult.functionDefinitions) {
                (functionDefinitions[funcDef.name] ||= []).push({
                    filePath: relativePath,
                    lineNumber: funcDef.lineNumber
                });
            }

            // 记录调用关系
            for (const funcCall of parseResult.functionCalls) {
                (functionCalls[funcCall.callee] ||= { calledBy: [] }).calledBy.push({
                    caller: funcCall.caller,
                    filePath: relativePath,
                    lineNumber: funcCall.lineNumber
                });
            }
        } catch (error) {
            print('warning', `Failed to parse file: ${filePath}`, error);
        }
    }

    // 辅助函数：清理已删除文件的数据
    /**
     * @param {Record<string, any>} dataSet 定义表或调用表
     * @param {Set<string>} existingFiles 现存的相对路径集合
     */
    function cleanupDeletedFiles(dataSet, existingFiles) {
        for (const key in dataSet) {
            if (Array.isArray(dataSet[key])) {
                // 清理已删除文件的定义
                dataSet[key] = dataSet[key].filter(def =>
                    existingFiles.has(def.filePath)
                );
            } else if (dataSet[key]?.calledBy) {
                // 清理已删除文件的调用记录
                dataSet[key].calledBy = dataSet[key].calledBy.filter((/** @type {{ filePath: string }} */ call) =>
                    existingFiles.has(call.filePath)
                );
            }

            // 清理空数据
            if ((Array.isArray(dataSet[key]) && dataSet[key].length === 0) ||
                (dataSet[key]?.calledBy && dataSet[key].calledBy.length === 0)) {
                delete dataSet[key];
            }
        }
    }

    // 上次扫描后未改动的文件，可直接保留其记录
    const unchangedFiles = new Set();
    /** @type {string[]} */
    const filesToProcess = [];

    // 第一遍扫描：收集所有文件
    /**
     * @param {string} startDir 起始目录
     */
    async function collectFiles(startDir) {
        const dirStack = [startDir];
        const visitedPaths = new Set();
        
        while (dirStack.length > 0) {
            const currentDir = dirStack.pop();
            if (!currentDir) {
                continue;
            }

            try {
                const realPath = await fs.realpath(currentDir);
                
                if (visitedPaths.has(realPath)) {
                    continue;
                }
                
                visitedPaths.add(realPath);
                
                const entries = await fs.readdir(currentDir, { withFileTypes: true });
                for (const entry of entries) {
                    const fullPath = path.join(currentDir, entry.name);
                    
                    if (!entry.isDirectory() && !parserManager.isSupported(fullPath)) continue;
                    const relativePath = path.relative(dir, fullPath);
                    if (excludes.matches(relativePath, entry.isDirectory())) continue;
                    if (entry.isDirectory()) {
                        dirStack.push(fullPath);
                    } else {
                        const stats = await fs.stat(fullPath);
                        if (forceRescan || stats.mtimeMs > lastScanTime) {
                            filesToProcess.push(fullPath);
                        } else {
                            unchangedFiles.add(relativePath);
                        }
                    }
                }
            } catch (error) {
                print('warning', `Error processing directory ${currentDir}:`, error);
            }
        }
    }

    print('info', 'Starting function scan.');
    // 第一遍：收集文件
    await collectFiles(dir);
    
    // 一次性移除已删除、排除及待重解析的旧记录，避免每处理一个文件都遍历全库。
    if (!forceRescan) {
        cleanupDeletedFiles(functionDefinitions, unchangedFiles);
        cleanupDeletedFiles(functionCalls, unchangedFiles);
    }
    const totalFiles = filesToProcess.length;
    print('info', `Found ${totalFiles} files to process.`);
    
    // 第二遍：处理文件并报告进度
    for (let i = 0; i < filesToProcess.length; i++) {
        await processFile(filesToProcess[i]);
        
        // 调用进度回调
        if (progressCallback) {
            const fileName = path.basename(filesToProcess[i]);
            progressCallback(i + 1, totalFiles, fileName);
        }
        
        // 每处理10个文件，让出控制权，避免阻塞UI线程
        if (i % 10 === 0) {
            await new Promise(resolve => setImmediate(resolve));
        }
    }

    print('info', 'Saving results.');
    // 使用DatabaseManager保存结果
    await dbManager.saveAll(functionDefinitions, functionCalls, excludes.signature);
}

/**
 * 查询函数定义信息
 * @param {string} functionName 要查询的函数名
 * @returns {Promise<FunctionDefinition[]>} 函数定义位置数组
 */
async function getFunctionDefinition(functionName) {
    const dbManager = getDatabaseManager();
    return await dbManager.getFunctionDefinitions(functionName);
}

module.exports = {
    traverseDirectory,
    getFunctionDefinition
};

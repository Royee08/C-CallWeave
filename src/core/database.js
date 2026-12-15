const fs = require('fs').promises;
const path = require('path');
const { getProjectDatabasePath } = require('./project');
const { print } = require('../frame/channel');

/**
 * 函数定义位置
 * @typedef {Object} FunctionDefinition
 * @property {string} filePath 相对于工作区根目录的文件路径
 * @property {number} lineNumber 行号
 */

/**
 * 函数调用点
 * @typedef {Object} CallerInfo
 * @property {string} caller 调用者函数名
 * @property {string} filePath 相对于工作区根目录的文件路径
 * @property {number} lineNumber 行号
 */

/**
 * 函数定义表，以函数名为键
 * @typedef {Record<string, FunctionDefinition[]>} FunctionDefinitions
 */

/**
 * 函数调用表，以被调用函数名为键
 * @typedef {Record<string, { calledBy: CallerInfo[] }>} FunctionCalls
 */

/**
 * 内存缓存
 * @typedef {Object} DatabaseCache
 * @property {FunctionDefinitions | null} functionDefinitions
 * @property {FunctionCalls | null} functionCalls
 * @property {string} excludeSignature
 * @property {number | null} lastScanTime
 */

/**
 * 数据库管理器 - 统一管理数据访问和缓存
 */
class DatabaseManager {
    constructor() {
        /** @type {DatabaseCache} */
        this.cache = {
            functionDefinitions: null,
            functionCalls: null,
            excludeSignature: '[]',
            lastScanTime: null
        };
        this.outgoing = null;
        this.cacheTimestamp = 0;
        this.fileNames = {
            definitions: 'function_definitions.json',
            calls: 'function_calls.json',
            timestamp: 'last_scan_timestamp.json'
        };
    }

    /**
     * 清空缓存
     */
    clearCache() {
        this.cache = {
            functionDefinitions: null,
            functionCalls: null,
            excludeSignature: '[]',
            lastScanTime: null
        };
        this.outgoing = null;
        this.cacheTimestamp = 0;
        print('debug', 'Cache cleared.');
    }

    /**
     * 检查缓存是否有效
     * @returns {boolean}
     */
    isCacheValid() {
        const cacheAge = Date.now() - this.cacheTimestamp;
        const maxAge = 5 * 60 * 1000; // 5分钟缓存有效期
        return this.cache.functionDefinitions !== null && cacheAge < maxAge;
    }

    /**
     * 加载所有数据到缓存
     * @param {boolean} forceReload 是否强制重新加载
     */
    async loadCache(forceReload = false) {
        if (!forceReload && this.isCacheValid()) {
            print('debug', 'Using cached data.');
            return;
        }

        try {
            const dbPath = await getProjectDatabasePath();
            
            // 并行加载所有数据
            const [defData, callData, timeData] = await Promise.all([
                fs.readFile(path.join(dbPath, this.fileNames.definitions), 'utf-8').catch(() => '{}'),
                fs.readFile(path.join(dbPath, this.fileNames.calls), 'utf-8').catch(() => '{}'),
                fs.readFile(path.join(dbPath, this.fileNames.timestamp), 'utf-8').catch(() => '{"lastScanTime":0}')
            ]);

            this.cache.functionDefinitions = JSON.parse(defData);
            this.outgoing = null;
            this.cache.functionCalls = JSON.parse(callData);
            const metadata = JSON.parse(timeData);
            this.cache.lastScanTime = metadata.lastScanTime || 0;
            this.cache.excludeSignature = metadata.excludeSignature ?? '[]';
            this.cacheTimestamp = Date.now();

            print('info', 'Database cache loaded successfully.');
        } catch (error) {
            print('error', 'Failed to load database cache.', error);
            // 初始化为空对象，避免后续错误
            this.cache.functionDefinitions = {};
            this.outgoing = null;
            this.cache.functionCalls = {};
            this.cache.lastScanTime = 0;
            this.cache.excludeSignature = '[]';
        }
    }

    /**
     * 排除规则改变时，原先被排除的文件可能早于上次扫描，必须重新收集。
     */
    async getExcludeSignature() {
        await this.loadCache();
        return this.cache.excludeSignature;
    }

    /**
     * 保存所有数据
     * @param {FunctionDefinitions} functionDefinitions 函数定义数据
     * @param {FunctionCalls} functionCalls 函数调用数据
     * @param {string} excludeSignature 本轮生效的排除规则
     */
    async saveAll(functionDefinitions, functionCalls, excludeSignature = '[]') {
        try {
            const dbPath = await getProjectDatabasePath();
            const timestamp = Date.now();

            // 并行保存所有数据
            await Promise.all([
                fs.writeFile(
                    path.join(dbPath, this.fileNames.definitions),
                    JSON.stringify(functionDefinitions, null, 2)
                ),
                fs.writeFile(
                    path.join(dbPath, this.fileNames.calls),
                    JSON.stringify(functionCalls, null, 2)
                ),
                fs.writeFile(
                    path.join(dbPath, this.fileNames.timestamp),
                    JSON.stringify({ lastScanTime: timestamp, excludeSignature }, null, 2)
                )
            ]);

            // 更新缓存
            this.cache.functionDefinitions = functionDefinitions;
            this.outgoing = null;
            this.cache.functionCalls = functionCalls;
            this.cache.lastScanTime = timestamp;
            this.cache.excludeSignature = excludeSignature;
            this.cacheTimestamp = Date.now();

            print('info', 'Database saved successfully.');
        } catch (error) {
            print('error', 'Failed to save database.', error);
            throw error;
        }
    }

    /**
     * 获取函数定义
     * @param {string} functionName 函数名
     * @returns {Promise<FunctionDefinition[]>}
     */
    async getFunctionDefinitions(functionName) {
        try {
            await this.loadCache();
            const definitions = this.cache.functionDefinitions || {};
            const result = definitions[functionName] || [];
            print('debug', `Function definitions for: ${functionName}, count: ${result.length}`);
            return result;
        } catch (error) {
            print('error', 'Failed to get function definitions.', error);
            return [];
        }
    }

    // Derive both directions from one on-disk index. Build the reverse lookup
    // only on the first outgoing query for this snapshot, not per expansion.
    async relations(name, mode, fromFile) {
        await this.loadCache();
        const calls = this.cache.functionCalls || {};
        const definitions = this.cache.functionDefinitions || {};
        function resolve(symbol, file) {
            const defs = Object.hasOwn(definitions, symbol) ? definitions[symbol] : [];
            if (defs.length === 1) return defs[0].filePath;
            if (defs.some(d => d.filePath === file)) return file;
            return null;
        }
        const definitionFile = resolve(name, fromFile);
        if (mode !== 'callees') {
            const sites = (calls[name]?.calledBy || [])
                .filter(site => !definitionFile || (definitions[name]?.length ?? 0) <= 1 ||
                    resolve(name, site.filePath) === definitionFile)
                .map(site => ({
                    name: site.caller, filePath: site.filePath, lineNumber: site.lineNumber, definitionFile: site.filePath
                }));
            return {name, mode: 'callers', definitionFile, sites};
        }
        if (!this.outgoing) {
            const outgoing = new Map();
            for (const [callee, {calledBy}] of Object.entries(calls)) {
                for (const {caller, filePath, lineNumber} of calledBy) {
                    if (!outgoing.has(caller)) outgoing.set(caller, []);
                    outgoing.get(caller).push({name: callee, filePath, lineNumber,
                        definitionFile: resolve(callee, filePath)});
                }
            }
            this.outgoing = outgoing;
        }
        const sites = (this.outgoing.get(name) || [])
            .filter(s => !definitionFile || s.filePath === definitionFile)
            .sort((a,b) => a.filePath.localeCompare(b.filePath) || a.lineNumber - b.lineNumber);
        return {name, mode, definitionFile, sites};
    }

    /**
     * 获取上次扫描时间
     * @returns {Promise<number>}
     */
    async getLastScanTime() {
        try {
            await this.loadCache();
            return this.cache.lastScanTime ?? 0;
        } catch (error) {
            print('error', 'Failed to get last scan time.', error);
            return 0;
        }
    }

    /**
     * 获取所有函数定义数据
     * @returns {Promise<FunctionDefinitions>}
     */
    async getAllDefinitions() {
        await this.loadCache();
        return this.cache.functionDefinitions || {};
    }

    /**
     * 获取所有函数调用数据
     * @returns {Promise<FunctionCalls>}
     */
    async getAllCalls() {
        await this.loadCache();
        return this.cache.functionCalls || {};
    }

    /**
     * 获取数据库统计信息
     * @returns {Promise<Object>}
     */
    async getStatistics() {
        try {
            await this.loadCache();
            const defCount = Object.keys(this.cache.functionDefinitions || {}).length;
            const callCount = Object.keys(this.cache.functionCalls || {}).length;
            
            return {
                functionsCount: defCount,
                callRelationsCount: callCount,
                lastScanTime: this.cache.lastScanTime,
                cacheAge: Date.now() - this.cacheTimestamp
            };
        } catch (error) {
            print('error', 'Failed to get statistics.', error);
            return {
                functionsCount: 0,
                callRelationsCount: 0,
                lastScanTime: 0,
                cacheAge: 0
            };
        }
    }
}

// 单例模式
/** @type {DatabaseManager | null} */
let instance = null;

/**
 * 获取数据库管理器实例
 * @returns {DatabaseManager}
 */
function getDatabaseManager() {
    if (!instance) {
        instance = new DatabaseManager();
    }
    return instance;
}

module.exports = {
    DatabaseManager,
    getDatabaseManager
};

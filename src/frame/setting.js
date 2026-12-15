const vscode = require('vscode');
const path = require('path');

let dataSavePath;
const config = () => vscode.workspace.getConfiguration('callweave');

/** @param {import('vscode').ExtensionContext} context */
function initSetting(context) {
    // Never import, move or remove a previous extension's index.
    const custom = config().get('dataSavePath', '');
    dataSavePath = context.globalStorageUri.fsPath;
    if (!custom) return;
    if (typeof custom === 'string' && path.isAbsolute(custom)) {
        dataSavePath = path.normalize(custom);
    } else {
        vscode.window.showWarningMessage('C CallWeave: 索引目录需要绝对路径，本次使用默认存储目录。');
    }
}

module.exports = {
    initSetting,
    getDataSavePath: () => dataSavePath,
    getAutoInitDatabase: () => config().get('autoInitDatabase', false),
    getRelationPosition: () => config().get('relationsPosition', 'default'),
    getRelationTabMode: () => config().get('relationsTabMode', 'multiple'),
    getAutoUpdateInterval: () => config().get('autoUpdateInterval', 0)
};

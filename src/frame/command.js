const vscode = require('vscode');
const api = require('../core/api');

/**
 * 注册命令
 * @param {vscode.ExtensionContext} context
 * @param {string} commandName
 * @param {any} callback
 */
function registerCommand(context, commandName, callback) {
	let disposable = vscode.commands.registerCommand(commandName, () => callback(context));
	context.subscriptions.push(disposable);
}

/**
 * 初始化命令
 * @param {vscode.ExtensionContext} context
 */
function initCommand(context)
{
	registerCommand(context, 'callweave.init', api.initDatabase);
	registerCommand(context, 'callweave.update', api.updateDatabase);
	registerCommand(context, 'callweave.forceUpdate', api.forceUpdateDatabase);
	registerCommand(context, 'callweave.showRelations', api.showRelations);
	registerCommand(context, 'callweave.showCallees', ctx => api.showRelations(ctx, 'callees'));

	api.autoInitDatabase();
	api.autoUpdateDatabase(context);
}

module.exports = {
	initCommand
}
import * as vscode from "vscode";

export class MantraDebugConfigurationProvider
	implements vscode.DebugConfigurationProvider
{
	resolveDebugConfiguration(
		folder: vscode.WorkspaceFolder | undefined,
		config: vscode.DebugConfiguration
	): vscode.DebugConfiguration {
		if (config.type === undefined) {
			config.type = "mantra";
		}
		if (config.request === undefined) {
			config.request = "launch";
		}
		if (config.name === undefined) {
			config.name = "Mantra Debug";
		}
		if (config.program === undefined) {
			const basePath = folder?.uri.fsPath ?? "${workspaceFolder}";
			config.program = `${basePath}/bin/mantra`;
		}
		if (config.file === undefined) {
			config.file = "${file}";
		}
		if (config.args === undefined) {
			config.args = [];
		}
		return config;
	}
}

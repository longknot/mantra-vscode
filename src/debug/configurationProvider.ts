import * as vscode from "vscode";
import { normalizeResolvedDebugConfiguration } from "./launch";

export class MantraDebugConfigurationProvider
	implements vscode.DebugConfigurationProvider
{
	resolveDebugConfiguration(
		folder: vscode.WorkspaceFolder | undefined,
		config: vscode.DebugConfiguration
	): vscode.DebugConfiguration {
		const workspacePath = folder?.uri.fsPath ?? "${workspaceFolder}";
		return normalizeResolvedDebugConfiguration(config, workspacePath);
	}
}

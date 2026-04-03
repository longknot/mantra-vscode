import * as vscode from "vscode";

export function registerDiagnostics(): vscode.Disposable {
	const collection = vscode.languages.createDiagnosticCollection("mantra");
	return collection;
}

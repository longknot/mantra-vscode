import * as path from "path";
import * as vscode from "vscode";

let mantraTestTerminal: vscode.Terminal | undefined;

function getWorkspaceRoot(): string | undefined {
	return vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
}

function shellQuote(value: string): string {
	return `'${value.replace(/'/g, `'\\''`)}'`;
}

function resolveCommandPath(commandPath: string): string {
	const workspaceRoot = getWorkspaceRoot();
	if (workspaceRoot === undefined || path.isAbsolute(commandPath)) {
		return commandPath;
	}
	return path.join(workspaceRoot, commandPath);
}

function getTerminal(): vscode.Terminal {
	if (mantraTestTerminal === undefined) {
		mantraTestTerminal = vscode.window.createTerminal("Mantra Tests");
	}
	return mantraTestTerminal;
}

function buildTestCommandParts(filterCaseName?: string): string[] {
	const config = vscode.workspace.getConfiguration("mantra");
	const testsCommand = resolveCommandPath(
		config.get<string>("tests.command", "tests/run.sh")
	);
	const noBuild = config.get<boolean>("tests.noBuild", true);
	const parts = [testsCommand];
	if (noBuild) {
		parts.push("--no-build");
	}
	if (filterCaseName !== undefined && filterCaseName.trim() !== "") {
		parts.push("--filter", filterCaseName.trim());
	}
	return parts;
}

function runTestCommand(filterCaseName?: string): void {
	const workspaceRoot = getWorkspaceRoot();
	if (workspaceRoot === undefined) {
		void vscode.window.showWarningMessage(
			"Open a workspace folder to run tests."
		);
		return;
	}
	const cmdParts = buildTestCommandParts(filterCaseName).map(shellQuote);
	const command = `cd ${shellQuote(workspaceRoot)} && ${cmdParts.join(" ")}`;
	const terminal = getTerminal();
	terminal.show(true);
	terminal.sendText(command, true);
}

function inferCaseNameFromActiveEditor(): string | undefined {
	const editor = vscode.window.activeTextEditor;
	if (editor === undefined || editor.document.uri.scheme !== "file") {
		return undefined;
	}
	const fsPath = editor.document.uri.fsPath;
	const baseName = path.basename(fsPath);
	if (baseName.endsWith(".in")) {
		return baseName.slice(0, -3);
	}
	if (baseName.endsWith(".out")) {
		return baseName.slice(0, -4);
	}
	return undefined;
}

export function registerRunTestsAllCommand(): vscode.Disposable {
	return vscode.commands.registerCommand("mantra.runTestsAll", () => {
		runTestCommand();
	});
}

export function registerRunTestsFilterCurrentCaseCommand(): vscode.Disposable {
	return vscode.commands.registerCommand(
		"mantra.runTestsFilterCurrentCase",
		async () => {
			let caseName = inferCaseNameFromActiveEditor();
			if (caseName === undefined) {
				caseName = await vscode.window.showInputBox({
					prompt: "Enter test case filter",
					placeHolder: "example: matcher_rule_order_first",
					ignoreFocusOut: true,
				});
			}
			if (caseName === undefined || caseName.trim() === "") {
				return;
			}
			runTestCommand(caseName);
		}
	);
}

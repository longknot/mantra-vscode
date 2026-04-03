import * as vscode from "vscode";
import {
	buildRunTestsShellCommand,
	inferCaseNameFromPath,
	TestCommandConfig,
} from "./testRunnerCommand";

let mantraTestTerminal: vscode.Terminal | undefined;

function getWorkspaceRoot(): string | undefined {
	return vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
}

function getTerminal(): vscode.Terminal {
	if (mantraTestTerminal === undefined) {
		mantraTestTerminal = vscode.window.createTerminal("Mantra Tests");
	}
	return mantraTestTerminal;
}

function getTestCommandConfig(workspaceRoot: string): TestCommandConfig {
	const config = vscode.workspace.getConfiguration("mantra");
	const testsCommand = config.get<string>("tests.command", "tests/run.sh");
	const noBuild = config.get<boolean>("tests.noBuild", true);
	return {
		workspaceRoot,
		testsCommand,
		noBuild,
	};
}

function runTestCommand(filterCaseName?: string): void {
	const workspaceRoot = getWorkspaceRoot();
	if (workspaceRoot === undefined) {
		void vscode.window.showWarningMessage(
			"Open a workspace folder to run tests."
		);
		return;
	}
	const command = buildRunTestsShellCommand(
		getTestCommandConfig(workspaceRoot),
		filterCaseName
	);
	const terminal = getTerminal();
	terminal.show(true);
	terminal.sendText(command, true);
}

function inferCaseNameFromActiveEditor(): string | undefined {
	const editor = vscode.window.activeTextEditor;
	if (editor === undefined || editor.document.uri.scheme !== "file") {
		return undefined;
	}
	return inferCaseNameFromPath(editor.document.uri.fsPath);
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

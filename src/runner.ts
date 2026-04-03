import * as path from "path";
import * as vscode from "vscode";

let mantraTerminal: vscode.Terminal | undefined;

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
	if (mantraTerminal === undefined) {
		mantraTerminal = vscode.window.createTerminal("Mantra");
	}
	return mantraTerminal;
}

function buildRuntimeArgs(extraArgs: string[]): string[] {
	const config = vscode.workspace.getConfiguration("mantra");
	const runtimePath = resolveCommandPath(
		config.get<string>("runtime.path", "bin/mantra")
	);
	const defaultArgs = config.get<string[]>("runtime.defaultArgs", []);
	return [runtimePath, ...defaultArgs, ...extraArgs];
}

function runShellCommand(command: string): void {
	const terminal = getTerminal();
	terminal.show(true);
	terminal.sendText(command, true);
}

function runWithArgs(extraArgs: string[]): void {
	const workspaceRoot = getWorkspaceRoot();
	const args = buildRuntimeArgs(extraArgs).map(shellQuote);
	const runtimeCommand = args.join(" ");
	const command =
		workspaceRoot === undefined
			? runtimeCommand
			: `cd ${shellQuote(workspaceRoot)} && ${runtimeCommand}`;
	runShellCommand(command);
}

async function getActiveFilePath(): Promise<string | undefined> {
	const editor = vscode.window.activeTextEditor;
	if (editor === undefined) {
		vscode.window.showWarningMessage("No active editor.");
		return undefined;
	}

	const document = editor.document;
	if (document.isUntitled) {
		const saved = await document.save();
		if (!saved) {
			vscode.window.showWarningMessage("Save the file before running Mantra.");
			return undefined;
		}
	}
	if (document.uri.scheme !== "file") {
		vscode.window.showWarningMessage("Mantra run commands require a local file.");
		return undefined;
	}
	return document.uri.fsPath;
}

async function runCurrentFile(extraRuntimeArgs: string[]): Promise<void> {
	const filePath = await getActiveFilePath();
	if (filePath === undefined) {
		return;
	}
	runWithArgs([...extraRuntimeArgs, filePath]);
}

async function runCurrentSelection(): Promise<void> {
	const editor = vscode.window.activeTextEditor;
	if (editor === undefined) {
		vscode.window.showWarningMessage("No active editor.");
		return;
	}
	const selectionText = editor.document.getText(editor.selection);
	if (selectionText.trim() === "") {
		vscode.window.showWarningMessage("Select Mantra source text to run.");
		return;
	}
	const workspaceRoot = getWorkspaceRoot();
	const runtimeArgs = buildRuntimeArgs([]);
	const runtimeCommand = runtimeArgs.map(shellQuote).join(" ");
	const runCmd = `printf '%s\n' ${shellQuote(selectionText)} | ${runtimeCommand}`;
	const command =
		workspaceRoot === undefined
			? runCmd
			: `cd ${shellQuote(workspaceRoot)} && ${runCmd}`;
	runShellCommand(command);
}

export function registerRunCurrentFileCommand(): vscode.Disposable {
	return vscode.commands.registerCommand("mantra.runFile", async () => {
		await runCurrentFile([]);
	});
}

export function registerRunCurrentSelectionCommand(): vscode.Disposable {
	return vscode.commands.registerCommand("mantra.runSelection", async () => {
		await runCurrentSelection();
	});
}

export function registerRunCurrentFileRawCommand(): vscode.Disposable {
	return vscode.commands.registerCommand("mantra.runFileRaw", async () => {
		await runCurrentFile(["--raw"]);
	});
}

export function registerRunCurrentFileDebugIRCommand(): vscode.Disposable {
	return vscode.commands.registerCommand("mantra.runFileDebugIR", async () => {
		await runCurrentFile(["--debug-ir"]);
	});
}

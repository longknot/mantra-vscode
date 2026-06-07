import * as path from "path";
import * as vscode from "vscode";
import { resolveCommandPath } from "../runnerCommand";
import {
	MantraServerResponse,
	MantraSessionProcess,
	MantraSessionProcessOptions,
	MantraOutput,
} from "./sessionProcess";
import { MantraNotebookSerializer } from "./serializer";

export const MANTRA_NOTEBOOK_TYPE = "mantra-notebook";
export const MANTRA_NOTEBOOK_CONTROLLER_ID = "mantra-notebook-kernel";

interface NotebookSession {
	process: MantraSessionProcess;
	executionOrder: number;
}

function notebookWorkspaceRoot(
	notebook: vscode.NotebookDocument
): string | undefined {
	const workspaceFolder = vscode.workspace.getWorkspaceFolder(notebook.uri);
	if (workspaceFolder !== undefined) {
		return workspaceFolder.uri.fsPath;
	}
	if (notebook.uri.scheme === "file") {
		return path.dirname(notebook.uri.fsPath);
	}
	return vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
}

function sessionOptions(
	notebook: vscode.NotebookDocument
): MantraSessionProcessOptions {
	const config = vscode.workspace.getConfiguration("mantra", notebook.uri);
	const workspaceRoot = notebookWorkspaceRoot(notebook);
	const serverPath = config.get<string>(
		"notebook.serverPath",
		"bin/mantra_server"
	);
	const args = config.get<string[]>("notebook.serverArgs", []);
	return {
		program: resolveCommandPath(serverPath, workspaceRoot),
		args,
		cwd: workspaceRoot,
	};
}

class NotebookSessionRegistry implements vscode.Disposable {
	private readonly sessions = new Map<string, NotebookSession>();

	public get(notebook: vscode.NotebookDocument): NotebookSession {
		const key = notebook.uri.toString();
		let session = this.sessions.get(key);
		if (session === undefined) {
			session = {
				process: new MantraSessionProcess(sessionOptions(notebook)),
				executionOrder: 0,
			};
			this.sessions.set(key, session);
		}
		return session;
	}

	public async restart(notebook: vscode.NotebookDocument): Promise<void> {
		const session = this.get(notebook);
		await session.process.restart();
		session.executionOrder = 0;
	}

	public interrupt(notebook: vscode.NotebookDocument): void {
		const session = this.sessions.get(notebook.uri.toString());
		session?.process.interrupt();
		if (session !== undefined) {
			session.executionOrder = 0;
		}
	}

	public close(notebook: vscode.NotebookDocument): void {
		const key = notebook.uri.toString();
		const session = this.sessions.get(key);
		if (session === undefined) {
			return;
		}
		this.sessions.delete(key);
		session.process.dispose();
	}

	public dispose(): void {
		for (const session of this.sessions.values()) {
			session.process.dispose();
		}
		this.sessions.clear();
	}
}

function responseOutputs(
	response: MantraServerResponse
): vscode.NotebookCellOutput[] {
	if (!response.ok) {
		const code = response.error?.code ?? "runtime_error";
		const message = response.error?.message ?? "Unknown Mantra runtime error.";
		return [
			new vscode.NotebookCellOutput([
				vscode.NotebookCellOutputItem.error(new Error(`${code}: ${message}`)),
			]),
		];
	}

	const result = response.result;
	if (result === undefined) {
		return [];
	}
	const outputs: vscode.NotebookCellOutput[] = [];
	for (const output of result.outputs) {
		const item = richOutputItem(output);
		if (item !== undefined) {
			outputs.push(new vscode.NotebookCellOutput([item], output.metadata));
		}
	}
	if (result.text !== "") {
		outputs.push(
			new vscode.NotebookCellOutput([
				vscode.NotebookCellOutputItem.stdout(result.text),
			])
		);
	}
	if (result.items.length > 0) {
		outputs.push(
			new vscode.NotebookCellOutput([
				vscode.NotebookCellOutputItem.json(result.items),
			])
		);
	}
	if (result.events.length > 0) {
		outputs.push(
			new vscode.NotebookCellOutput([
				vscode.NotebookCellOutputItem.text(
					`Events:\n${result.events.join("\n")}`
				),
			])
		);
	}
	return outputs;
}

function richOutputItem(
	output: MantraOutput
): vscode.NotebookCellOutputItem | undefined {
	if (output.encoding === "base64" && typeof output.data === "string") {
		return new vscode.NotebookCellOutputItem(
			Buffer.from(output.data, "base64"),
			output.mime
		);
	}
	if (
		output.mime === "application/json" ||
		output.mime.endsWith("+json")
	) {
		return vscode.NotebookCellOutputItem.json(output.data, output.mime);
	}
	if (typeof output.data === "string") {
		return vscode.NotebookCellOutputItem.text(output.data, output.mime);
	}
	return undefined;
}

function activeMantraNotebook(): vscode.NotebookDocument | undefined {
	const notebook = vscode.window.activeNotebookEditor?.notebook;
	if (notebook?.notebookType !== MANTRA_NOTEBOOK_TYPE) {
		void vscode.window.showWarningMessage(
			"Open an Interactive Mantra Notebook (.imnb) first."
		);
		return undefined;
	}
	return notebook;
}

export class MantraNotebookController implements vscode.Disposable {
	private readonly controller: vscode.NotebookController;
	private readonly sessions = new NotebookSessionRegistry();
	private readonly output = vscode.window.createOutputChannel(
		"Interactive Mantra"
	);
	private readonly disposables: vscode.Disposable[] = [];
	private readonly executionQueues = new Map<string, Promise<void>>();

	public constructor() {
		this.controller = vscode.notebooks.createNotebookController(
			MANTRA_NOTEBOOK_CONTROLLER_ID,
			MANTRA_NOTEBOOK_TYPE,
			"Mantra"
		);
		this.controller.supportedLanguages = ["mantra"];
		this.controller.supportsExecutionOrder = true;
		this.controller.description = "Persistent local Mantra session";
		this.controller.executeHandler = (cells, notebook) =>
			this.queueExecution(notebook, () => this.executeCells(cells, notebook));
		this.controller.interruptHandler = (notebook) => {
			this.sessions.interrupt(notebook);
		};

		this.disposables.push(
			vscode.workspace.registerNotebookSerializer(
				MANTRA_NOTEBOOK_TYPE,
				new MantraNotebookSerializer(),
				{ transientOutputs: true }
			),
			vscode.workspace.onDidCloseNotebookDocument((notebook) => {
				if (notebook.notebookType === MANTRA_NOTEBOOK_TYPE) {
					this.sessions.close(notebook);
				}
			}),
			vscode.workspace.onDidOpenNotebookDocument((notebook) => {
				if (notebook.notebookType === MANTRA_NOTEBOOK_TYPE) {
					this.controller.updateNotebookAffinity(
						notebook,
						vscode.NotebookControllerAffinity.Preferred
					);
				}
			}),
			vscode.commands.registerCommand("mantra.notebook.new", async () => {
				const data = new vscode.NotebookData([
					new vscode.NotebookCellData(
						vscode.NotebookCellKind.Code,
						"",
						"mantra"
					),
				]);
				const document = await vscode.workspace.openNotebookDocument(
					MANTRA_NOTEBOOK_TYPE,
					data
				);
				await vscode.window.showNotebookDocument(document);
			}),
			vscode.commands.registerCommand("mantra.notebook.restart", async () => {
				const notebook = activeMantraNotebook();
				if (notebook === undefined) {
					return;
				}
				this.sessions.interrupt(notebook);
				await this.queueExecution(notebook, () =>
					this.sessions.restart(notebook)
				);
				void vscode.window.showInformationMessage(
					"Interactive Mantra session restarted."
				);
			}),
			vscode.commands.registerCommand(
				"mantra.notebook.runAllClean",
				async () => {
					const notebook = activeMantraNotebook();
					if (notebook === undefined) {
						return;
					}
					this.sessions.interrupt(notebook);
					await this.queueExecution(
						notebook,
						async () => {
							await this.sessions.restart(notebook);
							await this.executeCells(
								notebook
									.getCells()
									.filter(
										(cell) => cell.kind === vscode.NotebookCellKind.Code
									),
								notebook
							);
						}
					);
				}
			),
			vscode.commands.registerCommand("mantra.notebook.interrupt", () => {
				const notebook = activeMantraNotebook();
				if (notebook !== undefined) {
					this.sessions.interrupt(notebook);
				}
			}),
			vscode.commands.registerCommand(
				"mantra.notebook.showVariables",
				async () => {
					const notebook = activeMantraNotebook();
					if (notebook === undefined) {
						return;
					}
					const response = await this.sessions
						.get(notebook)
						.process.queryChildren("");
					this.showInspection("Session Variables", response);
				}
			),
			vscode.commands.registerCommand(
				"mantra.notebook.showEvents",
				async () => {
					const notebook = activeMantraNotebook();
					if (notebook === undefined) {
						return;
					}
					const response = await this.sessions
						.get(notebook)
						.process.events(false);
					this.showInspection("Session Events", response);
				}
			)
		);
	}

	public dispose(): void {
		for (const disposable of this.disposables) {
			disposable.dispose();
		}
		this.sessions.dispose();
		this.output.dispose();
		this.controller.dispose();
	}

	private queueExecution(
		notebook: vscode.NotebookDocument,
		task: () => Promise<void>
	): Promise<void> {
		const key = notebook.uri.toString();
		const previous = this.executionQueues.get(key) ?? Promise.resolve();
		const operation = previous.catch(() => undefined).then(task);
		this.executionQueues.set(key, operation);
		void operation.then(
			() => {
				if (this.executionQueues.get(key) === operation) {
					this.executionQueues.delete(key);
				}
			},
			() => {
				if (this.executionQueues.get(key) === operation) {
					this.executionQueues.delete(key);
				}
			}
		);
		return operation;
	}

	private async executeCells(
		cells: readonly vscode.NotebookCell[],
		notebook: vscode.NotebookDocument
	): Promise<void> {
		const session = this.sessions.get(notebook);
		for (const cell of cells) {
			if (cell.kind !== vscode.NotebookCellKind.Code) {
				continue;
			}
			const execution = this.controller.createNotebookCellExecution(cell);
			execution.executionOrder = ++session.executionOrder;
			execution.start(Date.now());
			await execution.clearOutput();
			const cancellation = execution.token.onCancellationRequested(() => {
				this.sessions.interrupt(notebook);
			});
			let success = false;
			try {
				const response = await session.process.exec(cell.document.getText());
				if (!execution.token.isCancellationRequested) {
					await execution.replaceOutput(responseOutputs(response));
				}
				success = response.ok;
			} catch (error) {
				if (!execution.token.isCancellationRequested) {
					const message =
						error instanceof Error ? error.message : String(error);
					await execution.replaceOutput(
						new vscode.NotebookCellOutput([
							vscode.NotebookCellOutputItem.error(new Error(message)),
						])
					);
				}
			} finally {
				cancellation.dispose();
				execution.end(success, Date.now());
			}
			if (execution.token.isCancellationRequested) {
				break;
			}
		}
	}

	private showInspection(
		title: string,
		response: MantraServerResponse
	): void {
		this.output.clear();
		this.output.appendLine(title);
		this.output.appendLine("=".repeat(title.length));
		if (response.ok) {
			this.output.appendLine(response.result?.text ?? "");
		} else {
			this.output.appendLine(
				`${response.error?.code ?? "runtime_error"}: ${
					response.error?.message ?? "Unknown Mantra runtime error."
				}`
			);
		}
		this.output.show(true);
	}
}

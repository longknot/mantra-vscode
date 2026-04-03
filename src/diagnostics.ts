import * as cp from "child_process";
import * as path from "path";
import * as vscode from "vscode";
import {
	createDiagnosticsRunSpec,
	ParsedMantraDiagnostic,
	parseMantraDiagnosticsOutput,
} from "./diagnosticsEngine";

interface DiagnosticsSettings {
	enabled: boolean;
	debounceMs: number;
	runtimePath: string;
	defaultArgs: string[];
}

function normalizePath(value: string): string {
	const resolved = path.resolve(value);
	if (process.platform === "win32") {
		return resolved.toLowerCase();
	}
	return resolved;
}

function samePath(a: string, b: string): boolean {
	return normalizePath(a) === normalizePath(b);
}

function clamp(value: number, min: number, max: number): number {
	return Math.min(max, Math.max(min, value));
}

function readDiagnosticsSettings(): DiagnosticsSettings {
	const config = vscode.workspace.getConfiguration("mantra");
	const debounceMs = config.get<number>("diagnostics.debounceMs", 250);
	return {
		enabled: config.get<boolean>("diagnostics.enableOnSave", false),
		debounceMs: Math.max(0, Math.floor(debounceMs)),
		runtimePath: config.get<string>("runtime.path", "bin/mantra"),
		defaultArgs: config.get<string[]>("runtime.defaultArgs", []),
	};
}

function isMantraDocument(document: vscode.TextDocument): boolean {
	if (document.languageId === "mantra") {
		return true;
	}
	return document.uri.scheme === "file" && document.uri.fsPath.endsWith(".m");
}

function toDiagnostic(
	document: vscode.TextDocument,
	item: ParsedMantraDiagnostic
): vscode.Diagnostic {
	const lineCount = Math.max(1, document.lineCount);
	const lineIndex = clamp((item.line ?? 1) - 1, 0, lineCount - 1);
	const lineText = document.lineAt(lineIndex).text;
	const startCol = clamp((item.column ?? 1) - 1, 0, lineText.length);
	const endCol = Math.min(lineText.length, startCol + 1);
	const range = new vscode.Range(
		new vscode.Position(lineIndex, startCol),
		new vscode.Position(lineIndex, endCol)
	);
	const severity =
		item.severity === "warning"
			? vscode.DiagnosticSeverity.Warning
			: vscode.DiagnosticSeverity.Error;
	const message = item.message === "" ? "Mantra diagnostic" : item.message;
	return new vscode.Diagnostic(range, message, severity);
}

class DiagnosticsController implements vscode.Disposable {
	private readonly timers = new Map<string, NodeJS.Timeout>();
	private readonly sequence = new Map<string, number>();
	private readonly running = new Map<string, cp.ChildProcessWithoutNullStreams>();

	constructor(private readonly collection: vscode.DiagnosticCollection) {}

	dispose(): void {
		for (const timer of this.timers.values()) {
			clearTimeout(timer);
		}
		this.timers.clear();
		for (const process of this.running.values()) {
			process.kill();
		}
		this.running.clear();
		this.sequence.clear();
	}

	handleDocumentSaved(document: vscode.TextDocument): void {
		if (document.uri.scheme !== "file" || !isMantraDocument(document)) {
			return;
		}

		const settings = readDiagnosticsSettings();
		const uriKey = document.uri.toString();

		if (!settings.enabled) {
			this.cancelPendingWork(uriKey);
			this.collection.delete(document.uri);
			return;
		}

		const existing = this.timers.get(uriKey);
		if (existing !== undefined) {
			clearTimeout(existing);
		}

		const timer = setTimeout(() => {
			this.timers.delete(uriKey);
			void this.runDiagnostics(document, settings);
		}, settings.debounceMs);
		this.timers.set(uriKey, timer);
	}

	handleDocumentClosed(document: vscode.TextDocument): void {
		const uriKey = document.uri.toString();
		this.cancelPendingWork(uriKey);
		this.collection.delete(document.uri);
	}

	private cancelPendingWork(uriKey: string): void {
		const timer = this.timers.get(uriKey);
		if (timer !== undefined) {
			clearTimeout(timer);
			this.timers.delete(uriKey);
		}
		const process = this.running.get(uriKey);
		if (process !== undefined) {
			process.kill();
			this.running.delete(uriKey);
		}
	}

	private async runDiagnostics(
		document: vscode.TextDocument,
		settings: DiagnosticsSettings
	): Promise<void> {
		const uriKey = document.uri.toString();
		this.cancelPendingWork(uriKey);

		const nextSeq = (this.sequence.get(uriKey) ?? 0) + 1;
		this.sequence.set(uriKey, nextSeq);

		const workspaceFolder = vscode.workspace.getWorkspaceFolder(document.uri);
		const runSpec = createDiagnosticsRunSpec({
			workspaceRoot: workspaceFolder?.uri.fsPath,
			runtimePath: settings.runtimePath,
			defaultArgs: settings.defaultArgs,
			filePath: document.uri.fsPath,
		});

		let output = "";
		let hadSpawnError = false;

		try {
			const child = cp.spawn(runSpec.command, runSpec.args, {
				cwd: runSpec.cwd,
				shell: false,
				windowsHide: true,
			});
			this.running.set(uriKey, child);

			child.stdout.on("data", (chunk: Buffer) => {
				output += chunk.toString();
			});
			child.stderr.on("data", (chunk: Buffer) => {
				output += chunk.toString();
			});
			child.on("error", (error: Error) => {
				hadSpawnError = true;
				output += `Error: failed to launch diagnostics runtime (${error.message})\n`;
			});

			await new Promise<void>((resolve) => {
				child.on("close", () => {
					resolve();
				});
			});
		} catch (error) {
			hadSpawnError = true;
			const message =
				error instanceof Error ? error.message : "Unknown diagnostics error";
			output += `Error: diagnostics execution failed (${message})\n`;
		} finally {
			this.running.delete(uriKey);
		}

		if (this.sequence.get(uriKey) !== nextSeq) {
			return;
		}

		const parsed = parseMantraDiagnosticsOutput(output).filter(
			(item) => item.filePath === undefined || samePath(item.filePath, document.uri.fsPath)
		);

		if (parsed.length === 0 && !hadSpawnError) {
			this.collection.set(document.uri, []);
			return;
		}

		const diagnostics = parsed.map((item) => toDiagnostic(document, item));
		if (diagnostics.length === 0 && hadSpawnError) {
			const fallback = new vscode.Diagnostic(
				new vscode.Range(new vscode.Position(0, 0), new vscode.Position(0, 0)),
				"Failed to run mantra diagnostics runtime.",
				vscode.DiagnosticSeverity.Error
			);
			this.collection.set(document.uri, [fallback]);
			return;
		}
		this.collection.set(document.uri, diagnostics);
	}
}

export function registerDiagnostics(): vscode.Disposable {
	const collection = vscode.languages.createDiagnosticCollection("mantra");
	const controller = new DiagnosticsController(collection);
	const onSave = vscode.workspace.onDidSaveTextDocument((document) => {
		controller.handleDocumentSaved(document);
	});
	const onClose = vscode.workspace.onDidCloseTextDocument((document) => {
		controller.handleDocumentClosed(document);
	});
	return vscode.Disposable.from(collection, onSave, onClose, controller);
}

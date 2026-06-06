import * as vscode from "vscode";
import {
	MANTRA_NOTEBOOK_VERSION,
	MantraNotebookCellFile,
	MantraNotebookFile,
	parseMantraNotebook,
	stringifyMantraNotebook,
} from "./format";

const encoder = new TextEncoder();
const decoder = new TextDecoder();

function isRecord(value: unknown): value is Record<string, unknown> {
	return value !== null && typeof value === "object" && !Array.isArray(value);
}

function cellIdFromMetadata(metadata: Record<string, unknown> | undefined): string {
	const mantra = metadata?.mantra;
	if (!isRecord(mantra) || typeof mantra.cellId !== "string") {
		return "";
	}
	return mantra.cellId;
}

function withCellId(
	metadata: Record<string, unknown> | undefined,
	id: string
): Record<string, unknown> {
	const mantra = isRecord(metadata?.mantra) ? metadata.mantra : {};
	return {
		...metadata,
		mantra: {
			...mantra,
			cellId: id,
		},
	};
}

function toNotebookCellData(cell: MantraNotebookCellFile): vscode.NotebookCellData {
	const kind =
		cell.kind === "markdown"
			? vscode.NotebookCellKind.Markup
			: vscode.NotebookCellKind.Code;
	const data = new vscode.NotebookCellData(kind, cell.value, cell.language);
	data.metadata = withCellId(cell.metadata, cell.id);
	return data;
}

function toNotebookCellFile(
	cell: vscode.NotebookCellData,
	index: number
): MantraNotebookCellFile {
	const metadata = isRecord(cell.metadata) ? cell.metadata : undefined;
	const kind =
		cell.kind === vscode.NotebookCellKind.Markup ? "markdown" : "code";
	const existingId = cellIdFromMetadata(metadata);
	return {
		id: existingId === "" ? `cell-${index + 1}` : existingId,
		kind,
		language:
			cell.languageId === ""
				? kind === "markdown"
					? "markdown"
					: "mantra"
				: cell.languageId,
		value: cell.value,
		metadata,
	};
}

export class MantraNotebookSerializer implements vscode.NotebookSerializer {
	public deserializeNotebook(
		content: Uint8Array,
		_token: vscode.CancellationToken
	): vscode.NotebookData {
		const file = parseMantraNotebook(decoder.decode(content));
		const data = new vscode.NotebookData(file.cells.map(toNotebookCellData));
		data.metadata = file.metadata;
		return data;
	}

	public serializeNotebook(
		data: vscode.NotebookData,
		_token: vscode.CancellationToken
	): Uint8Array {
		const file: MantraNotebookFile = {
			version: MANTRA_NOTEBOOK_VERSION,
			metadata: isRecord(data.metadata) ? data.metadata : undefined,
			cells: data.cells.map(toNotebookCellFile),
		};
		return encoder.encode(stringifyMantraNotebook(file));
	}
}

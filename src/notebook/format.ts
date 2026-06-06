import { randomUUID } from "crypto";

export const MANTRA_NOTEBOOK_VERSION = 1;

export type MantraNotebookCellKind = "code" | "markdown";

export interface MantraNotebookCellFile {
	id: string;
	kind: MantraNotebookCellKind;
	language: string;
	value: string;
	metadata?: Record<string, unknown>;
}

export interface MantraNotebookFile {
	version: number;
	metadata?: Record<string, unknown>;
	cells: MantraNotebookCellFile[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return value !== null && typeof value === "object" && !Array.isArray(value);
}

function parseCell(value: unknown, index: number): MantraNotebookCellFile {
	if (!isRecord(value)) {
		throw new Error(`Notebook cell ${index + 1} must be an object.`);
	}
	const kind = value.kind;
	if (kind !== "code" && kind !== "markdown") {
		throw new Error(`Notebook cell ${index + 1} has an invalid kind.`);
	}
	if (typeof value.value !== "string") {
		throw new Error(`Notebook cell ${index + 1} is missing source text.`);
	}
	const cell: MantraNotebookCellFile = {
		id: typeof value.id === "string" && value.id !== "" ? value.id : randomUUID(),
		kind,
		language:
			typeof value.language === "string" && value.language !== ""
				? value.language
				: kind === "markdown"
					? "markdown"
					: "mantra",
		value: value.value,
	};
	if (isRecord(value.metadata)) {
		cell.metadata = value.metadata;
	}
	return cell;
}

export function createEmptyMantraNotebook(): MantraNotebookFile {
	return {
		version: MANTRA_NOTEBOOK_VERSION,
		cells: [
			{
				id: randomUUID(),
				kind: "code",
				language: "mantra",
				value: "",
			},
		],
	};
}

export function parseMantraNotebook(text: string): MantraNotebookFile {
	if (text.trim() === "") {
		return createEmptyMantraNotebook();
	}
	const value: unknown = JSON.parse(text);
	if (!isRecord(value)) {
		throw new Error("Interactive Mantra notebook must be a JSON object.");
	}
	if (value.version !== MANTRA_NOTEBOOK_VERSION) {
		throw new Error(
			`Unsupported Interactive Mantra notebook version: ${String(value.version)}`
		);
	}
	if (!Array.isArray(value.cells)) {
		throw new Error("Interactive Mantra notebook is missing its cells array.");
	}
	return {
		version: MANTRA_NOTEBOOK_VERSION,
		metadata: isRecord(value.metadata) ? value.metadata : undefined,
		cells: value.cells.map(parseCell),
	};
}

export function stringifyMantraNotebook(notebook: MantraNotebookFile): string {
	return `${JSON.stringify(notebook, null, 2)}\n`;
}

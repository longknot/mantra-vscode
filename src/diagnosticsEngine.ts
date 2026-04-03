import * as path from "path";
import { resolveCommandPath } from "./runnerCommand";

export type MantraDiagnosticSeverity = "error" | "warning";

export interface ParsedMantraDiagnostic {
	message: string;
	severity: MantraDiagnosticSeverity;
	filePath?: string;
	line?: number;
	column?: number;
}

export interface DiagnosticsRunConfig {
	workspaceRoot?: string;
	runtimePath: string;
	defaultArgs: string[];
	filePath: string;
}

export interface DiagnosticsRunSpec {
	command: string;
	args: string[];
	cwd?: string;
}

function parseInteger(value?: string): number | undefined {
	if (value === undefined) {
		return undefined;
	}
	const parsed = Number.parseInt(value, 10);
	if (!Number.isFinite(parsed) || parsed <= 0) {
		return undefined;
	}
	return parsed;
}

function stripSeverityPrefix(value: string): string {
	return value.replace(/^\s*(error|warning)\s*:?\s*/i, "").trim();
}

function inferSeverity(value: string): MantraDiagnosticSeverity | undefined {
	if (/\bwarning\b/i.test(value)) {
		return "warning";
	}
	if (/\berror\b/i.test(value)) {
		return "error";
	}
	return undefined;
}

function parseInlineLocation(value: string): {
	filePath?: string;
	line?: number;
	column?: number;
} {
	const fileLineCol = value.match(
		/([^\s():]+\.m):(\d+)(?::(\d+))?/i
	);
	if (fileLineCol !== null) {
		return {
			filePath: fileLineCol[1],
			line: parseInteger(fileLineCol[2]),
			column: parseInteger(fileLineCol[3]),
		};
	}

	const fileLineColAlt = value.match(
		/\(([^,()]+\.m),\s*line\s+(\d+)(?:,\s*(?:col|column)\s+(\d+))?\)/i
	);
	if (fileLineColAlt !== null) {
		return {
			filePath: fileLineColAlt[1],
			line: parseInteger(fileLineColAlt[2]),
			column: parseInteger(fileLineColAlt[3]),
		};
	}

	const lineCol = value.match(/line\s+(\d+)(?:\s*[,;]?\s*(?:col|column)\s+(\d+))?/i);
	if (lineCol !== null) {
		return {
			line: parseInteger(lineCol[1]),
			column: parseInteger(lineCol[2]),
		};
	}

	return {};
}

function parsePrefixedLocationLine(line: string): ParsedMantraDiagnostic | undefined {
	const patterns = [
		/^(.+?):(\d+):(\d+):\s*(.+)$/,
		/^(.+?):(\d+):\s*(.+)$/,
		/^(.+?)\((\d+)(?:,(\d+))?\):\s*(.+)$/,
	];

	for (const pattern of patterns) {
		const match = line.match(pattern);
		if (match === null) {
			continue;
		}

		let filePath: string | undefined;
		let lineValue: number | undefined;
		let columnValue: number | undefined;
		let messageValue = "";

		if (pattern === patterns[0]) {
			filePath = match[1];
			lineValue = parseInteger(match[2]);
			columnValue = parseInteger(match[3]);
			messageValue = match[4];
		} else if (pattern === patterns[1]) {
			filePath = match[1];
			lineValue = parseInteger(match[2]);
			messageValue = match[3];
		} else {
			filePath = match[1];
			lineValue = parseInteger(match[2]);
			columnValue = parseInteger(match[3]);
			messageValue = match[4];
		}

		const severity = inferSeverity(messageValue);
		if (severity === undefined) {
			continue;
		}

		const message = stripSeverityPrefix(messageValue);
		return {
			message: message === "" ? line : message,
			severity,
			filePath,
			line: lineValue,
			column: columnValue,
		};
	}

	return undefined;
}

function dedupeDiagnostics(
	diagnostics: ParsedMantraDiagnostic[]
): ParsedMantraDiagnostic[] {
	const seen = new Set<string>();
	const result: ParsedMantraDiagnostic[] = [];
	for (const item of diagnostics) {
		const key = [
			item.severity,
			item.filePath ?? "",
			item.line ?? "",
			item.column ?? "",
			item.message,
		].join("|");
		if (seen.has(key)) {
			continue;
		}
		seen.add(key);
		result.push(item);
	}
	return result;
}

export function createDiagnosticsRunSpec(
	config: DiagnosticsRunConfig
): DiagnosticsRunSpec {
	return {
		command: resolveCommandPath(config.runtimePath, config.workspaceRoot),
		args: [...config.defaultArgs, config.filePath],
		cwd: config.workspaceRoot,
	};
}

export function parseMantraDiagnosticsOutput(
	output: string
): ParsedMantraDiagnostic[] {
	const parsed: ParsedMantraDiagnostic[] = [];
	const lines = output.split(/\r?\n/);
	for (const rawLine of lines) {
		const line = rawLine.trim();
		if (line === "") {
			continue;
		}

		const prefixed = parsePrefixedLocationLine(line);
		if (prefixed !== undefined) {
			parsed.push(prefixed);
			continue;
		}

		const severity = inferSeverity(line);
		if (severity === undefined) {
			continue;
		}

		const inline = parseInlineLocation(line);
		const message = stripSeverityPrefix(line);
		parsed.push({
			message: message === "" ? line : message,
			severity,
			filePath: inline.filePath,
			line: inline.line,
			column: inline.column,
		});
	}
	return dedupeDiagnostics(parsed);
}

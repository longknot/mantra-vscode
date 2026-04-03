import * as vscode from "vscode";

export interface DebugSourceBreakpoint {
	path: string;
	line: number;
	column?: number;
	enabled?: boolean;
}

function isPositiveInteger(value: unknown): value is number {
	return typeof value === "number" && Number.isInteger(value) && value > 0;
}

export function formatSourceBreakpointSpec(
	breakpoint: DebugSourceBreakpoint
): string | undefined {
	const pathText = breakpoint.path.trim();
	if (pathText === "" || !isPositiveInteger(breakpoint.line)) {
		return undefined;
	}
	if (isPositiveInteger(breakpoint.column)) {
		return `${pathText}:${breakpoint.line}:${breakpoint.column}`;
	}
	return `${pathText}:${breakpoint.line}`;
}

export function buildSourceBreakpointArgs(
	breakpoints: readonly DebugSourceBreakpoint[]
): string[] {
	const args: string[] = [];
	const seen = new Set<string>();
	for (const breakpoint of breakpoints) {
		if (breakpoint.enabled === false) {
			continue;
		}
		const sourceSpec = formatSourceBreakpointSpec(breakpoint);
		if (sourceSpec === undefined || seen.has(sourceSpec)) {
			continue;
		}
		seen.add(sourceSpec);
		args.push(`--break-source=${sourceSpec}`);
	}
	return args;
}

export function collectVscodeSourceBreakpoints(
	breakpoints: readonly vscode.SourceBreakpoint[]
): DebugSourceBreakpoint[] {
	const result: DebugSourceBreakpoint[] = [];
	for (const breakpoint of breakpoints) {
		result.push({
			path: breakpoint.location.uri.fsPath,
			line: breakpoint.location.range.start.line + 1,
			column: breakpoint.location.range.start.character + 1,
			enabled: breakpoint.enabled,
		});
	}
	return result;
}

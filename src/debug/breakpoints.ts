import * as path from "path";
import * as vscode from "vscode";

export interface DebugSourceBreakpoint {
	path: string;
	line: number;
	column?: number;
	enabled?: boolean;
}

function normalizePathForCompare(value: string): string {
	const normalized = value.replace(/\\/g, "/");
	const resolved = path.resolve(normalized);
	if (process.platform === "win32") {
		return resolved.toLowerCase();
	}
	return resolved;
}

function basenameOf(value: string): string {
	return path.basename(value.replace(/\\/g, "/"));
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

function buildWildcardSourceBreakpointSpec(
	breakpoint: DebugSourceBreakpoint
): string | undefined {
	const pathText = breakpoint.path.trim();
	if (pathText === "" || !isPositiveInteger(breakpoint.line)) {
		return undefined;
	}
	const baseName = path.basename(pathText.replace(/\\/g, "/"));
	if (baseName === "" || baseName === pathText || pathText.includes("*")) {
		return undefined;
	}
	if (isPositiveInteger(breakpoint.column)) {
		return `*${baseName}:${breakpoint.line}:${breakpoint.column}`;
	}
	return `*${baseName}:${breakpoint.line}`;
}

function buildSourceBreakpointSpecs(
	breakpoint: DebugSourceBreakpoint
): string[] {
	const specs: string[] = [];
	const exactSpec = formatSourceBreakpointSpec(breakpoint);
	if (exactSpec !== undefined) {
		specs.push(exactSpec);
	}
	const wildcardSpec = buildWildcardSourceBreakpointSpec(breakpoint);
	if (wildcardSpec !== undefined) {
		specs.push(wildcardSpec);
	}
	return specs;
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
		for (const sourceSpec of buildSourceBreakpointSpecs(breakpoint)) {
			if (seen.has(sourceSpec)) {
				continue;
			}
			seen.add(sourceSpec);
			args.push(`--break-source=${sourceSpec}`);
		}
	}
	return args;
}

export function buildSourceLineFallbackArgs(
	breakpoints: readonly DebugSourceBreakpoint[],
	launchFilePath: string
): string[] {
	const args: string[] = [];
	const seenLines = new Set<number>();
	const targetPath = normalizePathForCompare(launchFilePath);
	const targetBase = basenameOf(launchFilePath);

	for (const breakpoint of breakpoints) {
		if (breakpoint.enabled === false || !isPositiveInteger(breakpoint.line)) {
			continue;
		}
		const breakpointPath = breakpoint.path.trim();
		if (breakpointPath === "") {
			continue;
		}
		const sameFile =
			normalizePathForCompare(breakpointPath) === targetPath ||
			basenameOf(breakpointPath) === targetBase;
		if (!sameFile) {
			continue;
		}
		if (seenLines.has(breakpoint.line)) {
			continue;
		}
		seenLines.add(breakpoint.line);
		args.push(`--break-source=${breakpoint.line}`);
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

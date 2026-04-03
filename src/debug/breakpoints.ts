import * as vscode from "vscode";

function shellQuote(value: string): string {
	return `'${value.replace(/'/g, `'\\''`)}'`;
}

export function buildSourceBreakpointArgs(
	breakpoints: readonly vscode.SourceBreakpoint[]
): string[] {
	const args: string[] = [];
	for (const breakpoint of breakpoints) {
		const filePath = breakpoint.location.uri.fsPath;
		const line = breakpoint.location.range.start.line + 1;
		const sourceSpec = `${filePath}:${line}`;
		args.push("--break-source", sourceSpec);
	}
	return args.map(shellQuote);
}

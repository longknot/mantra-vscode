import * as path from "path";

export interface RuntimeCommandConfig {
	workspaceRoot?: string;
	runtimePath: string;
	defaultArgs: string[];
}

export function shellQuote(value: string): string {
	return `'${value.replace(/'/g, `'\\''`)}'`;
}

export function resolveCommandPath(
	commandPath: string,
	workspaceRoot?: string
): string {
	if (workspaceRoot === undefined || path.isAbsolute(commandPath)) {
		return commandPath;
	}
	return path.join(workspaceRoot, commandPath);
}

export function buildRuntimeArgs(
	config: RuntimeCommandConfig,
	extraArgs: string[]
): string[] {
	const runtimePath = resolveCommandPath(config.runtimePath, config.workspaceRoot);
	return [runtimePath, ...config.defaultArgs, ...extraArgs];
}

export function buildRunFileShellCommand(
	config: RuntimeCommandConfig,
	extraArgs: string[]
): string {
	const runtimeCommand = buildRuntimeArgs(config, extraArgs).map(shellQuote).join(" ");
	if (config.workspaceRoot === undefined) {
		return runtimeCommand;
	}
	return `cd ${shellQuote(config.workspaceRoot)} && ${runtimeCommand}`;
}

export function buildRunSelectionShellCommand(
	config: RuntimeCommandConfig,
	selectionText: string
): string {
	const runtimeCommand = buildRuntimeArgs(config, []).map(shellQuote).join(" ");
	const runCommand = `printf '%s\\n' ${shellQuote(selectionText)} | ${runtimeCommand}`;
	if (config.workspaceRoot === undefined) {
		return runCommand;
	}
	return `cd ${shellQuote(config.workspaceRoot)} && ${runCommand}`;
}

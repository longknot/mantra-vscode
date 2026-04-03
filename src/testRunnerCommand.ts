import * as path from "path";
import { resolveCommandPath, shellQuote } from "./runnerCommand";

export interface TestCommandConfig {
	workspaceRoot: string;
	testsCommand: string;
	noBuild: boolean;
}

export function buildTestCommandParts(
	config: TestCommandConfig,
	filterCaseName?: string
): string[] {
	const testsCommand = resolveCommandPath(config.testsCommand, config.workspaceRoot);
	const parts = [testsCommand];
	if (config.noBuild) {
		parts.push("--no-build");
	}
	if (filterCaseName !== undefined && filterCaseName.trim() !== "") {
		parts.push("--filter", filterCaseName.trim());
	}
	return parts;
}

export function buildRunTestsShellCommand(
	config: TestCommandConfig,
	filterCaseName?: string
): string {
	const cmdParts = buildTestCommandParts(config, filterCaseName).map(shellQuote);
	return `cd ${shellQuote(config.workspaceRoot)} && ${cmdParts.join(" ")}`;
}

export function inferCaseNameFromPath(fsPath: string): string | undefined {
	const baseName = path.basename(fsPath);
	if (baseName.endsWith(".in")) {
		return baseName.slice(0, -3);
	}
	if (baseName.endsWith(".out")) {
		return baseName.slice(0, -4);
	}
	return undefined;
}

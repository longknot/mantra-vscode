import {
	DebugSourceBreakpoint,
	buildSourceBreakpointArgs,
	buildSourceLineFallbackArgs,
} from "./breakpoints";

export interface MantraSemanticBreakpoints {
	callable?: string[];
	statement?: string[];
	rule?: string[];
	inference?: string[];
}

export interface MantraResolvedDebugConfiguration {
	type: string;
	request: string;
	name: string;
	program: string;
	file: string;
	cwd: string;
	raw: boolean;
	debugIR: boolean;
	postmortem: boolean;
	eventLog: string;
	beamWidth?: number;
	congruenceBudget?: number;
	headDispatch: boolean;
	backtracking: boolean;
	sourceLineFallback: boolean;
	args: string[];
	env?: Record<string, string>;
	semanticBreakpoints?: MantraSemanticBreakpoints;
}

export interface MantraRuntimeLaunchSpec {
	program: string;
	args: string[];
	cwd: string;
	env: NodeJS.ProcessEnv;
}

function appendRepeatedArgs(args: string[], flag: string, values?: string[]): void {
	if (values === undefined) {
		return;
	}
	for (const value of values) {
		const trimmed = value.trim();
		if (trimmed !== "") {
			args.push(`${flag}=${trimmed}`);
		}
	}
}

function isPositiveInteger(value: unknown): value is number {
	return typeof value === "number" && Number.isInteger(value) && value > 0;
}

function isCongruenceBudget(value: unknown): value is number {
	return typeof value === "number" && Number.isInteger(value) && value >= -1;
}

export function buildDebuggerLaunchArgs(
	config: MantraResolvedDebugConfiguration,
	sourceBreakpoints: readonly DebugSourceBreakpoint[]
): string[] {
	const args: string[] = ["--debugger-cli"];

	if (config.raw) {
		args.push("--raw");
	}
	if (config.debugIR) {
		args.push("--debug-ir");
	}
	if (config.postmortem) {
		args.push("--debugger-postmortem");
	}
	const eventLogMode = config.eventLog.trim();
	if (eventLogMode !== "" && eventLogMode !== "off") {
		args.push(`--event-log=${eventLogMode}`);
	}
	if (isPositiveInteger(config.beamWidth)) {
		args.push(`--beam-width=${config.beamWidth}`);
	}
	if (isCongruenceBudget(config.congruenceBudget)) {
		args.push(`--congruence-budget=${config.congruenceBudget}`);
	}
	if (!config.headDispatch) {
		args.push("--no-head-dispatch");
	}
	if (config.backtracking) {
		args.push("--backtracking");
	}

	appendRepeatedArgs(
		args,
		"--break-callable",
		config.semanticBreakpoints?.callable
	);
	appendRepeatedArgs(
		args,
		"--break-statement",
		config.semanticBreakpoints?.statement
	);
	appendRepeatedArgs(args, "--break-rule", config.semanticBreakpoints?.rule);
	appendRepeatedArgs(
		args,
		"--break-inference",
		config.semanticBreakpoints?.inference
	);
	args.push(...buildSourceBreakpointArgs(sourceBreakpoints));
	if (config.sourceLineFallback) {
		args.push(...buildSourceLineFallbackArgs(sourceBreakpoints, config.file));
	}
	args.push(...config.args);
	args.push(config.file);

	return args;
}

export function createRuntimeLaunchSpec(
	config: MantraResolvedDebugConfiguration,
	sourceBreakpoints: readonly DebugSourceBreakpoint[]
): MantraRuntimeLaunchSpec {
	const env: NodeJS.ProcessEnv = { ...process.env };
	if (config.env !== undefined) {
		for (const [key, value] of Object.entries(config.env)) {
			env[key] = value;
		}
	}
	return {
		program: config.program,
		args: buildDebuggerLaunchArgs(config, sourceBreakpoints),
		cwd: config.cwd,
		env,
	};
}

export function normalizeResolvedDebugConfiguration(
	input: Partial<MantraResolvedDebugConfiguration>,
	workspacePath?: string
): MantraResolvedDebugConfiguration {
	const basePath = workspacePath ?? "${workspaceFolder}";
	const headDispatchValue =
		typeof input.headDispatch === "boolean" ? input.headDispatch : true;
	const backtrackingValue =
		typeof input.backtracking === "boolean" ? input.backtracking : false;
	const args = Array.isArray(input.args)
		? input.args.filter((arg): arg is string => typeof arg === "string")
		: [];
	const env =
		input.env !== undefined && typeof input.env === "object"
			? Object.fromEntries(
					Object.entries(input.env).filter(
						([, value]) => typeof value === "string"
					)
			  )
			: undefined;

	const semanticBreakpointsInput =
		input.semanticBreakpoints !== undefined &&
		typeof input.semanticBreakpoints === "object"
			? input.semanticBreakpoints
			: undefined;

	const toStringArray = (value: unknown): string[] | undefined => {
		if (!Array.isArray(value)) {
			return undefined;
		}
		const normalized = value.filter((x): x is string => typeof x === "string");
		return normalized.length > 0 ? normalized : undefined;
	};

	return {
		type: input.type ?? "mantra",
		request: input.request ?? "launch",
		name: input.name ?? "Mantra Debug",
		program: input.program ?? `${basePath}/bin/mantra`,
		file: input.file ?? "${file}",
		cwd: input.cwd ?? basePath,
		raw: input.raw === true,
		debugIR: input.debugIR === true,
		postmortem: input.postmortem === true,
		eventLog:
			typeof input.eventLog === "string" && input.eventLog.trim() !== ""
				? input.eventLog.trim()
				: "off",
		beamWidth: isPositiveInteger(input.beamWidth) ? input.beamWidth : undefined,
			congruenceBudget: isCongruenceBudget(input.congruenceBudget)
				? input.congruenceBudget
				: undefined,
			headDispatch: headDispatchValue,
			backtracking: backtrackingValue,
			sourceLineFallback:
				typeof input.sourceLineFallback === "boolean"
					? input.sourceLineFallback
					: false,
			args,
			env,
		semanticBreakpoints:
			semanticBreakpointsInput === undefined
				? undefined
				: {
						callable: toStringArray(semanticBreakpointsInput.callable),
						statement: toStringArray(semanticBreakpointsInput.statement),
						rule: toStringArray(semanticBreakpointsInput.rule),
						inference: toStringArray(semanticBreakpointsInput.inference),
				  },
	};
}

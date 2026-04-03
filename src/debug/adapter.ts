import * as cp from "child_process";
import * as vscode from "vscode";
import { DebugSourceBreakpoint } from "./breakpoints";
import {
	buildInspectChildrenCommand,
	buildInspectValueCommand,
	buildLazyInspectVariables,
	formatInspectValueResult,
	LazyInspectDomain,
	LazyInspectScopeDescriptor,
	RuntimeInspectChildrenSnapshot,
	RuntimeInspectValueSnapshot,
	ScopeVariable,
	parseWatchExpression,
} from "./inspectTree";
import {
	createRuntimeLaunchSpec,
	MantraResolvedDebugConfiguration,
	normalizeResolvedDebugConfiguration,
} from "./launch";

interface RuntimeStopLocation {
	file?: string;
	line?: number;
	column?: number;
}

interface RuntimeStopState {
	reason: string;
	message?: string;
	location?: RuntimeStopLocation;
}

interface InspectVariableRef {
	name: string;
	ref: number;
}

interface RuntimeInspectSnapshot {
	pauseReason?: string;
	pauseMessage?: string;
	pauseLocation?: RuntimeStopLocation;
	frame: Record<string, string>;
	context: Record<string, string>;
	variables: InspectVariableRef[];
	variablesCount?: number;
	variablesTruncated?: number;
	settings: InspectVariableRef[];
	settingsCount?: number;
	settingsTruncated?: number;
	events: string[];
	eventsCount?: number;
	eventsTruncated?: number;
}

interface StaticVariableScopeEntry {
	kind: "static";
	values: ScopeVariable[];
}

interface LazyVariableScopeEntry {
	kind: "lazy";
	descriptor: LazyInspectScopeDescriptor;
}

type VariableScopeEntry = StaticVariableScopeEntry | LazyVariableScopeEntry;

interface PendingLazyVariablesRequest {
	request: ProtocolRequest;
	reference: number;
	descriptor: LazyInspectScopeDescriptor;
	sawLegacySnapshot: boolean;
}

interface PendingEvaluateRequest {
	request: ProtocolRequest;
	domain: LazyInspectDomain;
	path: string;
}

interface ProtocolRequest {
	seq: number;
	type: "request";
	command: string;
	arguments?: unknown;
}

export class MantraDebugAdapterDescriptorFactory
	implements vscode.DebugAdapterDescriptorFactory, vscode.Disposable
{
	private readonly adapters = new Set<MantraInlineDebugAdapter>();

	createDebugAdapterDescriptor(
		session: vscode.DebugSession
	): vscode.ProviderResult<vscode.DebugAdapterDescriptor> {
		const adapter = new MantraInlineDebugAdapter(session);
		this.adapters.add(adapter);
		adapter.onDisposed(() => {
			this.adapters.delete(adapter);
		});
		return new vscode.DebugAdapterInlineImplementation(adapter);
	}

	dispose(): void {
		for (const adapter of this.adapters) {
			adapter.dispose();
		}
		this.adapters.clear();
	}
}

class MantraInlineDebugAdapter implements vscode.DebugAdapter {
	private readonly outputEmitter = new vscode.EventEmitter<any>();
	private readonly disposeEmitter = new vscode.EventEmitter<void>();
	private readonly sourceBreakpointsByPath = new Map<string, DebugSourceBreakpoint[]>();
	private readonly variableScopes = new Map<number, VariableScopeEntry>();
	private readonly inspectChildrenQueue: PendingLazyVariablesRequest[] = [];
	private readonly inspectValueQueue: PendingEvaluateRequest[] = [];

	private sequence = 1;
	private breakpointId = 1;
	private nextVariableReference = 1;
	private threadId = 1;
	private runtime?: cp.ChildProcessWithoutNullStreams;
	private launchConfig?: MantraResolvedDebugConfiguration;
	private stdoutRemainder = "";
	private stderrRemainder = "";
	private terminated = false;
	private stopState: RuntimeStopState | undefined;
	private inspectSnapshot: RuntimeInspectSnapshot | undefined;
	private inspectCapture: RuntimeInspectSnapshot | undefined;
	private inspectRequestInFlight = false;
	private inspectSupported = true;
	private inspectTreeSupported = true;
	private inspectChildrenCapture: RuntimeInspectChildrenSnapshot | undefined;
	private inspectChildrenRequestActive: PendingLazyVariablesRequest | undefined;
	private inspectValueCapture: RuntimeInspectValueSnapshot | undefined;
	private inspectValueRequestActive: PendingEvaluateRequest | undefined;
	private readonly pendingStackTraceRequests: ProtocolRequest[] = [];

	constructor(private readonly session: vscode.DebugSession) {}

	readonly onDidSendMessage: vscode.Event<any> = this.outputEmitter.event;

	onDisposed(listener: () => void): vscode.Disposable {
		return this.disposeEmitter.event(listener);
	}

	handleMessage(message: unknown): void {
		if (!this.isRequestMessage(message)) {
			return;
		}

		switch (message.command) {
			case "initialize":
				this.handleInitialize(message);
				break;
			case "launch":
				this.handleLaunch(message);
				break;
			case "setBreakpoints":
				this.handleSetBreakpoints(message);
				break;
			case "setExceptionBreakpoints":
				this.sendResponse(message, {});
				break;
			case "configurationDone":
				this.handleConfigurationDone(message);
				break;
			case "threads":
				this.sendResponse(message, {
					threads: [{ id: this.threadId, name: "main" }],
				});
				break;
			case "stackTrace":
				this.handleStackTrace(message);
				break;
			case "scopes":
				this.handleScopes(message);
				break;
			case "variables":
				this.handleVariables(message);
				break;
			case "evaluate":
				this.handleEvaluate(message);
				break;
			case "continue":
				this.handleContinue(message);
				break;
			case "pause":
				this.sendResponse(
					message,
					{},
					false,
					"Pause is not supported by the current mantra debugger runtime."
				);
				break;
			case "next":
				this.handleResumeCommand(message, "next");
				break;
			case "stepIn":
				this.handleResumeCommand(message, "step");
				break;
			case "stepOut":
				this.handleResumeCommand(message, "finish");
				break;
			case "disconnect":
			case "terminate":
				this.stopRuntime();
				this.sendResponse(message, {});
				break;
			default:
				this.sendResponse(
					message,
					{},
					false,
					`Unsupported request: ${message.command}`
				);
				break;
		}
	}

	dispose(): void {
		this.stopRuntime();
		this.outputEmitter.dispose();
		this.disposeEmitter.fire();
		this.disposeEmitter.dispose();
	}

	private handleInitialize(request: ProtocolRequest): void {
		this.sendResponse(request, {
			supportsConfigurationDoneRequest: true,
			supportsTerminateRequest: true,
			supportsRestartRequest: false,
			supportsEvaluateForHovers: false,
			supportsStepInTargetsRequest: false,
			supportsCompletionsRequest: false,
		});
		this.sendEvent("initialized");
	}

	private handleLaunch(request: ProtocolRequest): void {
		const workspacePath = this.session.workspaceFolder?.uri.fsPath;
		this.launchConfig = normalizeResolvedDebugConfiguration(
			(request.arguments as Partial<MantraResolvedDebugConfiguration> | undefined) ??
				{},
			workspacePath
		);
		this.sendResponse(request, {});
	}

	private handleSetBreakpoints(request: ProtocolRequest): void {
		const args = (request.arguments as
			| {
					source?: { path?: string };
					breakpoints?: Array<{ line?: number; column?: number }>;
					lines?: number[];
			  }
			| undefined) ?? { breakpoints: [] };
		const sourcePath = args.source?.path;
		const incoming = args.breakpoints ?? [];
		const legacyLines = args.lines ?? [];
		const result: Array<{
			id: number;
			verified: boolean;
			line?: number;
			column?: number;
		}> = [];

		if (typeof sourcePath === "string" && sourcePath.trim() !== "") {
			const normalizedSourcePath = this.normalizeSourcePath(sourcePath);
			const normalized: DebugSourceBreakpoint[] = [];
			if (incoming.length > 0) {
				for (const bp of incoming) {
					const line = this.normalizePositiveInteger(bp.line);
					if (line === undefined) {
						continue;
					}
						normalized.push({
							path: normalizedSourcePath,
							line,
							enabled: true,
						});
					result.push({
						id: this.breakpointId++,
						verified: true,
						line,
					});
				}
			} else {
				for (const lineValue of legacyLines) {
					const line = this.normalizePositiveInteger(lineValue);
					if (line === undefined) {
						continue;
					}
						normalized.push({
							path: normalizedSourcePath,
							line,
							enabled: true,
						});
					result.push({
						id: this.breakpointId++,
						verified: true,
						line,
					});
				}
			}
				this.sourceBreakpointsByPath.set(normalizedSourcePath, normalized);
		}

		this.sendResponse(request, { breakpoints: result });
	}

	private handleConfigurationDone(request: ProtocolRequest): void {
		if (this.launchConfig === undefined) {
			this.sendResponse(
				request,
				{},
				false,
				"Launch request was not received before configurationDone."
			);
			return;
		}

		try {
			this.startRuntime(this.launchConfig);
			this.sendResponse(request, {});
		} catch (error) {
			const message =
				error instanceof Error ? error.message : "Failed to launch mantra runtime";
			this.sendResponse(request, {}, false, message);
			this.sendEvent("terminated");
		}
	}

	private handleStackTrace(request: ProtocolRequest): void {
		if (
			this.stopState !== undefined &&
			this.stopState.location === undefined &&
			this.inspectSnapshot === undefined &&
			this.inspectSupported
		) {
			this.requestInspectSnapshot();
			this.pendingStackTraceRequests.push(request);
			return;
		}

		this.sendStackTraceResponse(request);
	}

	private handleScopes(request: ProtocolRequest): void {
		if (this.stopState !== undefined && this.inspectSnapshot === undefined) {
			this.requestInspectSnapshot();
		}

		const scopes: Array<{
			name: string;
			variablesReference: number;
			expensive: boolean;
		}> = [];

		const runtimeScopeRef = this.createStaticScopeVariablesFromRecord({
			pauseReason: this.stopState?.reason ?? "running",
			pauseMessage: this.stopState?.message ?? "",
			program: this.launchConfig?.program ?? "",
			file: this.launchConfig?.file ?? "",
			inspect:
				this.inspectSnapshot !== undefined
					? "ready"
					: this.inspectSupported
						? "pending"
						: "unsupported",
		});
		scopes.push({
			name: "Runtime",
			variablesReference: runtimeScopeRef,
			expensive: false,
		});

		const inspect = this.inspectSnapshot;
		if (inspect !== undefined) {
			if (Object.keys(inspect.frame).length > 0) {
				scopes.push({
					name: "Frame",
					variablesReference: this.createStaticScopeVariablesFromRecord(
						inspect.frame
					),
					expensive: false,
				});
			}
			if (Object.keys(inspect.context).length > 0) {
				scopes.push({
					name: "Context",
					variablesReference: this.createStaticScopeVariablesFromRecord(
						inspect.context
					),
					expensive: false,
				});
			}
			if (this.inspectTreeSupported) {
				scopes.push({
					name: "Variables",
					variablesReference: this.createLazyScopeVariables({
						domain: "vars",
						path: "",
						hasChildren: true,
						fallbackVariables: this.buildInspectListScopeEntries(
							inspect.variables,
							inspect.variablesCount,
							inspect.variablesTruncated
						),
					}),
					expensive: false,
				});
				scopes.push({
					name: "Settings",
					variablesReference: this.createLazyScopeVariables({
						domain: "settings",
						path: "",
						hasChildren: true,
						fallbackVariables: this.buildInspectListScopeEntries(
							inspect.settings,
							inspect.settingsCount,
							inspect.settingsTruncated
						),
					}),
					expensive: false,
				});
			} else {
				scopes.push({
					name: "Variables",
					variablesReference: this.createStaticScopeVariables(
						this.buildInspectListScopeEntries(
							inspect.variables,
							inspect.variablesCount,
							inspect.variablesTruncated
						)
					),
					expensive: false,
				});
				scopes.push({
					name: "Settings",
					variablesReference: this.createStaticScopeVariables(
						this.buildInspectListScopeEntries(
							inspect.settings,
							inspect.settingsCount,
							inspect.settingsTruncated
						)
					),
					expensive: false,
				});
			}
			scopes.push({
				name: "Events",
				variablesReference: this.createStaticScopeVariables(
					this.buildInspectEventScopeEntries(
						inspect.events,
						inspect.eventsCount,
						inspect.eventsTruncated
					)
				),
				expensive: false,
			});
		}

		this.sendResponse(request, { scopes });
	}

	private handleVariables(request: ProtocolRequest): void {
		const args = (request.arguments as { variablesReference?: number } | undefined) ?? {};
		const ref = args.variablesReference ?? 0;
		const entry = this.variableScopes.get(ref);
		if (entry === undefined) {
			this.sendResponse(request, { variables: [] });
			return;
		}
		if (entry.kind === "static") {
			this.sendVariablesResponse(request, entry.values);
			return;
		}
		this.enqueueLazyVariablesRequest(request, ref, entry.descriptor);
	}

	private handleEvaluate(request: ProtocolRequest): void {
		const args = (request.arguments as
			| {
					expression?: string;
					context?: string;
			  }
			| undefined) ?? { expression: "" };
		const context = args.context ?? "watch";
		if (context === "hover") {
			this.sendResponse(
				request,
				{
					result: "",
					variablesReference: 0,
				},
				false,
				"Hover evaluation is not supported by the mantra debugger."
			);
			return;
		}
		if (this.stopState === undefined) {
			this.sendResponse(
				request,
				{
					result: "",
					variablesReference: 0,
				},
				false,
				"Watch evaluation requires a paused debug session."
			);
			return;
		}
		if (!this.inspectSupported) {
			this.sendResponse(
				request,
				{
					result: "",
					variablesReference: 0,
				},
				false,
				"Watch evaluation requires inspect support in the mantra runtime."
			);
			return;
		}

		const parsed = parseWatchExpression(args.expression ?? "");
		if (parsed.value === undefined) {
			this.sendResponse(
				request,
				{
					result: "",
					variablesReference: 0,
				},
				false,
				parsed.error ?? "Invalid watch expression."
			);
			return;
		}

		this.enqueueEvaluateRequest(request, parsed.value.domain, parsed.value.path);
	}

	private handleContinue(request: ProtocolRequest): void {
		this.handleResumeCommand(request, "continue");
	}

	private handleResumeCommand(
		request: ProtocolRequest,
		command: "continue" | "next" | "step" | "finish"
	): void {
		if (this.runtime === undefined || !this.runtime.stdin.writable) {
			this.sendResponse(request, {}, false, "Debugger runtime is not active.");
			return;
		}

		this.runtime.stdin.write(`${command}\n`);
		this.stopState = undefined;
		this.resetInspectState();
		this.sendResponse(request, {
			allThreadsContinued: true,
		});
		this.sendEvent("continued", {
			threadId: this.threadId,
			allThreadsContinued: true,
		});
	}

	private startRuntime(config: MantraResolvedDebugConfiguration): void {
		this.stopRuntime();
		const sourceBreakpoints = this.getAllSourceBreakpoints();
		const launchSpec = createRuntimeLaunchSpec(config, sourceBreakpoints);
		const child = cp.spawn(launchSpec.program, launchSpec.args, {
			cwd: launchSpec.cwd,
			env: launchSpec.env,
			shell: false,
			windowsHide: true,
		});
		this.runtime = child;
		this.terminated = false;
		this.stopState = undefined;
		this.resetInspectState();
		this.inspectSupported = true;
		this.inspectTreeSupported = true;
		this.stdoutRemainder = "";
		this.stderrRemainder = "";

		this.sendEvent("thread", {
			reason: "started",
			threadId: this.threadId,
		});

		child.stdout.on("data", (chunk: Buffer) => {
			this.handleRuntimeChunk(chunk.toString(), "stdout");
		});
		child.stderr.on("data", (chunk: Buffer) => {
			this.handleRuntimeChunk(chunk.toString(), "stderr");
		});
		child.on("error", (error: Error) => {
			this.sendEvent("output", {
				category: "stderr",
				output: `Failed to launch mantra debugger runtime: ${error.message}\n`,
			});
		});
		child.on("close", (code: number | null) => {
			this.runtime = undefined;
			this.stdoutRemainder = "";
			this.stderrRemainder = "";
			this.sendTerminated(code ?? 0);
		});
	}

	private stopRuntime(): void {
		if (this.runtime !== undefined) {
			this.runtime.kill();
			this.runtime = undefined;
		}
		this.resetInspectState();
	}

	private handleRuntimeChunk(chunk: string, channel: "stdout" | "stderr"): void {
		const remainder = channel === "stdout" ? this.stdoutRemainder : this.stderrRemainder;
		const combined = remainder + chunk;
		const parts = combined.split(/\r?\n/);
		const tail = parts.pop() ?? "";

		for (const line of parts) {
			this.processRuntimeLine(line, channel);
		}

		if (channel === "stdout") {
			this.stdoutRemainder = tail;
		} else {
			this.stderrRemainder = tail;
		}
	}

	private processRuntimeLine(line: string, channel: "stdout" | "stderr"): void {
		if (this.tryProcessInspectValueLine(line)) {
			return;
		}

		if (this.tryProcessInspectChildrenLine(line)) {
			return;
		}

		if (this.tryProcessInspectLine(line)) {
			return;
		}

		this.sendEvent("output", {
			category: channel,
			output: `${line}\n`,
		});

		const inspectUnsupportedMatch = line.match(/^Unknown debugger command:\s*inspect$/i);
		if (inspectUnsupportedMatch !== null) {
			this.inspectSupported = false;
			this.inspectRequestInFlight = false;
			if (this.inspectChildrenRequestActive !== undefined) {
				this.resolveLazyVariablesFallback();
			}
			this.failActiveEvaluateRequest(
				"Watch evaluation requires inspect value support in the mantra runtime."
			);
			this.flushPendingStackTraceRequests();
		}

		if (
			this.inspectChildrenRequestActive !== undefined &&
			line.startsWith("Usage: inspect ")
		) {
			this.resolveLazyVariablesFallback();
		}
		if (
			this.inspectValueRequestActive !== undefined &&
			line.startsWith("Usage: inspect ")
		) {
			this.failActiveEvaluateRequest(
				"Watch evaluation requires inspect value support in the mantra runtime."
			);
		}

		const pauseMatch = line.match(/^Debugger paused:\s*(.+)$/i);
		if (pauseMatch !== null) {
			const reasonText = pauseMatch[1].trim().toLowerCase();
			const reason =
				reasonText === "breakpoint"
					? "breakpoint"
					: reasonText === "step"
						? "step"
					: reasonText === "exception"
						? "exception"
						: "pause";
			this.stopState = {
				reason,
				message: pauseMatch[1].trim(),
			};
			this.sendEvent("stopped", {
				reason,
				description: pauseMatch[1].trim(),
				threadId: this.threadId,
				allThreadsStopped: true,
			});
			this.clearVariableScopes();
			this.inspectSnapshot = undefined;
			this.inspectCapture = undefined;
			this.inspectChildrenCapture = undefined;
			this.requestInspectSnapshot();
			return;
		}

		const breakpointMatch = line.match(/^Breakpoint hit:\s*source\s+(.+)$/i);
		if (breakpointMatch !== null) {
			const location = this.parseSourceSpec(breakpointMatch[1].trim());
			if (this.stopState === undefined) {
				this.stopState = {
					reason: "breakpoint",
					message: breakpointMatch[1].trim(),
					location,
				};
			} else {
				this.stopState = {
					...this.stopState,
					location,
				};
			}
			this.flushPendingStackTraceRequests();
		}
	}

	private parseSourceSpec(value: string): RuntimeStopLocation | undefined {
		let spec = value.trim();
		if (spec.startsWith("*")) {
			spec = spec.slice(1);
		}

		const full = spec.match(/^(.*):(\d+):(\d+)$/);
		if (full !== null) {
			return {
				file: full[1],
				line: this.normalizePositiveInteger(Number.parseInt(full[2], 10)),
				column: this.normalizePositiveInteger(Number.parseInt(full[3], 10)),
			};
		}
		const fileLine = spec.match(/^(.*):(\d+)$/);
		if (fileLine !== null) {
			return {
				file: fileLine[1],
				line: this.normalizePositiveInteger(Number.parseInt(fileLine[2], 10)),
				column: 1,
			};
		}
		const lineOnly = this.normalizePositiveInteger(Number.parseInt(spec, 10));
		if (lineOnly !== undefined) {
			return {
				file: this.launchConfig?.file,
				line: lineOnly,
				column: 1,
			};
		}
		return undefined;
	}

	private sendStackTraceResponse(request: ProtocolRequest): void {
		const frame = this.createTopStackFrame();
		this.sendResponse(request, {
			stackFrames: [frame],
			totalFrames: 1,
		});
	}

	private flushPendingStackTraceRequests(): void {
		if (this.pendingStackTraceRequests.length === 0) {
			return;
		}

		const pending = this.pendingStackTraceRequests.splice(0);
		for (const request of pending) {
			this.sendStackTraceResponse(request);
		}
	}

	private createTopStackFrame(): Record<string, unknown> {
		const location =
			this.stopState?.location ?? this.inspectSnapshot?.pauseLocation;
		const filePath = location?.file ?? this.launchConfig?.file;
		const line = location?.line ?? 1;
		const column = location?.column ?? 1;

		const frame: Record<string, unknown> = {
			id: 1,
			name: this.stopState?.message ?? "Mantra",
			line,
			column,
		};
		if (filePath !== undefined && filePath !== "") {
			frame.source = {
				name: filePath.split(/[\\/]/).pop(),
				path: filePath,
			};
		}
		return frame;
	}

	private clearVariableScopes(): void {
		this.variableScopes.clear();
		this.nextVariableReference = 1;
	}

	private createStaticScopeVariables(values: ScopeVariable[]): number {
		const reference = this.nextVariableReference++;
		this.variableScopes.set(reference, {
			kind: "static",
			values,
		});
		return reference;
	}

	private createStaticScopeVariablesFromRecord(
		values: Record<string, string>
	): number {
		const variables: ScopeVariable[] = [];
		for (const [name, value] of Object.entries(values)) {
			variables.push({
				name,
				value,
				variablesReference: 0,
			});
		}
		return this.createStaticScopeVariables(variables);
	}

	private createLazyScopeVariables(
		descriptor: LazyInspectScopeDescriptor
	): number {
		const reference = this.nextVariableReference++;
		this.variableScopes.set(reference, {
			kind: "lazy",
			descriptor,
		});
		return reference;
	}

	private sendVariablesResponse(
		request: ProtocolRequest,
		variables: readonly ScopeVariable[]
	): void {
		this.sendResponse(request, {
			variables: variables.map((variable) => ({
				name: variable.name,
				value: variable.value,
				variablesReference: variable.variablesReference ?? 0,
			})),
		});
	}

	private buildInspectListScopeEntries(
		items: readonly InspectVariableRef[],
		total?: number,
		truncated?: number
	): ScopeVariable[] {
		const variables: ScopeVariable[] = [];
		if (total !== undefined) {
			variables.push({ name: "count", value: `${total}`, variablesReference: 0 });
		}
		if (truncated !== undefined && truncated > 0) {
			variables.push({
				name: "truncated",
				value: `${truncated}`,
				variablesReference: 0,
			});
		}
		for (let i = 0; i < items.length; i += 1) {
			const item = items[i];
			const name = item.name.trim() === "" ? `<unnamed:${i}>` : item.name;
			variables.push({
				name,
				value: `ref ${item.ref}`,
				variablesReference: 0,
			});
		}
		if (variables.length === 0) {
			variables.push({ name: "<none>", value: "", variablesReference: 0 });
		}
		return variables;
	}

	private buildInspectEventScopeEntries(
		events: readonly string[],
		total?: number,
		truncated?: number
	): ScopeVariable[] {
		const variables: ScopeVariable[] = [];
		if (total !== undefined) {
			variables.push({ name: "count", value: `${total}`, variablesReference: 0 });
		}
		if (truncated !== undefined && truncated > 0) {
			variables.push({
				name: "truncated",
				value: `${truncated}`,
				variablesReference: 0,
			});
		}
		for (let i = 0; i < events.length; i += 1) {
			variables.push({
				name: `event[${i}]`,
				value: events[i],
				variablesReference: 0,
			});
		}
		if (variables.length === 0) {
			variables.push({ name: "<none>", value: "", variablesReference: 0 });
		}
		return variables;
	}

	private resetInspectState(): void {
		this.inspectSnapshot = undefined;
		this.inspectCapture = undefined;
		this.inspectRequestInFlight = false;
		this.inspectChildrenCapture = undefined;
		this.inspectValueCapture = undefined;
		this.flushPendingStackTraceRequests();
		this.flushPendingEvaluateRequests("Watch evaluation canceled.");
		this.flushPendingLazyVariablesRequests();
		this.clearVariableScopes();
	}

	private flushPendingLazyVariablesRequests(): void {
		if (this.inspectChildrenRequestActive !== undefined) {
			this.sendVariablesResponse(this.inspectChildrenRequestActive.request, []);
			this.inspectChildrenRequestActive = undefined;
		}
		while (this.inspectChildrenQueue.length > 0) {
			const pending = this.inspectChildrenQueue.shift();
			if (pending !== undefined) {
				this.sendVariablesResponse(pending.request, []);
			}
		}
	}

	private enqueueLazyVariablesRequest(
		request: ProtocolRequest,
		reference: number,
		descriptor: LazyInspectScopeDescriptor
	): void {
		if (!this.inspectTreeSupported) {
			this.sendVariablesResponse(request, descriptor.fallbackVariables ?? []);
			return;
		}
		if (this.runtime === undefined || !this.runtime.stdin.writable) {
			this.sendVariablesResponse(request, descriptor.fallbackVariables ?? []);
			return;
		}
		this.inspectChildrenQueue.push({
			request,
			reference,
			descriptor,
			sawLegacySnapshot: false,
		});
		this.pumpLazyVariablesRequests();
	}

	private pumpLazyVariablesRequests(): void {
		if (this.inspectChildrenRequestActive !== undefined) {
			return;
		}
		if (this.runtime === undefined || !this.runtime.stdin.writable) {
			return;
		}
		const pending = this.inspectChildrenQueue.shift();
		if (pending === undefined) {
			return;
		}
		this.inspectChildrenRequestActive = pending;
		this.inspectChildrenCapture = undefined;
		this.runtime.stdin.write(
			`${buildInspectChildrenCommand(
				pending.descriptor.domain,
				pending.descriptor.path
			)}\n`
		);
	}

	private completeLazyVariablesRequest(variables: ScopeVariable[]): void {
		const pending = this.inspectChildrenRequestActive;
		if (pending === undefined) {
			return;
		}
		this.variableScopes.set(pending.reference, {
			kind: "static",
			values: variables,
		});
		this.inspectChildrenCapture = undefined;
		this.inspectChildrenRequestActive = undefined;
		this.sendVariablesResponse(pending.request, variables);
		this.pumpLazyVariablesRequests();
	}

	private resolveLazyVariablesFallback(): void {
		const pending = this.inspectChildrenRequestActive;
		if (pending === undefined) {
			return;
		}
		this.inspectTreeSupported = false;
		this.completeLazyVariablesRequest(pending.descriptor.fallbackVariables ?? []);
	}

	private enqueueEvaluateRequest(
		request: ProtocolRequest,
		domain: LazyInspectDomain,
		path: string
	): void {
		if (this.runtime === undefined || !this.runtime.stdin.writable) {
			this.sendResponse(
				request,
				{
					result: "",
					variablesReference: 0,
				},
				false,
				"Debugger runtime is not active."
			);
			return;
		}
		this.inspectValueQueue.push({
			request,
			domain,
			path,
		});
		this.pumpEvaluateRequests();
	}

	private pumpEvaluateRequests(): void {
		if (this.inspectValueRequestActive !== undefined) {
			return;
		}
		if (this.runtime === undefined || !this.runtime.stdin.writable) {
			return;
		}
		const pending = this.inspectValueQueue.shift();
		if (pending === undefined) {
			return;
		}
		this.inspectValueRequestActive = pending;
		this.inspectValueCapture = undefined;
		this.runtime.stdin.write(
			`${buildInspectValueCommand(pending.domain, pending.path)}\n`
		);
	}

	private completeEvaluateRequest(snapshot: RuntimeInspectValueSnapshot): void {
		const pending = this.inspectValueRequestActive;
		if (pending === undefined) {
			return;
		}

		const variablesReference =
			snapshot.hasChildren === true
				? this.createLazyScopeVariables({
						domain: snapshot.domain ?? pending.domain,
						path: snapshot.query ?? pending.path,
						resolvedPath: snapshot.resolvedPath,
						preview: snapshot.preview,
						hasChildren: true,
				  })
				: 0;
		const body: Record<string, unknown> = {
			result: formatInspectValueResult(snapshot),
			variablesReference,
		};
		if (snapshot.domain !== undefined) {
			body.type = snapshot.domain;
		}

		this.inspectValueCapture = undefined;
		this.inspectValueRequestActive = undefined;
		this.sendResponse(pending.request, body);
		this.pumpEvaluateRequests();
	}

	private failActiveEvaluateRequest(message: string): void {
		const pending = this.inspectValueRequestActive;
		if (pending === undefined) {
			return;
		}
		this.inspectValueCapture = undefined;
		this.inspectValueRequestActive = undefined;
		this.sendResponse(
			pending.request,
			{
				result: "",
				variablesReference: 0,
			},
			false,
			message
		);
		this.pumpEvaluateRequests();
	}

	private flushPendingEvaluateRequests(message: string): void {
		this.failActiveEvaluateRequest(message);
		while (this.inspectValueQueue.length > 0) {
			const pending = this.inspectValueQueue.shift();
			if (pending !== undefined) {
				this.sendResponse(
					pending.request,
					{
						result: "",
						variablesReference: 0,
					},
					false,
					message
				);
			}
		}
	}

	private parseInspectBoolean(value: string): boolean | undefined {
		if (value === "1") {
			return true;
		}
		if (value === "0") {
			return false;
		}
		return undefined;
	}

	private parseInspectReference(value: string): number | undefined {
		const parsed = this.parseInteger(value);
		if (parsed === undefined || parsed < 0) {
			return undefined;
		}
		return parsed;
	}

	private parseLazyInspectDomain(
		value: string
	): LazyInspectDomain | undefined {
		if (value === "vars" || value === "settings") {
			return value;
		}
		return undefined;
	}

	private requestInspectSnapshot(): void {
		if (!this.inspectSupported || this.inspectRequestInFlight) {
			return;
		}
		if (this.runtime === undefined || !this.runtime.stdin.writable) {
			return;
		}
		this.inspectRequestInFlight = true;
		this.runtime.stdin.write("inspect\n");
	}

	private tryProcessInspectLine(line: string): boolean {
		if (!line.startsWith("@inspect\t")) {
			return false;
		}

		const parts = line.split("\t");
		if (parts.length < 2) {
			return true;
		}

		const section = parts[1];
		if (section === "begin") {
			if (this.inspectChildrenRequestActive !== undefined) {
				this.inspectChildrenRequestActive.sawLegacySnapshot = true;
				this.inspectTreeSupported = false;
			}
			this.inspectCapture = {
				frame: {},
				context: {},
				variables: [],
				settings: [],
				events: [],
			};
			return true;
		}

		if (section === "end") {
			if (this.inspectCapture !== undefined) {
				this.inspectSnapshot = this.inspectCapture;
				this.inspectCapture = undefined;
			}
			this.inspectRequestInFlight = false;
			if (
				this.inspectChildrenRequestActive !== undefined &&
				this.inspectChildrenRequestActive.sawLegacySnapshot
			) {
				this.resolveLazyVariablesFallback();
			}
			this.flushPendingStackTraceRequests();
			return true;
		}

		if (this.inspectCapture === undefined) {
			return true;
		}

		switch (section) {
			case "pause":
				if (parts.length >= 4) {
					const key = parts[2];
					const value = this.joinInspectValue(parts, 3);
					if (key === "reason") {
						this.inspectCapture.pauseReason = value;
					} else if (key === "message") {
						this.inspectCapture.pauseMessage = value;
					} else if (key === "source-path") {
						this.inspectCapture.pauseLocation = {
							...(this.inspectCapture.pauseLocation ?? {}),
							file: value,
						};
					} else if (key === "source-line") {
						const parsed = this.parseNonNegativeInteger(value);
						if (parsed !== undefined) {
							this.inspectCapture.pauseLocation = {
								...(this.inspectCapture.pauseLocation ?? {}),
								line: parsed,
							};
						}
					} else if (key === "source-col") {
						const parsed = this.parseNonNegativeInteger(value);
						if (parsed !== undefined) {
							this.inspectCapture.pauseLocation = {
								...(this.inspectCapture.pauseLocation ?? {}),
								column: parsed,
							};
						}
					}
				}
				return true;
			case "frame":
				if (parts.length >= 4) {
					this.inspectCapture.frame[parts[2]] = this.joinInspectValue(parts, 3);
				}
				return true;
			case "context":
				if (parts.length >= 4) {
					this.inspectCapture.context[parts[2]] = this.joinInspectValue(parts, 3);
				}
				return true;
			case "vars":
				if (parts.length >= 4) {
					const key = parts[2];
					const parsed = this.parseNonNegativeInteger(this.joinInspectValue(parts, 3));
					if (key === "count" && parsed !== undefined) {
						this.inspectCapture.variablesCount = parsed;
					} else if (key === "truncated" && parsed !== undefined) {
						this.inspectCapture.variablesTruncated = parsed;
					}
				}
				return true;
			case "settings":
				if (parts.length >= 4) {
					const key = parts[2];
					const parsed = this.parseNonNegativeInteger(this.joinInspectValue(parts, 3));
					if (key === "count" && parsed !== undefined) {
						this.inspectCapture.settingsCount = parsed;
					} else if (key === "truncated" && parsed !== undefined) {
						this.inspectCapture.settingsTruncated = parsed;
					}
				}
				return true;
			case "events":
				if (parts.length >= 4) {
					const key = parts[2];
					const parsed = this.parseNonNegativeInteger(this.joinInspectValue(parts, 3));
					if (key === "count" && parsed !== undefined) {
						this.inspectCapture.eventsCount = parsed;
					} else if (key === "truncated" && parsed !== undefined) {
						this.inspectCapture.eventsTruncated = parsed;
					}
				}
				return true;
			case "var":
				if (parts.length >= 4) {
					const ref = this.parseInteger(parts[3]);
					if (ref !== undefined) {
						this.inspectCapture.variables.push({
							name: parts[2],
							ref,
						});
					}
				}
				return true;
			case "setting":
				if (parts.length >= 4) {
					const ref = this.parseInteger(parts[3]);
					if (ref !== undefined) {
						this.inspectCapture.settings.push({
							name: parts[2],
							ref,
						});
					}
				}
				return true;
			case "event":
				if (parts.length >= 3) {
					this.inspectCapture.events.push(this.joinInspectValue(parts, 2));
				}
				return true;
		}

		return true;
	}

	private tryProcessInspectValueLine(line: string): boolean {
		if (!line.startsWith("@inspect-value\t")) {
			return false;
		}

		const parts = line.split("\t");
		if (parts.length < 2) {
			return true;
		}

		const section = parts[1];
		if (section === "begin") {
			this.inspectValueCapture = {};
			return true;
		}

		if (section === "end") {
			const pending = this.inspectValueRequestActive;
			if (pending !== undefined) {
				this.completeEvaluateRequest({
					domain: this.inspectValueCapture?.domain ?? pending.domain,
					query: this.inspectValueCapture?.query ?? pending.path,
					resolvedPath: this.inspectValueCapture?.resolvedPath,
					present: this.inspectValueCapture?.present,
					ref: this.inspectValueCapture?.ref,
					hasChildren: this.inspectValueCapture?.hasChildren,
					preview: this.inspectValueCapture?.preview,
				});
			}
			this.inspectValueCapture = undefined;
			return true;
		}

		if (this.inspectValueCapture === undefined) {
			return true;
		}

		switch (section) {
			case "domain": {
				const domain = this.parseLazyInspectDomain(this.joinInspectValue(parts, 2));
				if (domain !== undefined) {
					this.inspectValueCapture.domain = domain;
				}
				return true;
			}
			case "query":
				this.inspectValueCapture.query = this.joinInspectValue(parts, 2);
				return true;
			case "resolved":
				this.inspectValueCapture.resolvedPath = this.joinInspectValue(parts, 2);
				return true;
			case "present":
				this.inspectValueCapture.present = this.parseInspectBoolean(
					this.joinInspectValue(parts, 2)
				);
				return true;
			case "ref":
				this.inspectValueCapture.ref = this.parseInspectReference(
					this.joinInspectValue(parts, 2)
				);
				return true;
			case "has-children":
				this.inspectValueCapture.hasChildren = this.parseInspectBoolean(
					this.joinInspectValue(parts, 2)
				);
				return true;
			case "preview":
				this.inspectValueCapture.preview = this.joinInspectValue(parts, 2);
				return true;
		}

		return true;
	}

	private tryProcessInspectChildrenLine(line: string): boolean {
		if (!line.startsWith("@inspect-children\t")) {
			return false;
		}

		const parts = line.split("\t");
		if (parts.length < 2) {
			return true;
		}

		const section = parts[1];
		if (section === "begin") {
			this.inspectChildrenCapture = {
				children: [],
			};
			return true;
		}

		if (section === "end") {
			const pending = this.inspectChildrenRequestActive;
			const capture = this.inspectChildrenCapture;
			if (pending !== undefined) {
				const snapshot: RuntimeInspectChildrenSnapshot = {
					children: capture?.children ?? [],
					domain: capture?.domain ?? pending.descriptor.domain,
					query: capture?.query ?? pending.descriptor.path,
					resolvedPath:
						capture?.resolvedPath ?? pending.descriptor.resolvedPath,
					present: capture?.present,
					ref: capture?.ref,
					hasChildren: capture?.hasChildren,
					preview: capture?.preview ?? pending.descriptor.preview,
					count: capture?.count,
				};
				this.completeLazyVariablesRequest(
					buildLazyInspectVariables(snapshot, (descriptor) =>
						this.createLazyScopeVariables(descriptor)
					)
				);
			}
			this.inspectChildrenCapture = undefined;
			return true;
		}

		if (this.inspectChildrenCapture === undefined) {
			return true;
		}

		switch (section) {
			case "domain": {
				const domain = this.parseLazyInspectDomain(this.joinInspectValue(parts, 2));
				if (domain !== undefined) {
					this.inspectChildrenCapture.domain = domain;
				}
				return true;
			}
			case "query":
				this.inspectChildrenCapture.query = this.joinInspectValue(parts, 2);
				return true;
			case "resolved":
				this.inspectChildrenCapture.resolvedPath = this.joinInspectValue(parts, 2);
				return true;
			case "present":
				this.inspectChildrenCapture.present = this.parseInspectBoolean(
					this.joinInspectValue(parts, 2)
				);
				return true;
			case "ref":
				this.inspectChildrenCapture.ref = this.parseInspectReference(
					this.joinInspectValue(parts, 2)
				);
				return true;
			case "has-children":
				this.inspectChildrenCapture.hasChildren = this.parseInspectBoolean(
					this.joinInspectValue(parts, 2)
				);
				return true;
			case "preview":
				this.inspectChildrenCapture.preview = this.joinInspectValue(parts, 2);
				return true;
			case "count": {
				const count = this.parseNonNegativeInteger(this.joinInspectValue(parts, 2));
				if (count !== undefined) {
					this.inspectChildrenCapture.count = count;
				}
				return true;
			}
			case "child":
				if (parts.length >= 7) {
					this.inspectChildrenCapture.children.push({
						segment: parts[2],
						path: parts[3],
						resolvedPath: parts[4] === "" ? undefined : parts[4],
						ref: this.parseInspectReference(parts[5]),
						hasChildren: this.parseInspectBoolean(parts[6]) === true,
						preview: this.joinInspectValue(parts, 7),
					});
				}
				return true;
		}

		return true;
	}

	private joinInspectValue(parts: string[], startIndex: number): string {
		if (startIndex >= parts.length) {
			return "";
		}
		return parts.slice(startIndex).join("\t");
	}

	private parseInteger(value: string): number | undefined {
		const parsed = Number.parseInt(value, 10);
		if (!Number.isInteger(parsed)) {
			return undefined;
		}
		return parsed;
	}

	private parseNonNegativeInteger(value: string): number | undefined {
		const parsed = this.parseInteger(value);
		if (parsed === undefined || parsed < 0) {
			return undefined;
		}
		return parsed;
	}

	private sendResponse(
		request: ProtocolRequest,
		body: unknown,
		success = true,
		message?: string
	): void {
		const response: Record<string, unknown> = {
			seq: this.nextSequence(),
			type: "response",
			request_seq: request.seq,
			command: request.command,
			success,
			body,
		};
		if (message !== undefined) {
			response.message = message;
		}
		this.outputEmitter.fire(response);
	}

	private sendEvent(event: string, body?: unknown): void {
		const payload: Record<string, unknown> = {
			seq: this.nextSequence(),
			type: "event",
			event,
		};
		if (body !== undefined) {
			payload.body = body;
		}
		this.outputEmitter.fire(payload);
	}

	private sendTerminated(exitCode: number): void {
		if (this.terminated) {
			return;
		}
		this.terminated = true;
		this.sendEvent("thread", {
			reason: "exited",
			threadId: this.threadId,
		});
		this.sendEvent("exited", { exitCode });
		this.sendEvent("terminated");
	}

	private getAllSourceBreakpoints(): DebugSourceBreakpoint[] {
		const merged: DebugSourceBreakpoint[] = [];
		for (const list of this.sourceBreakpointsByPath.values()) {
			merged.push(...list);
		}
		return merged;
	}

	private normalizePositiveInteger(value: unknown): number | undefined {
		if (typeof value !== "number" || !Number.isInteger(value) || value <= 0) {
			return undefined;
		}
		return value;
	}

	private normalizeSourcePath(value: string): string {
		const trimmed = value.trim();
		if (trimmed.toLowerCase().startsWith("file://")) {
			try {
				return vscode.Uri.parse(trimmed).fsPath;
			} catch {
				return trimmed;
			}
		}
		return trimmed;
	}

	private isRequestMessage(message: unknown): message is ProtocolRequest {
		if (typeof message !== "object" || message === null) {
			return false;
		}
		const candidate = message as {
			type?: unknown;
			command?: unknown;
			seq?: unknown;
		};
		return (
			candidate.type === "request" &&
			typeof candidate.command === "string" &&
			typeof candidate.seq === "number"
		);
	}

	private nextSequence(): number {
		const seq = this.sequence;
		this.sequence += 1;
		return seq;
	}
}

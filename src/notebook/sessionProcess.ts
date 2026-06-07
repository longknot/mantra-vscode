import { ChildProcessWithoutNullStreams, spawn } from "child_process";
import * as readline from "readline";

export interface MantraOutput {
	mime: string;
	data: unknown;
	encoding?: string;
	metadata?: Record<string, unknown>;
}

export interface MantraResult {
	text: string;
	kind: string;
	format: string;
	items: string[];
	events: string[];
	outputs: MantraOutput[];
}

export interface MantraServerError {
	code: string;
	message: string;
}

export interface MantraServerResponse {
	id: number | string;
	ok: boolean;
	result?: MantraResult;
	error?: MantraServerError;
}

export interface MantraSessionProcessOptions {
	program: string;
	args?: string[];
	cwd?: string;
	env?: NodeJS.ProcessEnv;
}

interface PendingRequest {
	resolve: (response: MantraServerResponse) => void;
	reject: (error: Error) => void;
}

function normalizeResult(value: unknown): MantraResult | undefined {
	if (value === null || typeof value !== "object") {
		return undefined;
	}
	const input = value as Partial<MantraResult>;
	const outputs = Array.isArray(input.outputs)
		? input.outputs.flatMap((item): MantraOutput[] => {
				if (item === null || typeof item !== "object") {
					return [];
				}
				const output = item as Partial<MantraOutput>;
				if (typeof output.mime !== "string" || !("data" in output)) {
					return [];
				}
				return [
					{
						mime: output.mime,
						data: output.data,
						encoding:
							typeof output.encoding === "string"
								? output.encoding
								: undefined,
						metadata:
							output.metadata !== null &&
							typeof output.metadata === "object" &&
							!Array.isArray(output.metadata)
								? (output.metadata as Record<string, unknown>)
								: undefined,
					},
				];
			})
		: [];
	return {
		text: typeof input.text === "string" ? input.text : "",
		kind: typeof input.kind === "string" ? input.kind : "",
		format: typeof input.format === "string" ? input.format : "",
		items: Array.isArray(input.items)
			? input.items.filter((item): item is string => typeof item === "string")
			: [],
		events: Array.isArray(input.events)
			? input.events.filter((item): item is string => typeof item === "string")
			: [],
		outputs,
	};
}

export function parseMantraServerResponse(line: string): MantraServerResponse {
	const value: unknown = JSON.parse(line);
	if (value === null || typeof value !== "object") {
		throw new Error("Mantra server response must be a JSON object.");
	}
	const input = value as {
		id?: unknown;
		ok?: unknown;
		result?: unknown;
		error?: unknown;
	};
	if (
		typeof input.id !== "number" &&
		typeof input.id !== "string"
	) {
		throw new Error("Mantra server response is missing a request id.");
	}
	if (typeof input.ok !== "boolean") {
		throw new Error("Mantra server response is missing an ok flag.");
	}

	let error: MantraServerError | undefined;
	if (input.error !== null && typeof input.error === "object") {
		const errorInput = input.error as Partial<MantraServerError>;
		error = {
			code:
				typeof errorInput.code === "string"
					? errorInput.code
					: "runtime_error",
			message:
				typeof errorInput.message === "string"
					? errorInput.message
					: "Unknown Mantra server error.",
		};
	}

	return {
		id: input.id,
		ok: input.ok,
		result: normalizeResult(input.result),
		error,
	};
}

export class MantraSessionProcess {
	private child: ChildProcessWithoutNullStreams | undefined;
	private nextRequestId = 1;
	private pending = new Map<number, PendingRequest>();
	private requestQueue: Promise<void> = Promise.resolve();
	private stderr = "";
	private disposed = false;

	public constructor(private readonly options: MantraSessionProcessOptions) {}

	public request(
		method: string,
		params: Record<string, unknown> = {}
	): Promise<MantraServerResponse> {
		if (this.disposed) {
			return Promise.reject(new Error("Mantra session has been disposed."));
		}
		const operation = this.requestQueue.then(() =>
			this.sendRequest(method, params)
		);
		this.requestQueue = operation.then(
			() => undefined,
			() => undefined
		);
		return operation;
	}

	public exec(code: string): Promise<MantraServerResponse> {
		return this.request("exec", { code });
	}

	public reset(): Promise<MantraServerResponse> {
		return this.request("session.reset");
	}

	public scan(pattern: string): Promise<MantraServerResponse> {
		return this.request("scan", { pattern });
	}

	public queryChildren(prefix: string): Promise<MantraServerResponse> {
		return this.request("query_children", { prefix });
	}

	public events(clear = false): Promise<MantraServerResponse> {
		return this.request("events", { clear });
	}

	public async restart(): Promise<void> {
		this.interrupt();
		await this.requestQueue;
	}

	public interrupt(): void {
		const child = this.child;
		if (child === undefined) {
			return;
		}
		this.child = undefined;
		child.kill();
		this.rejectPending(new Error("Mantra execution was interrupted; session state was reset."));
	}

	public dispose(): void {
		if (this.disposed) {
			return;
		}
		this.disposed = true;
		const child = this.child;
		this.child = undefined;
		if (child !== undefined) {
			child.kill();
		}
		this.rejectPending(new Error("Mantra session was disposed."));
	}

	private ensureProcess(): ChildProcessWithoutNullStreams {
		if (this.child !== undefined) {
			return this.child;
		}
		if (this.disposed) {
			throw new Error("Mantra session has been disposed.");
		}

		this.stderr = "";
		const child = spawn(this.options.program, this.options.args ?? [], {
			cwd: this.options.cwd,
			env: this.options.env ?? process.env,
			stdio: ["pipe", "pipe", "pipe"],
		});
		this.child = child;

		const lines = readline.createInterface({ input: child.stdout });
		lines.on("line", (line) => this.handleResponseLine(child, line));
		child.stderr.setEncoding("utf8");
		child.stderr.on("data", (chunk: string) => {
			this.stderr = (this.stderr + chunk).slice(-8192);
		});
		child.on("error", (error) => this.handleProcessFailure(child, error));
		child.on("exit", (code, signal) => {
			if (this.child !== child) {
				return;
			}
			this.child = undefined;
			const detail = this.stderr.trim();
			const reason =
				signal !== null
					? `signal ${signal}`
					: `exit code ${code === null ? "unknown" : code}`;
			const suffix = detail === "" ? "" : `: ${detail}`;
			this.rejectPending(
				new Error(`Mantra server stopped with ${reason}${suffix}`)
			);
		});
		return child;
	}

	private sendRequest(
		method: string,
		params: Record<string, unknown>
	): Promise<MantraServerResponse> {
		const child = this.ensureProcess();
		const id = this.nextRequestId++;
		const payload = JSON.stringify({ id, method, params });

		return new Promise<MantraServerResponse>((resolve, reject) => {
			this.pending.set(id, { resolve, reject });
			child.stdin.write(`${payload}\n`, (error) => {
				if (error === null || error === undefined) {
					return;
				}
				this.pending.delete(id);
				reject(error);
			});
		});
	}

	private handleResponseLine(
		child: ChildProcessWithoutNullStreams,
		line: string
	): void {
		if (this.child !== child || line.trim() === "") {
			return;
		}
		let response: MantraServerResponse;
		try {
			response = parseMantraServerResponse(line);
		} catch (error) {
			this.handleProcessFailure(
				child,
				error instanceof Error ? error : new Error(String(error))
			);
			child.kill();
			return;
		}
		if (typeof response.id !== "number") {
			return;
		}
		const pending = this.pending.get(response.id);
		if (pending === undefined) {
			return;
		}
		this.pending.delete(response.id);
		pending.resolve(response);
	}

	private handleProcessFailure(
		child: ChildProcessWithoutNullStreams,
		error: Error
	): void {
		if (this.child !== child) {
			return;
		}
		this.child = undefined;
		this.rejectPending(error);
	}

	private rejectPending(error: Error): void {
		for (const request of this.pending.values()) {
			request.reject(error);
		}
		this.pending.clear();
	}
}

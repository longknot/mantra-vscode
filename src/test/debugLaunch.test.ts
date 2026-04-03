import * as assert from "assert";
import {
	buildSourceBreakpointArgs,
	buildSourceLineFallbackArgs,
} from "../debug/breakpoints";
import {
	buildDebuggerLaunchArgs,
	createRuntimeLaunchSpec,
	normalizeResolvedDebugConfiguration,
} from "../debug/launch";

suite("Debug Launch Builder", () => {
	test("normalizes default debug configuration values", () => {
		const normalized = normalizeResolvedDebugConfiguration({}, "/tmp/workspace");

		assert.strictEqual(normalized.type, "mantra");
		assert.strictEqual(normalized.request, "launch");
		assert.strictEqual(normalized.name, "Mantra Debug");
		assert.strictEqual(normalized.program, "/tmp/workspace/bin/mantra");
		assert.strictEqual(normalized.file, "${file}");
		assert.strictEqual(normalized.cwd, "/tmp/workspace");
		assert.strictEqual(normalized.raw, false);
		assert.strictEqual(normalized.debugIR, false);
		assert.strictEqual(normalized.postmortem, false);
		assert.strictEqual(normalized.eventLog, "off");
		assert.strictEqual(normalized.headDispatch, true);
		assert.strictEqual(normalized.backtracking, false);
		assert.strictEqual(normalized.sourceLineFallback, false);
		assert.deepStrictEqual(normalized.args, []);
	});

	test("builds source breakpoint args with dedupe and col support", () => {
		assert.deepStrictEqual(
			buildSourceBreakpointArgs([
				{ path: "/tmp/a.m", line: 10 },
				{ path: "/tmp/a.m", line: 10 },
				{ path: "/tmp/a.m", line: 11, column: 3 },
				{ path: "/tmp/b.m", line: 1, enabled: false },
			]),
			[
				"--break-source=/tmp/a.m:10",
				"--break-source=*a.m:10",
				"--break-source=/tmp/a.m:11:3",
				"--break-source=*a.m:11:3",
			]
		);
	});

	test("builds runtime launch args from debugger config and breakpoints", () => {
		const config = normalizeResolvedDebugConfiguration(
			{
				program: "/opt/mantra/bin/mantra",
				file: "/tmp/workspace/input.m",
				cwd: "/tmp/workspace",
				raw: true,
				debugIR: true,
				postmortem: true,
				eventLog: "trace,json",
				beamWidth: 5,
				congruenceBudget: 0,
				headDispatch: false,
				backtracking: true,
				sourceLineFallback: true,
				args: ["--custom-flag"],
				env: { MANTRA_ENV: "1" },
				semanticBreakpoints: {
					callable: ["main.ping"],
					statement: ["{ ping b }"],
					rule: ["*step*"],
					inference: ["*step=1*"],
				},
			},
			"/tmp/workspace"
		);

		const args = buildDebuggerLaunchArgs(config, [
			{ path: "/tmp/workspace/input.m", line: 3 },
		]);

		assert.deepStrictEqual(args, [
			"--debugger-cli",
			"--raw",
			"--debug-ir",
			"--debugger-postmortem",
			"--event-log=trace,json",
			"--beam-width=5",
			"--congruence-budget=0",
			"--no-head-dispatch",
			"--backtracking",
			"--break-callable=main.ping",
			"--break-statement={ ping b }",
			"--break-rule=*step*",
			"--break-inference=*step=1*",
			"--break-source=/tmp/workspace/input.m:3",
			"--break-source=*input.m:3",
			"--break-source=3",
			"--custom-flag",
			"/tmp/workspace/input.m",
		]);
	});

	test("builds line-only fallback args only for launch file breakpoints", () => {
		assert.deepStrictEqual(
			buildSourceLineFallbackArgs(
				[
					{ path: "/tmp/workspace/input.m", line: 3 },
					{ path: "/tmp/workspace/input.m", line: 3 },
					{ path: "/tmp/workspace/other.m", line: 3 },
					{ path: "/tmp/workspace/input.m", line: 4, enabled: false },
					{ path: "input.m", line: 5 },
				],
				"/tmp/workspace/input.m"
			),
			["--break-source=3", "--break-source=5"]
		);
	});

	test("creates runtime launch spec with merged env", () => {
		const config = normalizeResolvedDebugConfiguration(
			{
				program: "/opt/mantra/bin/mantra",
				file: "/tmp/workspace/input.m",
				cwd: "/tmp/workspace",
				env: { MANTRA_ENV: "1" },
			},
			"/tmp/workspace"
		);
		const spec = createRuntimeLaunchSpec(config, []);
		assert.strictEqual(spec.program, "/opt/mantra/bin/mantra");
		assert.strictEqual(spec.cwd, "/tmp/workspace");
		assert.strictEqual(spec.env.MANTRA_ENV, "1");
		assert.ok(spec.args.includes("--debugger-cli"));
		assert.ok(spec.args.includes("/tmp/workspace/input.m"));
	});
});

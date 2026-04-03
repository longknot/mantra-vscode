import * as assert from "assert";
import {
	createDiagnosticsRunSpec,
	parseMantraDiagnosticsOutput,
} from "../diagnosticsEngine";

suite("Diagnostics Engine", () => {
	test("builds diagnostics run spec with relative runtime path", () => {
		const spec = createDiagnosticsRunSpec({
			workspaceRoot: "/tmp/workspace",
			runtimePath: "bin/mantra",
			defaultArgs: ["--raw"],
			filePath: "/tmp/workspace/example.m",
		});

		assert.strictEqual(spec.command, "/tmp/workspace/bin/mantra");
		assert.deepStrictEqual(spec.args, ["--raw", "/tmp/workspace/example.m"]);
		assert.strictEqual(spec.cwd, "/tmp/workspace");
	});

	test("builds diagnostics run spec with absolute runtime path", () => {
		const spec = createDiagnosticsRunSpec({
			workspaceRoot: "/tmp/workspace",
			runtimePath: "/opt/mantra/bin/mantra",
			defaultArgs: [],
			filePath: "/tmp/workspace/example.m",
		});

		assert.strictEqual(spec.command, "/opt/mantra/bin/mantra");
		assert.deepStrictEqual(spec.args, ["/tmp/workspace/example.m"]);
	});

	test("parses plain error line", () => {
		const parsed = parseMantraDiagnosticsOutput(
			'Error: Missing assignment target before "="'
		);

		assert.strictEqual(parsed.length, 1);
		assert.strictEqual(parsed[0].severity, "error");
		assert.strictEqual(parsed[0].message, 'Missing assignment target before "="');
		assert.strictEqual(parsed[0].line, undefined);
		assert.strictEqual(parsed[0].column, undefined);
	});

	test("parses file:line:col prefixed diagnostics", () => {
		const parsed = parseMantraDiagnosticsOutput(
			"sandbox/distributive15.m:12:7: Error: expected token"
		);

		assert.strictEqual(parsed.length, 1);
		assert.strictEqual(parsed[0].severity, "error");
		assert.strictEqual(parsed[0].filePath, "sandbox/distributive15.m");
		assert.strictEqual(parsed[0].line, 12);
		assert.strictEqual(parsed[0].column, 7);
		assert.strictEqual(parsed[0].message, "expected token");
	});

	test("parses file(line,col) prefixed warnings", () => {
		const parsed = parseMantraDiagnosticsOutput(
			"sandbox/distributive15.m(9,3): warning: suspicious transform"
		);

		assert.strictEqual(parsed.length, 1);
		assert.strictEqual(parsed[0].severity, "warning");
		assert.strictEqual(parsed[0].filePath, "sandbox/distributive15.m");
		assert.strictEqual(parsed[0].line, 9);
		assert.strictEqual(parsed[0].column, 3);
		assert.strictEqual(parsed[0].message, "suspicious transform");
	});

	test("parses inline line/col when present", () => {
		const parsed = parseMantraDiagnosticsOutput(
			"Error: Assertion failed (sandbox/distributive15.m, line 18, col 2)"
		);

		assert.strictEqual(parsed.length, 1);
		assert.strictEqual(parsed[0].severity, "error");
		assert.strictEqual(parsed[0].filePath, "sandbox/distributive15.m");
		assert.strictEqual(parsed[0].line, 18);
		assert.strictEqual(parsed[0].column, 2);
	});

	test("deduplicates identical diagnostics lines", () => {
		const parsed = parseMantraDiagnosticsOutput(
			[
				"Error: Missing assignment target before \"=\"",
				"Error: Missing assignment target before \"=\"",
			].join("\n")
		);

		assert.strictEqual(parsed.length, 1);
	});
});

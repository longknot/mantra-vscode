import * as assert from "assert";
import * as fs from "fs";
import * as path from "path";
import * as vscode from "vscode";
import { MantraDebugConfigurationProvider } from "../debug/configurationProvider";
import {
	buildRunFileShellCommand,
	buildRunSelectionShellCommand,
	buildRuntimeArgs,
	resolveCommandPath,
	shellQuote,
} from "../runnerCommand";
import {
	buildRunTestsShellCommand,
	buildTestCommandParts,
	inferCaseNameFromPath,
} from "../testRunnerCommand";
import {
	MANTRA_GENERATE_INSTRUCTION_MARKER,
	mergeMantraGenerateInstruction,
	removeMantraGenerateInstruction,
} from "../ai/generateInstructions";

function getMantraExtension(): vscode.Extension<unknown> {
	const extension = vscode.extensions.all.find(
		(ext) => ext.packageJSON?.name === "mantra-vscode"
	);
	assert.ok(extension, "Expected mantra-vscode extension to be installed in test host");
	return extension;
}

suite("Extension Smoke Tests", () => {
	test("builds the notebook renderer as a browser ES module", () => {
		const extension = getMantraExtension();
		const rendererPath = path.join(
			extension.extensionPath,
			"dist",
			"vegaLiteRenderer.js"
		);
		const rendererSource = fs.readFileSync(rendererPath, "utf8");

		assert.match(
			rendererSource,
			/\bexport\s*\{\s*(?:[A-Za-z_$][\w$]*\s+as\s+)?activate\s*\}/
		);
	});

	test("activates extension", async () => {
		const extension = getMantraExtension();
		await extension.activate();
		assert.strictEqual(extension.isActive, true);
	});

	test("registers mantra commands on activation", async () => {
		const extension = getMantraExtension();
		await extension.activate();

		const commands = await vscode.commands.getCommands(true);
		const expected = [
			"mantra.runFile",
			"mantra.runSelection",
			"mantra.runFileRaw",
			"mantra.runFileDebugIR",
			"mantra.runTestsAll",
			"mantra.runTestsFilterCurrentCase",
			"mantra.notebook.new",
			"mantra.notebook.restart",
			"mantra.notebook.runAllClean",
			"mantra.notebook.interrupt",
			"mantra.notebook.showVariables",
			"mantra.notebook.showEvents",
			"mantra.ai.configureGenerateInstructions",
			"mantra.ai.removeGenerateInstructions",
		];

		for (const id of expected) {
			assert.ok(commands.includes(id), `Expected command to be registered: ${id}`);
		}
	});

	test("contributes Mantra generation instructions", () => {
		const extension = getMantraExtension();
		const instructions = extension.packageJSON?.contributes?.chatInstructions;
		assert.ok(Array.isArray(instructions));
		assert.deepStrictEqual(instructions, [
			{
				path: "./prompts/mantra.instructions.md",
				when:
					"editorLangId == mantra || notebookType == mantra-notebook || resourceExtname == .imnb",
			},
		]);
	});

	test("contributes the Vega-Lite notebook renderer", () => {
		const extension = getMantraExtension();
		const renderers = extension.packageJSON?.contributes?.notebookRenderer;
		assert.ok(Array.isArray(renderers));
		assert.ok(
			renderers.some(
				(renderer: { id?: string; mimeTypes?: string[] }) =>
					renderer.id === "mantra-vega-lite-renderer" &&
					renderer.mimeTypes?.includes(
						"application/vnd.vegalite.v6+json"
					)
			)
		);
	});
});

suite("Generate Instruction Compatibility", () => {
	test("merges guidance while preserving unrelated instructions", () => {
		const merged = mergeMantraGenerateInstruction([
			{ language: "typescript", text: "Use strict mode." },
			{
				language: "mantra",
				text: `${MANTRA_GENERATE_INSTRUCTION_MARKER}\nOld guidance`,
			},
		]);
		assert.strictEqual(merged.length, 2);
		assert.deepStrictEqual(merged[0], {
			language: "typescript",
			text: "Use strict mode.",
		});
		assert.strictEqual(merged[1].language, "mantra");
		assert.match(merged[1].text ?? "", /tree-first rewriting language/);
	});

	test("removes only extension-owned guidance", () => {
		assert.deepStrictEqual(
			removeMantraGenerateInstruction([
				{ language: "mantra", text: "User guidance." },
				{
					language: "mantra",
					text: `${MANTRA_GENERATE_INSTRUCTION_MARKER}\nExtension guidance`,
				},
			]),
			[{ language: "mantra", text: "User guidance." }]
		);
	});
});

suite("Debug Configuration Provider", () => {
	test("applies default fields when missing", () => {
		const provider = new MantraDebugConfigurationProvider();
		const folder = {
			uri: vscode.Uri.file("/tmp/mantra-workspace"),
			name: "mantra-workspace",
			index: 0,
		} as vscode.WorkspaceFolder;
		const resolved = provider.resolveDebugConfiguration(
			folder,
			{} as vscode.DebugConfiguration
		);

		assert.strictEqual(resolved.type, "mantra");
		assert.strictEqual(resolved.request, "launch");
		assert.strictEqual(resolved.name, "Mantra Debug");
		assert.strictEqual(resolved.program, "/tmp/mantra-workspace/bin/mantra");
		assert.strictEqual(resolved.file, "${file}");
		assert.strictEqual(resolved.cwd, "/tmp/mantra-workspace");
		assert.strictEqual(resolved.raw, false);
		assert.strictEqual(resolved.debugIR, false);
		assert.strictEqual(resolved.postmortem, false);
		assert.strictEqual(resolved.eventLog, "off");
		assert.strictEqual(resolved.headDispatch, true);
		assert.strictEqual(resolved.backtracking, false);
		assert.strictEqual(resolved.sourceLineFallback, false);
		assert.deepStrictEqual(resolved.args, []);
	});

	test("uses workspace token when folder is undefined", () => {
		const provider = new MantraDebugConfigurationProvider();
		const resolved = provider.resolveDebugConfiguration(
			undefined,
			{} as vscode.DebugConfiguration
		);
		assert.strictEqual(resolved.program, "${workspaceFolder}/bin/mantra");
	});

	test("does not override explicit debug configuration", () => {
		const provider = new MantraDebugConfigurationProvider();
		const resolved = provider.resolveDebugConfiguration(undefined, {
			type: "mantra",
			request: "launch",
			name: "Custom",
			program: "/opt/mantra/bin/mantra",
			file: "/tmp/example.m",
			cwd: "/tmp",
			raw: true,
			debugIR: true,
			postmortem: true,
			eventLog: "trace",
			headDispatch: false,
			backtracking: true,
			sourceLineFallback: false,
			args: ["--debug-ir"],
		} as vscode.DebugConfiguration);

		assert.strictEqual(resolved.type, "mantra");
		assert.strictEqual(resolved.request, "launch");
		assert.strictEqual(resolved.name, "Custom");
		assert.strictEqual(resolved.program, "/opt/mantra/bin/mantra");
		assert.strictEqual(resolved.file, "/tmp/example.m");
		assert.strictEqual(resolved.cwd, "/tmp");
		assert.strictEqual(resolved.raw, true);
		assert.strictEqual(resolved.debugIR, true);
		assert.strictEqual(resolved.postmortem, true);
		assert.strictEqual(resolved.eventLog, "trace");
		assert.strictEqual(resolved.headDispatch, false);
		assert.strictEqual(resolved.backtracking, true);
		assert.strictEqual(resolved.sourceLineFallback, false);
		assert.deepStrictEqual(resolved.args, ["--debug-ir"]);
	});
});

suite("Runner Command Builders", () => {
	test("shell-quote escapes single quotes", () => {
		assert.strictEqual(shellQuote("a'b"), "'a'\\''b'");
	});

	test("resolve command path handles relative and absolute runtime paths", () => {
		assert.strictEqual(
			resolveCommandPath("bin/mantra", "/tmp/workspace"),
			"/tmp/workspace/bin/mantra"
		);
		assert.strictEqual(
			resolveCommandPath("/opt/mantra/bin/mantra", "/tmp/workspace"),
			"/opt/mantra/bin/mantra"
		);
	});

	test("build runtime args preserves ordering", () => {
		assert.deepStrictEqual(
			buildRuntimeArgs(
				{
					workspaceRoot: "/tmp/workspace",
					runtimePath: "bin/mantra",
					defaultArgs: ["--trace", "1"],
				},
				["--raw", "/tmp/input.m"]
			),
			[
				"/tmp/workspace/bin/mantra",
				"--trace",
				"1",
				"--raw",
				"/tmp/input.m",
			]
		);
	});

	test("build file command adds workspace cd prefix", () => {
		const command = buildRunFileShellCommand(
			{
				workspaceRoot: "/tmp/workspace",
				runtimePath: "bin/mantra",
				defaultArgs: ["--trace"],
			},
			["example.m"]
		);
		assert.strictEqual(
			command,
			"cd '/tmp/workspace' && '/tmp/workspace/bin/mantra' '--trace' 'example.m'"
		);
	});

	test("build selection command pipes source text to runtime", () => {
		const command = buildRunSelectionShellCommand(
			{
				workspaceRoot: "/tmp/workspace",
				runtimePath: "bin/mantra",
				defaultArgs: [],
			},
			"{ a'b }"
		);
		assert.strictEqual(
			command,
			"cd '/tmp/workspace' && printf '%s\\n' '{ a'\\''b }' | '/tmp/workspace/bin/mantra'"
		);
	});
});

suite("Test Runner Command Builders", () => {
	test("build test command parts resolves path and applies options", () => {
		assert.deepStrictEqual(
			buildTestCommandParts(
				{
					workspaceRoot: "/tmp/workspace",
					testsCommand: "tests/run.sh",
					noBuild: true,
				},
				"  matcher_case  "
			),
			["/tmp/workspace/tests/run.sh", "--no-build", "--filter", "matcher_case"]
		);
	});

	test("build test command parts omits optional flags", () => {
		assert.deepStrictEqual(
			buildTestCommandParts(
				{
					workspaceRoot: "/tmp/workspace",
					testsCommand: "/opt/mantra/tests/run.sh",
					noBuild: false,
				},
				"   "
			),
			["/opt/mantra/tests/run.sh"]
		);
	});

	test("build run tests shell command includes workspace prefix", () => {
		assert.strictEqual(
			buildRunTestsShellCommand(
				{
					workspaceRoot: "/tmp/work space",
					testsCommand: "tests/run.sh",
					noBuild: true,
				},
				"matcher_case"
			),
			"cd '/tmp/work space' && '/tmp/work space/tests/run.sh' '--no-build' '--filter' 'matcher_case'"
		);
	});

	test("infer case name from fixture path", () => {
		assert.strictEqual(
			inferCaseNameFromPath("/tmp/workspace/tests/cases/demo_case.in"),
			"demo_case"
		);
		assert.strictEqual(
			inferCaseNameFromPath("/tmp/workspace/tests/cases/demo_case.out"),
			"demo_case"
		);
		assert.strictEqual(
			inferCaseNameFromPath("/tmp/workspace/tests/cases/demo_case.m"),
			undefined
		);
	});
});

import * as assert from "assert";
import {
	buildInspectChildrenCommand,
	buildInspectValueCommand,
	buildLazyInspectVariables,
	formatInspectValueResult,
	parseWatchExpression,
	RuntimeInspectChildrenSnapshot,
} from "../debug/inspectTree";

suite("Inspect Tree Helpers", () => {
	test("builds inspect-children commands for root and nested paths", () => {
		assert.strictEqual(buildInspectChildrenCommand("vars", ""), "inspect children vars");
		assert.strictEqual(
			buildInspectChildrenCommand("settings", "mantra.inference"),
			"inspect children settings mantra.inference"
		);
		assert.strictEqual(buildInspectValueCommand("vars", ""), "inspect value vars");
		assert.strictEqual(
			buildInspectValueCommand("settings", "mantra.inference.beam"),
			"inspect value settings mantra.inference.beam"
		);
	});

	test("builds lazy variables with expandable child descriptors", () => {
		const snapshot: RuntimeInspectChildrenSnapshot = {
			domain: "vars",
			query: "dict",
			children: [
				{
					segment: "obj1",
					path: "dict.obj1",
					hasChildren: true,
					preview: "",
				},
				{
					segment: "value",
					path: "dict.value",
					hasChildren: false,
					preview: "1",
				},
			],
		};

		const createdPaths: string[] = [];
		const variables = buildLazyInspectVariables(snapshot, (descriptor) => {
			createdPaths.push(descriptor.path);
			return 100 + createdPaths.length;
		});

		assert.deepStrictEqual(variables, [
			{
				name: "obj1",
				value: "",
				variablesReference: 101,
			},
			{
				name: "value",
				value: "1",
				variablesReference: 0,
			},
		]);
		assert.deepStrictEqual(createdPaths, ["dict.obj1"]);
	});

	test("uses full path as fallback label when segment is empty", () => {
		const snapshot: RuntimeInspectChildrenSnapshot = {
			domain: "settings",
			children: [
				{
					segment: "",
					path: "mantra",
					hasChildren: true,
					preview: "",
				},
			],
		};

		const variables = buildLazyInspectVariables(snapshot, () => 7);
		assert.deepStrictEqual(variables, [
			{
				name: "mantra",
				value: "",
				variablesReference: 7,
			},
		]);
	});

	test("parses bare and explicit watch expressions", () => {
		assert.deepStrictEqual(parseWatchExpression("foo.bar[1]"), {
			value: {
				domain: "vars",
				path: "foo.bar[1]",
			},
		});
		assert.deepStrictEqual(parseWatchExpression("vars: foo"), {
			value: {
				domain: "vars",
				path: "foo",
			},
		});
		assert.deepStrictEqual(parseWatchExpression("settings: mantra.inference.beam"), {
			value: {
				domain: "settings",
				path: "mantra.inference.beam",
			},
		});
	});

	test("rejects unsupported watch categories", () => {
		assert.deepStrictEqual(parseWatchExpression("other:foo"), {
			error: 'Unsupported watch category "other". Use vars:<path> or settings:<path>.',
		});
	});

	test("formats inspect value results for present, structural, and missing paths", () => {
		assert.strictEqual(
			formatInspectValueResult({
				present: true,
				preview: "5",
				hasChildren: false,
			}),
			"5"
		);
		assert.strictEqual(
			formatInspectValueResult({
				present: false,
				hasChildren: true,
			}),
			"<children>"
		);
		assert.strictEqual(
			formatInspectValueResult({
				present: false,
				hasChildren: false,
			}),
			"<not found>"
		);
	});
});

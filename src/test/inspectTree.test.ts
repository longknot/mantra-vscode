import * as assert from "assert";
import {
	buildInspectChildrenCommand,
	buildLazyInspectVariables,
	RuntimeInspectChildrenSnapshot,
} from "../debug/inspectTree";

suite("Inspect Tree Helpers", () => {
	test("builds inspect-children commands for root and nested paths", () => {
		assert.strictEqual(buildInspectChildrenCommand("vars", ""), "inspect children vars");
		assert.strictEqual(
			buildInspectChildrenCommand("settings", "mantra.inference"),
			"inspect children settings mantra.inference"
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
});

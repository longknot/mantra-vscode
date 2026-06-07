import * as assert from "assert";
import { validateVegaLiteSpec } from "../notebook/vegaLiteValidation";

suite("Vega-Lite Notebook Validation", () => {
	test("accepts inline chart specifications", () => {
		assert.strictEqual(
			validateVegaLiteSpec({
				data: { values: [{ x: 0, y: 1 }] },
				mark: "line",
				encoding: {
					x: { field: "x", type: "quantitative" },
					y: { field: "y", type: "quantitative" },
				},
			}),
			undefined
		);
	});

	test("rejects external data and links", () => {
		assert.match(
			validateVegaLiteSpec({ data: { url: "https://example.com/data.csv" } }) ??
				"",
			/External resources are disabled/
		);
		assert.match(
			validateVegaLiteSpec({ mark: { type: "text", href: "https://example.com" } }) ??
				"",
			/External resources are disabled/
		);
	});

	test("rejects non-object specifications", () => {
		assert.match(validateVegaLiteSpec([]) ?? "", /must be a JSON object/);
	});
});

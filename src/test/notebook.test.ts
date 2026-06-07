import * as assert from "assert";
import {
	MANTRA_NOTEBOOK_VERSION,
	parseMantraNotebook,
	stringifyMantraNotebook,
} from "../notebook/format";
import {
	MantraSessionProcess,
	parseMantraServerResponse,
} from "../notebook/sessionProcess";

const fakeServer = `
const readline = require("readline");
let value = "";
const input = readline.createInterface({ input: process.stdin });
function result(text, kind = "output", items = []) {
	return { text, kind, format: "text", items, events: [], outputs: [] };
}
input.on("line", (line) => {
	const request = JSON.parse(line);
	const reply = (response) => process.stdout.write(JSON.stringify(response) + "\\n");
	if (request.method === "exec") {
		const run = () => {
			value = request.params.code;
			reply({ id: request.id, ok: true, result: result(value) });
		};
		if (request.params.code === "wait") {
			setTimeout(run, 10000);
		} else {
			run();
		}
	} else if (request.method === "scan" || request.method === "query_children") {
		reply({
			id: request.id,
			ok: true,
			result: result(value, "list", value === "" ? [] : [value])
		});
	} else if (request.method === "events") {
		reply({ id: request.id, ok: true, result: result("", "events") });
	} else if (request.method === "session.reset") {
		value = "";
		reply({ id: request.id, ok: true, result: result("reset", "status") });
	} else {
		reply({
			id: request.id,
			ok: false,
			error: { code: "method_not_found", message: request.method }
		});
	}
});
`;

suite("Interactive Mantra Notebook Format", () => {
	test("parses an empty notebook as one Mantra code cell", () => {
		const notebook = parseMantraNotebook("");
		assert.strictEqual(notebook.version, MANTRA_NOTEBOOK_VERSION);
		assert.strictEqual(notebook.cells.length, 1);
		assert.strictEqual(notebook.cells[0].kind, "code");
		assert.strictEqual(notebook.cells[0].language, "mantra");
	});

	test("round-trips code, markdown, metadata, and stable ids", () => {
		const source = {
			version: MANTRA_NOTEBOOK_VERSION,
			metadata: { title: "Demo" },
			cells: [
				{
					id: "intro",
					kind: "markdown" as const,
					language: "markdown",
					value: "# Demo",
				},
				{
					id: "code-1",
					kind: "code" as const,
					language: "mantra",
					value: "x = 1;",
					metadata: { mantra: { mode: "exec" } },
				},
			],
		};
		assert.deepStrictEqual(
			parseMantraNotebook(stringifyMantraNotebook(source)),
			source
		);
	});

	test("rejects unsupported versions", () => {
		assert.throws(
			() => parseMantraNotebook('{"version":2,"cells":[]}'),
			/Unsupported Interactive Mantra notebook version/
		);
	});
});

suite("Mantra Notebook Session Protocol", () => {
	test("normalizes server responses", () => {
		assert.deepStrictEqual(
			parseMantraServerResponse(
				'{"id":7,"ok":true,"result":{"text":"42","kind":"integer","format":"tree","items":[],"events":[],"outputs":[{"mime":"application/vnd.vegalite.v6+json","data":{"mark":"line"}},{"mime":7,"data":"ignored"}]}}'
			),
			{
				id: 7,
				ok: true,
				result: {
					text: "42",
					kind: "integer",
					format: "tree",
					items: [],
					events: [],
					outputs: [
						{
							mime: "application/vnd.vegalite.v6+json",
							data: { mark: "line" },
							encoding: undefined,
							metadata: undefined,
						},
					],
				},
				error: undefined,
			}
		);
	});

	test("preserves state, serializes requests, and restarts cleanly", async () => {
		const session = new MantraSessionProcess({
			program: process.execPath,
			args: ["-e", fakeServer],
		});
		try {
			const first = session.exec("first");
			const second = session.exec("second");
			assert.strictEqual((await first).result?.text, "first");
			assert.strictEqual((await second).result?.text, "second");
			assert.deepStrictEqual((await session.scan("*")).result?.items, [
				"second",
			]);
			assert.deepStrictEqual(
				(await session.queryChildren("")).result?.items,
				["second"]
			);

			await session.restart();
			assert.deepStrictEqual((await session.scan("*")).result?.items, []);
		} finally {
			session.dispose();
		}
	});

	test("interrupt rejects execution and permits a clean next request", async () => {
		const session = new MantraSessionProcess({
			program: process.execPath,
			args: ["-e", fakeServer],
		});
		try {
			const pending = session.exec("wait");
			await new Promise((resolve) => setTimeout(resolve, 50));
			session.interrupt();
			await assert.rejects(pending, /interrupted/);
			assert.strictEqual((await session.exec("after")).result?.text, "after");
		} finally {
			session.dispose();
		}
	});
});

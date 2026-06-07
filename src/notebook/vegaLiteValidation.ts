const MAX_SPEC_BYTES = 5 * 1024 * 1024;
const EXTERNAL_RESOURCE_KEYS = new Set(["url", "href"]);

function isRecord(value: unknown): value is Record<string, unknown> {
	return value !== null && typeof value === "object" && !Array.isArray(value);
}

function findExternalResource(
	value: unknown,
	path = "$"
): string | undefined {
	if (Array.isArray(value)) {
		for (let index = 0; index < value.length; index++) {
			const found = findExternalResource(value[index], `${path}[${index}]`);
			if (found !== undefined) {
				return found;
			}
		}
		return undefined;
	}
	if (!isRecord(value)) {
		return undefined;
	}
	for (const [key, child] of Object.entries(value)) {
		if (EXTERNAL_RESOURCE_KEYS.has(key)) {
			return `${path}.${key}`;
		}
		const found = findExternalResource(child, `${path}.${key}`);
		if (found !== undefined) {
			return found;
		}
	}
	return undefined;
}

export function validateVegaLiteSpec(value: unknown): string | undefined {
	if (!isRecord(value)) {
		return "Vega-Lite output must be a JSON object.";
	}

	let serialized: string;
	try {
		serialized = JSON.stringify(value);
	} catch {
		return "Vega-Lite output must be JSON-serializable.";
	}
	if (new TextEncoder().encode(serialized).byteLength > MAX_SPEC_BYTES) {
		return "Vega-Lite output exceeds the 5 MiB notebook limit.";
	}

	const externalPath = findExternalResource(value);
	if (externalPath !== undefined) {
		return `External resources are disabled in Vega-Lite output (${externalPath}).`;
	}
	return undefined;
}

export interface MantraDebugAdapterOptions {
	readonly program: string;
}

export function createDebugAdapterOptions(
	program: string
): MantraDebugAdapterOptions {
	return { program };
}

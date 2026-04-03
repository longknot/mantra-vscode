export interface ScopeVariable {
	name: string;
	value: string;
	variablesReference?: number;
}

export type LazyInspectDomain = "vars" | "settings";

export interface LazyInspectScopeDescriptor {
	domain: LazyInspectDomain;
	path: string;
	resolvedPath?: string;
	preview?: string;
	hasChildren: boolean;
	fallbackVariables?: ScopeVariable[];
}

export interface RuntimeInspectChildrenChild {
	segment: string;
	path: string;
	resolvedPath?: string;
	ref?: number;
	hasChildren: boolean;
	preview: string;
}

export interface RuntimeInspectChildrenSnapshot {
	domain?: LazyInspectDomain;
	query?: string;
	resolvedPath?: string;
	present?: boolean;
	ref?: number;
	hasChildren?: boolean;
	preview?: string;
	count?: number;
	children: RuntimeInspectChildrenChild[];
}

export function buildInspectChildrenCommand(
	domain: LazyInspectDomain,
	path: string
): string {
	const trimmedPath = path.trim();
	if (trimmedPath === "") {
		return `inspect children ${domain}`;
	}
	return `inspect children ${domain} ${trimmedPath}`;
}

export function buildLazyInspectVariables(
	snapshot: RuntimeInspectChildrenSnapshot,
	createChildReference: (descriptor: LazyInspectScopeDescriptor) => number
): ScopeVariable[] {
	return snapshot.children.map((child) => ({
		name: child.segment.trim() === "" ? child.path : child.segment,
		value: child.preview,
		variablesReference: child.hasChildren
			? createChildReference({
					domain: snapshot.domain ?? "vars",
					path: child.path,
					resolvedPath: child.resolvedPath,
					preview: child.preview,
					hasChildren: child.hasChildren,
			  })
			: 0,
	}));
}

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

export interface RuntimeInspectValueSnapshot {
	domain?: LazyInspectDomain;
	query?: string;
	resolvedPath?: string;
	present?: boolean;
	ref?: number;
	hasChildren?: boolean;
	preview?: string;
}

export interface ParsedWatchExpression {
	domain: LazyInspectDomain;
	path: string;
}

export interface WatchExpressionParseResult {
	error?: string;
	value?: ParsedWatchExpression;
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

export function buildInspectValueCommand(
	domain: LazyInspectDomain,
	path: string
): string {
	const trimmedPath = path.trim();
	if (trimmedPath === "") {
		return `inspect value ${domain}`;
	}
	return `inspect value ${domain} ${trimmedPath}`;
}

export function parseWatchExpression(
	expression: string
): WatchExpressionParseResult {
	const trimmedExpression = expression.trim();
	if (trimmedExpression === "") {
		return {
			error:
				"Watch expressions must be a trie path or use vars:<path> / settings:<path>.",
		};
	}

	const separatorIndex = trimmedExpression.indexOf(":");
	if (separatorIndex <= 0) {
		return {
			value: {
				domain: "vars",
				path: trimmedExpression,
			},
		};
	}

	const category = trimmedExpression.slice(0, separatorIndex).trim();
	const path = trimmedExpression.slice(separatorIndex + 1).trim();
	if (category === "vars" || category === "settings") {
		return {
			value: {
				domain: category,
				path,
			},
		};
	}

	return {
		error: `Unsupported watch category "${category}". Use vars:<path> or settings:<path>.`,
	};
}

export function formatInspectValueResult(
	snapshot: RuntimeInspectValueSnapshot
): string {
	if (snapshot.present === true) {
		if (snapshot.preview !== undefined && snapshot.preview !== "") {
			return snapshot.preview;
		}
		if (snapshot.hasChildren === true) {
			return "<children>";
		}
		return "";
	}

	if (snapshot.hasChildren === true) {
		return "<children>";
	}

	return "<not found>";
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

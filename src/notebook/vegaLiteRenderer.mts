import type { ActivationFunction } from "vscode-notebook-renderer";
import embed, { Result, VisualizationSpec } from "vega-embed";
import { validateVegaLiteSpec } from "./vegaLiteValidation.js";

const views = new Map<string, Result["view"]>();

function disposeView(id: string): void {
	const view = views.get(id);
	if (view !== undefined) {
		view.finalize();
		views.delete(id);
	}
}

export const activate: ActivationFunction = () => ({
	async renderOutputItem(outputItem, element, signal) {
		disposeView(outputItem.id);
		element.replaceChildren();

		const spec: unknown = outputItem.json();
		const validationError = validateVegaLiteSpec(spec);
		if (validationError !== undefined) {
			element.textContent = validationError;
			return;
		}

		const host = document.createElement("div");
		host.style.maxWidth = "100%";
		host.style.overflow = "auto";
		element.appendChild(host);

		try {
			const result = await embed(host, spec as VisualizationSpec, {
				actions: true,
				mode: "vega-lite",
				renderer: "svg",
			});
			if (signal.aborted) {
				result.view.finalize();
				return;
			}
			views.set(outputItem.id, result.view);
			signal.addEventListener(
				"abort",
				() => disposeView(outputItem.id),
				{ once: true }
			);
		} catch (error) {
			host.remove();
			element.textContent =
				error instanceof Error
					? `Vega-Lite rendering failed: ${error.message}`
					: "Vega-Lite rendering failed.";
		}
	},
	disposeOutputItem(id) {
		if (id !== undefined) {
			disposeView(id);
			return;
		}
		for (const view of views.values()) {
			view.finalize();
		}
		views.clear();
	},
});

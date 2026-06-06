import * as vscode from "vscode";
import {
	registerRunCurrentFileCommand,
	registerRunCurrentFileDebugIRCommand,
	registerRunCurrentFileRawCommand,
	registerRunCurrentSelectionCommand,
} from "./runner";
import {
	registerRunTestsAllCommand,
	registerRunTestsFilterCurrentCaseCommand,
} from "./testRunner";
import { registerDiagnostics } from "./diagnostics";
import { MantraDebugAdapterDescriptorFactory } from "./debug/adapter";
import { MantraDebugConfigurationProvider } from "./debug/configurationProvider";
import { MantraNotebookController } from "./notebook/controller";
import {
	registerConfigureGenerateInstructionsCommand,
	registerRemoveGenerateInstructionsCommand,
	registerShowGenerateInstructionsDiagnosticsCommand,
} from "./ai/generateInstructions";

export function activate(context: vscode.ExtensionContext): void {
	context.subscriptions.push(registerRunCurrentFileCommand());
	context.subscriptions.push(registerRunCurrentSelectionCommand());
	context.subscriptions.push(registerRunCurrentFileRawCommand());
	context.subscriptions.push(registerRunCurrentFileDebugIRCommand());
	context.subscriptions.push(registerRunTestsAllCommand());
	context.subscriptions.push(registerRunTestsFilterCurrentCaseCommand());
	context.subscriptions.push(registerDiagnostics());
	context.subscriptions.push(registerConfigureGenerateInstructionsCommand());
	context.subscriptions.push(registerRemoveGenerateInstructionsCommand());
	context.subscriptions.push(
		registerShowGenerateInstructionsDiagnosticsCommand()
	);
	context.subscriptions.push(new MantraNotebookController());
	const debugAdapterFactory = new MantraDebugAdapterDescriptorFactory();
	context.subscriptions.push(debugAdapterFactory);
	context.subscriptions.push(
		vscode.debug.registerDebugConfigurationProvider(
			"mantra",
			new MantraDebugConfigurationProvider()
		)
	);
	context.subscriptions.push(
		vscode.debug.registerDebugAdapterDescriptorFactory(
			"mantra",
			debugAdapterFactory
		)
	);
}

export function deactivate(): void {}

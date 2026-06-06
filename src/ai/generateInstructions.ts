import * as vscode from "vscode";

export interface CopilotCodeGenerationInstruction {
	file?: string;
	language?: string;
	text?: string;
}

export const MANTRA_GENERATE_INSTRUCTION_MARKER =
	"[Mantra extension notebook guidance]";

export const MANTRA_GENERATE_INSTRUCTION_TEXT =
	`${MANTRA_GENERATE_INSTRUCTION_MARKER}\n` +
	"Mantra is a tree-first rewriting language, not Python, JavaScript, or conventional Lisp. " +
	"Generate only Mantra code. Reuse prior notebook imports, variables, rules, packages, and helpers because cells share a persistent session. " +
	"Use prefix/tree operator order. Scopes: (...) expression, [...] array, {...} evaluation, and backticks compute. " +
	"Separate multiple statements with semicolons. Print requested results with print unless surrounding code uses another convention. " +
	"Use ~ inside evaluation for arithmetic folding, for example: print { ~ + 1 2 };. " +
	"Rules use: rule name [ pattern => replacement ];. Selection uses: subject ? [ pattern => replacement ]. " +
	"Repeat uses: lhs : count. Ranges use: start .. end. " +
	"Do not invent def, function, let, return, lambda, packages, APIs, or filesystem/system effects. " +
	"Prefer minimal code supported by surrounding examples.";

const COPILOT_SECTION = "github.copilot.chat.codeGeneration";
const COPILOT_INSTRUCTIONS_KEY = "instructions";
const COPILOT_FULL_KEY = `${COPILOT_SECTION}.${COPILOT_INSTRUCTIONS_KEY}`;

function isMantraExtensionInstruction(
	instruction: CopilotCodeGenerationInstruction
): boolean {
	return (
		instruction.language === "mantra" &&
		instruction.text?.startsWith(MANTRA_GENERATE_INSTRUCTION_MARKER) === true
	);
}

export function mergeMantraGenerateInstruction(
	instructions: readonly CopilotCodeGenerationInstruction[]
): CopilotCodeGenerationInstruction[] {
	return [
		...instructions.filter(
			(instruction) => !isMantraExtensionInstruction(instruction)
		),
		{
			language: "mantra",
			text: MANTRA_GENERATE_INSTRUCTION_TEXT,
		},
	];
}

export function removeMantraGenerateInstruction(
	instructions: readonly CopilotCodeGenerationInstruction[]
): CopilotCodeGenerationInstruction[] {
	return instructions.filter(
		(instruction) => !isMantraExtensionInstruction(instruction)
	);
}

interface ConfigurationScope {
	label: string;
	description: string;
	target: vscode.ConfigurationTarget;
	value:
		| readonly CopilotCodeGenerationInstruction[]
		| undefined;
}

function getConfigurationResource(): vscode.Uri | undefined {
	return (
		vscode.window.activeTextEditor?.document.uri ??
		vscode.window.activeNotebookEditor?.notebook.uri
	);
}

function getConfiguration(): vscode.WorkspaceConfiguration {
	return vscode.workspace.getConfiguration(
		COPILOT_SECTION,
		getConfigurationResource()
	);
}

function hasMantraInstruction(
	instructions: readonly CopilotCodeGenerationInstruction[] | undefined
): boolean {
	return instructions?.some(isMantraExtensionInstruction) === true;
}

function formatInstructions(
	instructions: readonly CopilotCodeGenerationInstruction[] | undefined
): string {
	return instructions === undefined
		? "<undefined>"
		: JSON.stringify(instructions, undefined, 2);
}

export function registerConfigureGenerateInstructionsCommand(): vscode.Disposable {
	return vscode.commands.registerCommand(
		"mantra.ai.configureGenerateInstructions",
		async () => {
			const configuration = getConfiguration();
			const inspected =
				configuration.inspect<CopilotCodeGenerationInstruction[]>(
					COPILOT_INSTRUCTIONS_KEY
				);
			const scopes: ConfigurationScope[] = [];
			if ((vscode.workspace.workspaceFolders?.length ?? 0) > 0) {
				scopes.push({
					label: "Workspace",
					description: "Apply Mantra generation guidance in this workspace",
					target: vscode.ConfigurationTarget.Workspace,
					value: inspected?.workspaceValue,
				});
			}
			scopes.push({
				label: "User",
				description: "Apply Mantra generation guidance in all workspaces",
				target: vscode.ConfigurationTarget.Global,
				value: inspected?.globalValue,
			});

			const selected = await vscode.window.showQuickPick(scopes, {
				placeHolder: "Choose where to configure notebook Generate",
				ignoreFocusOut: true,
			});
			if (selected === undefined) {
				return;
			}

			const inherited =
				configuration.get<CopilotCodeGenerationInstruction[]>(
					COPILOT_INSTRUCTIONS_KEY,
					[]
				);
			try {
				await configuration.update(
					COPILOT_INSTRUCTIONS_KEY,
					mergeMantraGenerateInstruction(selected.value ?? inherited),
					selected.target
				);
				const effective = getConfiguration().get<
					CopilotCodeGenerationInstruction[]
				>(COPILOT_INSTRUCTIONS_KEY, []);
				if (!hasMantraInstruction(effective)) {
					throw new Error(
						`${COPILOT_FULL_KEY} was updated, but the Mantra instruction is not effective for the active resource.`
					);
				}
				void vscode.window.showInformationMessage(
					`Mantra notebook Generate instructions configured and verified for ${selected.label.toLowerCase()} settings.`
				);
			} catch (error) {
				const message = error instanceof Error ? error.message : String(error);
				void vscode.window.showErrorMessage(
					`Unable to configure notebook Generate instructions: ${message}`
				);
			}
		}
	);
}

export function registerRemoveGenerateInstructionsCommand(): vscode.Disposable {
	return vscode.commands.registerCommand(
		"mantra.ai.removeGenerateInstructions",
		async () => {
			const configuration = getConfiguration();
			const inspected =
				configuration.inspect<CopilotCodeGenerationInstruction[]>(
					COPILOT_INSTRUCTIONS_KEY
				);
			const updates: Thenable<void>[] = [];

			if (inspected?.globalValue?.some(isMantraExtensionInstruction)) {
				updates.push(
					configuration.update(
						COPILOT_INSTRUCTIONS_KEY,
						removeMantraGenerateInstruction(inspected.globalValue),
						vscode.ConfigurationTarget.Global
					)
				);
			}
			if (inspected?.workspaceValue?.some(isMantraExtensionInstruction)) {
				updates.push(
					configuration.update(
						COPILOT_INSTRUCTIONS_KEY,
						removeMantraGenerateInstruction(inspected.workspaceValue),
						vscode.ConfigurationTarget.Workspace
					)
				);
			}

			await Promise.all(updates);
			void vscode.window.showInformationMessage(
				updates.length === 0
					? "No Mantra notebook Generate compatibility instruction was configured."
					: "Mantra notebook Generate compatibility instructions removed."
			);
		}
	);
}

export function registerShowGenerateInstructionsDiagnosticsCommand(): vscode.Disposable {
	const output = vscode.window.createOutputChannel("Mantra AI Diagnostics");
	const command = vscode.commands.registerCommand(
		"mantra.ai.showGenerateInstructionsDiagnostics",
		() => {
			const resource = getConfigurationResource();
			const configuration = getConfiguration();
			const inspected =
				configuration.inspect<CopilotCodeGenerationInstruction[]>(
					COPILOT_INSTRUCTIONS_KEY
				);
			const effective = configuration.get<
				CopilotCodeGenerationInstruction[]
			>(COPILOT_INSTRUCTIONS_KEY);
			const activeNotebook = vscode.window.activeNotebookEditor?.notebook;
			const extension = vscode.extensions.all.find(
				(candidate) => candidate.packageJSON?.name === "mantra-vscode"
			);

			output.clear();
			output.appendLine("Mantra Notebook Generate Diagnostics");
			output.appendLine("====================================");
			output.appendLine(`VS Code: ${vscode.version}`);
			output.appendLine(`Remote: ${vscode.env.remoteName ?? "<local>"}`);
			output.appendLine(
				`Extension: ${extension?.id ?? "<not found>"} ${extension?.packageJSON?.version ?? ""}`
			);
			output.appendLine(`Resource: ${resource?.toString() ?? "<none>"}`);
			output.appendLine(
				`Notebook type: ${activeNotebook?.notebookType ?? "<none>"}`
			);
			output.appendLine(`Setting: ${COPILOT_FULL_KEY}`);
			output.appendLine(`Setting registered: ${inspected !== undefined}`);
			output.appendLine(
				`Effective Mantra instruction: ${hasMantraInstruction(effective)}`
			);
			output.appendLine("");
			output.appendLine(
				`Effective value:\n${formatInstructions(effective)}`
			);
			output.appendLine("");
			output.appendLine(
				`Global value:\n${formatInstructions(inspected?.globalValue)}`
			);
			output.appendLine("");
			output.appendLine(
				`Workspace value:\n${formatInstructions(inspected?.workspaceValue)}`
			);
			output.appendLine("");
			output.appendLine(
				`Workspace-folder value:\n${formatInstructions(inspected?.workspaceFolderValue)}`
			);
			output.show(true);
		}
	);
	return vscode.Disposable.from(command, output);
}

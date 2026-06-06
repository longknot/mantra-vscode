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

export function registerConfigureGenerateInstructionsCommand(): vscode.Disposable {
	return vscode.commands.registerCommand(
		"mantra.ai.configureGenerateInstructions",
		async () => {
			const configuration = vscode.workspace.getConfiguration(COPILOT_SECTION);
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
			await configuration.update(
				COPILOT_INSTRUCTIONS_KEY,
				mergeMantraGenerateInstruction(selected.value ?? inherited),
				selected.target
			);
			void vscode.window.showInformationMessage(
				`Mantra notebook Generate instructions configured for ${selected.label.toLowerCase()} settings.`
			);
		}
	);
}

export function registerRemoveGenerateInstructionsCommand(): vscode.Disposable {
	return vscode.commands.registerCommand(
		"mantra.ai.removeGenerateInstructions",
		async () => {
			const configuration = vscode.workspace.getConfiguration(COPILOT_SECTION);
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

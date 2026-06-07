# Mantra VSCode Extension

This folder contains the initial scaffold for the Mantra VSCode extension.

## Current Scope

Implemented in this scaffold:

- Mantra language registration (`.m` files)
- Interactive Mantra Notebooks (`.imnb`) with persistent per-notebook sessions
- bundled Vega-Lite rendering for Mantra visualization MIME outputs
- Mantra-specific AI generation instructions for editors and notebooks
- TextMate grammar and language configuration
- Snippets for common Mantra forms
- Command palette + editor-context commands:
  - `Mantra: Run Current File`
  - `Mantra: Run Current Selection`
  - `Mantra: Run Current File (Raw)`
  - `Mantra: Run Current File (Debug IR)`
  - `Mantra: Run Tests (All)`
  - `Mantra: Run Tests (Filter By Current Case)`
  - `Mantra: New Interactive Notebook`
  - `Mantra: Restart Notebook Session`
  - `Mantra: Run All From Clean Session`
  - `Mantra: Interrupt Notebook Session`
  - `Mantra: Show Notebook Variables`
  - `Mantra: Show Notebook Events`
- Configuration settings:
  - `mantra.runtime.path`
  - `mantra.runtime.defaultArgs`
  - `mantra.notebook.serverPath`
  - `mantra.notebook.serverArgs`
  - `mantra.diagnostics.enableOnSave`
  - `mantra.diagnostics.debounceMs`
  - `mantra.tests.command`
  - `mantra.tests.noBuild`
- Diagnostics MVP:
  - optional on-save runtime execution and parsed diagnostics in Problems view
- Debugger MVP:
  - `mantra` debug type with launch configuration defaults
  - runtime launch via inline adapter (`--debugger-cli` plus mapped flags)
  - source + semantic breakpoint flags passed through (`--break-*`)
  - output forwarding and paused/terminated event mapping
  - `next`, `step in`, and `step out` mapped to runtime `next` / `step` / `finish`
  - Watch expressions for read-only trie inspection:
    - bare `<path>` defaults to `vars:<path>`
    - explicit `vars:<path>` and `settings:<path>`
  - Variables view scopes from runtime inspect snapshot and lazy trie inspection:
    - `Runtime`
    - `Frame`
    - `Context`
    - `Variables` (click-expandable trie paths)
    - `Settings` (`mantra.*` click-expandable trie paths)
    - `Events` (recent debugger events)

Not implemented yet:

- test explorer integration
- asynchronous pause
- direct value editing
- cooperative notebook cancellation (interrupt currently restarts the session)

## Interactive Notebooks

Build `bin/mantra_server`, then create an Interactive Mantra Notebook with the
command palette or open a `.imnb` file. Code cells execute sequentially in one
persistent session owned by that notebook. Separate notebooks use separate
server processes.

`Run All From Clean Session` restarts the session before executing all code
cells from top to bottom. Interrupting execution terminates the current server
process, so all session state is cleared.

Notebook cells can emit `application/vnd.vegalite.v6+json` through Mantra's
`display` operation. The bundled renderer uses inline data only and does not
load chart scripts or datasets from remote URLs.

The extension contributes concise Mantra language instructions to VS Code chat.
When notebook Generate or editor inline chat is used in Mantra content, these
instructions supply core syntax, executable examples, and warnings against
inventing foreign-language constructs. The selected AI model still generates
the source, so review generated cells before running them.

VS Code's notebook Generate prompt currently bypasses contextual
`.instructions.md` contributions. For compatibility, the extension also
provides `Mantra: Configure Notebook Generate Instructions`. This explicit
command merges a language-scoped entry into the deprecated-but-still-consumed
`github.copilot.chat.codeGeneration.instructions` setting at user or workspace
scope. Existing instructions are preserved. Use
`Mantra: Remove Notebook Generate Instructions` to remove only the entry owned
by this extension.

## Install Dependencies

From this folder:

```bash
npm install
```

For Linux-based extension test runs (`npm test`), VS Code/Electron also needs system libraries. On Ubuntu 24.04, install:

```bash
sudo apt-get update
sudo apt-get install -y libnspr4 libnss3 libasound2t64 libxkbfile1
```

## Development

Build:

```bash
npm run compile
```

Watch:

```bash
npm run watch
```

## Diagnostics (On Save)

Diagnostics are opt-in. Enable them in workspace/user settings:

```json
{
  "mantra.diagnostics.enableOnSave": true,
  "mantra.diagnostics.debounceMs": 250
}
```

Run extension host:

1. Open `mantra-vscode` in VSCode.
2. Press `F5`.

## Notes

The concrete feature roadmap and architecture are documented in:

- `EXTENSION_SPEC.md`

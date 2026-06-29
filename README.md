# Mantra for Visual Studio Code

VS Code tooling for the [Mantra](https://github.com/longknot/mantra)
experimental programming language.

The extension provides language support, editor commands, debugging, diagnostics,
and interactive notebooks for Mantra programs.

## Features

- Mantra language registration for `.m` files.
- TextMate syntax highlighting and basic language configuration.
- Snippets for common Mantra forms.
- Command palette actions for running files, selections, raw output, debug IR,
  and fixture tests.
- Optional on-save diagnostics by running the Mantra runtime and parsing output.
- `mantra` debug adapter integration for launching the runtime through
  `--debugger-cli`.
- Source and semantic breakpoint pass-through for Mantra debugger flags.
- Watch expressions and Variables view support for runtime inspection snapshots.
- Interactive Mantra Notebooks (`.imnb`) backed by persistent per-notebook
  `mantra_server` sessions.
- Bundled Vega-Lite renderer for
  `application/vnd.vegalite.v6+json` notebook outputs.
- Mantra-specific AI generation instructions for editor and notebook contexts.

## Requirements

Install or build the Mantra runtime separately.

The default runtime paths assume a workspace layout with Mantra binaries under
`bin/`:

- `bin/mantra`
- `bin/mantra_server`

You can override these paths in VS Code settings:

```json
{
  "mantra.runtime.path": "bin/mantra",
  "mantra.notebook.serverPath": "bin/mantra_server"
}
```

Relative paths are resolved from the active workspace.

## Commands

The extension contributes these commands:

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
- `Mantra: Configure Notebook Generate Instructions`
- `Mantra: Remove Notebook Generate Instructions`

## Interactive Notebooks

Create an Interactive Mantra Notebook from the command palette or open a
`.imnb` file. Code cells execute sequentially in a persistent session owned by
that notebook. Separate notebooks use separate server processes.

`Mantra: Run All From Clean Session` restarts the session before executing all
cells from top to bottom. Interrupting execution terminates the current server
process, so session state is cleared.

Notebook cells can emit `application/vnd.vegalite.v6+json` through Mantra's
`display` operation. The bundled renderer uses inline data only and does not
load chart scripts or datasets from remote URLs.

## Diagnostics

Diagnostics are opt-in. Enable them in workspace or user settings:

```json
{
  "mantra.diagnostics.enableOnSave": true,
  "mantra.diagnostics.debounceMs": 250
}
```

## Debugging

Use the `Mantra: Debug Current File` launch configuration or define a launch
configuration manually:

```json
{
  "type": "mantra",
  "request": "launch",
  "name": "Mantra: Debug Current File",
  "program": "${workspaceFolder}/bin/mantra",
  "file": "${file}",
  "cwd": "${workspaceFolder}",
  "eventLog": "off"
}
```

## Development

Install dependencies:

```bash
npm install
```

Build:

```bash
npm run compile
```

Package for VS Code:

```bash
npm run package
```

Run tests:

```bash
npm test
```

For Linux-based extension test runs, VS Code/Electron may need system
libraries. On Ubuntu 24.04:

```bash
sudo apt-get update
sudo apt-get install -y libnspr4 libnss3 libasound2t64 libxkbfile1
```

## Status

This extension is experimental and tracks the Mantra alpha runtime. Extension
behavior may change as Mantra's language semantics, debugger protocol, and
notebook server evolve.

Known gaps:

- No test explorer integration yet.
- No asynchronous pause support yet.
- No direct value editing in debugger views.
- Notebook interrupt currently restarts the backing session.

## License

This extension is available under the Mozilla Public License 2.0. See
[LICENSE](LICENSE).

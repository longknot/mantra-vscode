# Mantra VSCode Extension

This folder contains the initial scaffold for the Mantra VSCode extension.

## Current Scope

Implemented in this scaffold:

- Mantra language registration (`.m` files)
- TextMate grammar and language configuration
- Snippets for common Mantra forms
- Command palette + editor-context commands:
  - `Mantra: Run Current File`
  - `Mantra: Run Current Selection`
  - `Mantra: Run Current File (Raw)`
  - `Mantra: Run Current File (Debug IR)`
  - `Mantra: Run Tests (All)`
  - `Mantra: Run Tests (Filter By Current Case)`
- Configuration settings:
  - `mantra.runtime.path`
  - `mantra.runtime.defaultArgs`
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

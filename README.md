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
  - `mantra.tests.command`
  - `mantra.tests.noBuild`

Not implemented yet:

- diagnostics pipeline
- debug adapter
- test explorer integration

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

Run extension host:

1. Open `mantra-vscode` in VSCode.
2. Press `F5`.

## Notes

The concrete feature roadmap and architecture are documented in:

- `EXTENSION_SPEC.md`

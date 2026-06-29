# Contributing

Mantra for VS Code is experimental and currently tracks the Mantra alpha
runtime.

## Development Setup

```bash
npm install
npm run compile
```

Run tests:

```bash
npm test
```

For Linux-based extension tests, VS Code/Electron may require additional system
libraries. On Ubuntu 24.04:

```bash
sudo apt-get update
sudo apt-get install -y libnspr4 libnss3 libasound2t64 libxkbfile1
```

## Pull Requests

Before opening a pull request:

- Run `npm run compile`.
- Run `npm test` when the change touches runtime commands, notebooks, debugging,
  diagnostics, or extension activation.
- Update README or CHANGELOG entries for user-visible behavior changes.
- Keep generated folders out of git: `node_modules/`, `.vscode-test/`, `out/`,
  `dist/`, and `*.vsix`.

## Runtime Compatibility

Changes that depend on a specific Mantra runtime behavior should mention the
expected Mantra version, tag, or commit in the pull request.

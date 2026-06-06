# Change Log

All notable changes to the "mantra-vscode" extension will be documented in this file.

Check [Keep a Changelog](http://keepachangelog.com/) for recommendations on how to structure this file.

## [Unreleased]

- Add Mantra-specific AI generation instructions for `.m` files and `.imnb`
  notebooks.
- Add a language-scoped Copilot code-generation compatibility instruction for
  notebook Generate, which currently bypasses contextual instruction files,
  through explicit configure/remove commands.
- Add notebook Generate configuration diagnostics and verify that compatibility
  instructions are effective after writing them.
- Add Interactive Mantra Notebooks (`.imnb`) with persistent per-notebook
  sessions, clean run-all, restart, interrupt, variable inspection, and event
  inspection.
- Initial release.

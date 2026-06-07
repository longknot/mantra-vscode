# Mantra VSCode Extension: Concrete Specification

## 1. Scope

This spec defines the first production-ready VSCode extension for Mantra.

Primary goals:

- strong editing ergonomics for `.m` Mantra files,
- practical run/test workflows,
- debugger integration aligned with current Mantra runtime behavior,
- incremental delivery with low-risk milestones.

Out of scope for initial releases:

- full semantic language server (type system / deep static analysis),
- step/next/finish debugger controls (not fully supported in runtime yet),
- UI-first theorem/witness visualizers.

## 2. Product Name And IDs

- Extension display name: `Mantra`
- Extension id (publisher placeholder): `longknot.mantra-vscode`
- Language id: `mantra`
- Debugger type id: `mantra`

## 3. User-Facing Feature Set

## 3.1 Language Editing (MVP)

- TextMate syntax highlighting for Mantra constructs:
  - scopes: `()`, `[]`, `{}`, `` `...` ``,
  - operators: `:`, `?`, `=>`, `<=>`, `|=`, `?|=`, `->`, `==>`, `==>>`,
  - directives/keywords: `rule`, `import`, `include`, `package`, `global`, `alias`, `print`, `display`, `render`, `json_load`, `json_encode`, `yaml_load`.
- Comment support:
  - line comments `//`,
  - block comments `/* ... */`.
- Language configuration:
  - bracket matching,
  - auto-close pairs,
  - surrounding pairs,
  - comment toggling.
- Snippets for common forms:
  - rule declaration,
  - inference (`?|=`),
  - render commands,
  - import/include/package.

## 3.2 Commands (MVP)

- `Mantra: Run Current File`
- `Mantra: Run Current Selection`
- `Mantra: Run Current File (Raw)`
- `Mantra: Run Current File (Debug IR)`
- `Mantra: Run Tests (All)`
- `Mantra: Run Tests (Filter By Current Case)`

Commands execute in an integrated terminal by default.

## 3.3 Diagnostics (MVP)

- Optional on-save diagnostics by running `mantra <file>`.
- Parse runtime stderr/stdout for:
  - `Error: ...`,
  - file/line/col patterns when present.
- Publish VSCode diagnostics to the current document.

## 3.4 Debugger Integration (MVP)

- Contribute `mantra` debug type with launch configurations.
- Launch using Mantra runtime flags:
  - `--debugger-cli`,
  - optional `--debugger-postmortem`,
  - `--break-*` derived from configured breakpoints.
- Supported breakpoint kinds in launch config:
  - source (`line`, `file:line`, `file:line:col`),
  - callable,
  - statement,
  - rule,
  - inference.
- Show debugger output in VSCode Debug Console / terminal.
- Provide stack/event/context extraction in adapter-backed custom events (phase 1.5).

Note:

- Current runtime supports pause and inspection commands, but not true step control.
- The VSCode debug adapter should expose continue/pause basics first, and mark step controls as unsupported until runtime adds them.

## 3.5 Test Experience (Phase 2)

- Integrate `tests/run.sh` through either:
  - command palette actions first,
  - Test Explorer API later.
- Parse `[pass]/[fail]` output and link failing case files in `tests/cases`.

## 4. Extension Architecture

## 4.1 Modules

- `extension.ts`: activation + command registration.
- `runner.ts`: run/mantra command assembly and terminal execution.
- `diagnostics.ts`: on-save lint/diagnostic pipeline.
- `debug/adapter.ts`: debug adapter bootstrap.
- `debug/configurationProvider.ts`: resolve launch configs.
- `debug/breakpoints.ts`: transform VSCode breakpoints -> Mantra CLI flags.
- `testRunner.ts`: test command wrappers and output parsing.

## 4.2 Debug Adapter Strategy

Phase 1:

- implement a lightweight debug adapter (DAP) that launches `mantra` process,
- pass runtime flags and forward IO,
- maintain minimal state for initialized/stopped/terminated events,
- treat runtime pauses as `stopped` events using parsed output lines:
  - `Debugger paused: ...`,
  - `Breakpoint hit: ...`.

Phase 2:

- add machine-readable debugger channel in Mantra runtime (recommended):
  - `--debugger-protocol=json` with structured pause/frame/event packets,
- switch adapter parsing from text scraping to structured messages.

## 4.3 Why This Strategy

- Works immediately with current runtime.
- Avoids blocking on runtime protocol changes.
- Keeps upgrade path clean once JSON debugger protocol exists.

## 5. VSCode Contribution Contract

## 5.1 `package.json` Contributions

- `languages`:
  - id `mantra`,
  - extensions `[".m"]`,
  - aliases `["Mantra", "mantra"]`.
- `grammars`:
  - `syntaxes/mantra.tmLanguage.json`.
- `configuration`:
  - `language-configuration.json`.
- `snippets`:
  - `snippets/mantra.code-snippets`.
- `commands`:
  - run/debug/test commands listed above.
- `menus`:
  - editor/context command placements.
- `debuggers`:
  - type `mantra`,
  - adapter executable entry,
  - initial/default launch config snippets.
- `configuration` (settings):
  - runtime and behavior toggles (section 6).

## 5.2 Launch Config Schema (`launch.json`)

`type: "mantra"`, `request: "launch"` fields:

- `program` (default: `${workspaceFolder}/bin/mantra`)
- `file` (default: `${file}`)
- `cwd` (default: `${workspaceFolder}`)
- `raw` (boolean)
- `debugIR` (boolean)
- `postmortem` (boolean)
- `eventLog` (enum: `off|diag|trace|json|diag,json|trace,json`)
- `beamWidth` (integer >= 1)
- `congruenceBudget` (integer, `-1` unlimited)
- `headDispatch` (boolean)
- `backtracking` (boolean)
- `args` (string[])
- `env` (map)
- `semanticBreakpoints`:
  - `callable` (string[])
  - `statement` (string[])
  - `rule` (string[])
  - `inference` (string[])

Source breakpoints come from editor line breakpoints and map to `--break-source=<file>:<line>`.

## 6. Extension Settings

Recommended settings namespace: `mantra.*`

- `mantra.runtime.path` (string, default `bin/mantra`)
- `mantra.runtime.defaultArgs` (string[])
- `mantra.run.useRawByDefault` (boolean)
- `mantra.run.showDebugIRByDefault` (boolean)
- `mantra.diagnostics.enableOnSave` (boolean)
- `mantra.diagnostics.debounceMs` (number)
- `mantra.tests.command` (string, default `tests/run.sh`)
- `mantra.tests.noBuild` (boolean, default true)
- `mantra.debug.postmortemDefault` (boolean)
- `mantra.debug.eventLogDefault` (string enum)

## 7. File Layout (Initial)

Suggested scaffold:

- `mantra-vscode/package.json`
- `mantra-vscode/tsconfig.json`
- `mantra-vscode/src/extension.ts`
- `mantra-vscode/src/runner.ts`
- `mantra-vscode/src/diagnostics.ts`
- `mantra-vscode/src/debug/adapter.ts`
- `mantra-vscode/src/debug/configurationProvider.ts`
- `mantra-vscode/src/debug/breakpoints.ts`
- `mantra-vscode/src/testRunner.ts`
- `mantra-vscode/syntaxes/mantra.tmLanguage.json`
- `mantra-vscode/language-configuration.json`
- `mantra-vscode/snippets/mantra.code-snippets`
- `mantra-vscode/README.md`
- `mantra-vscode/CHANGELOG.md`

## 8. Delivery Plan

## Milestone A: Language + Run Commands

- grammar, language config, snippets,
- run commands in terminal,
- basic settings.

Acceptance:

- `.m` files highlight correctly,
- run commands work on workspace sample files.

## Milestone B: Diagnostics

- on-save execution and diagnostics parser.

Acceptance:

- syntax/runtime errors show in Problems panel with document mapping.

## Milestone C: Debugger MVP

- debug type + launch configs,
- source breakpoint mapping,
- semantic breakpoint launch options,
- pause detection from debugger output.

Acceptance:

- breakpoints pause on known fixtures,
- debugger session can continue and terminate cleanly.

## Milestone D: Tests UX

- command-based test runs + failure parsing.

Acceptance:

- run all/filter flows work and link to failing fixtures.

## Milestone E: Protocol Hardening (Optional, recommended)

- runtime structured debugger protocol,
- adapter moves from text parsing to structured packets.

Acceptance:

- stable frame/event parsing independent of output formatting text.

## 9. Risks And Mitigations

- Runtime output format drift can break parser-based debug adapter.
  - Mitigation: add protocol mode in runtime (`--debugger-protocol=json`).
- Cross-platform shell command differences.
  - Mitigation: use VSCode process APIs with explicit args, avoid shell string concatenation.
- Long-running test commands flooding terminal.
  - Mitigation: stream with cancellation and output truncation controls.

## 10. Immediate Next Action

Start Milestone A scaffold:

1. initialize `package.json` + TypeScript extension entrypoint,
2. add language grammar/config/snippets,
3. implement `Run Current File` command.

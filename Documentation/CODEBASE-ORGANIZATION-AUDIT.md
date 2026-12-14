> **Historical snapshot:** This audit describes an earlier revision and its then-current branch/verification status. Those progress notes are not the current repository status. The current published baseline is **v0.8.2 on main (December 14, 2026)**; subsequent repair work is tracked separately.

# Jimmy Codebase Organization Audit

**Audited revision:** `main` at `ca2393277f56e062b25cd70d8dbb2962a6be3ece`  
**Scope:** Frontend source layout, module boundaries, maintainability, and low-risk efficiency opportunities.  
**Status:** The organization passes are implemented on the audit branch. Static/unit checks and the production build have passed on the previous revision; the latest browser workflow is being re-run after controller extraction. No prompt, sampling, context, or inference behavior changes are intended.

## Executive summary

Jimmy already has useful feature modules, but the frontend's main entry point remains the main organization bottleneck. `Frontend/src/main.js` began at approximately 95 KB and still owns DOM lookup, application state, settings/UI wiring, and application startup. The extracted controllers now own model-session orchestration and shared chat/coding submission. The entry point is now approximately 66 KB. This makes changes harder to isolate and increases the chance that an apparently local edit affects an unrelated workflow.

The best improvement is a gradual extraction of cohesive responsibilities into small modules, not a wholesale rewrite or a new framework. Keep the existing vanilla JavaScript + Vite architecture and preserve the current browser/WASM runtime.

## Existing strengths to preserve

- The app already separates several substantial concerns into focused modules: chat storage, file attachments, code sandboxing, Markdown rendering, prompt budgeting, model loading, runtime configuration, diagnostics, streaming, and conversation scrolling.
- Model presets and runtime configuration are separate from the UI entry point.
- The package has focused verification scripts for prompts, runtime safety, model presets, chat storage, code sandboxing, and file attachments.
- The project uses native ES modules and does not need a framework migration to improve organization.
- The fixed 4,096-token runtime context and model-specific sampling presets are intentional behavior and should remain unchanged during structural cleanup.

## Findings

### 1. Main entry point has too many responsibilities — high priority

`Frontend/src/main.js` is about 95 KB. Its opening section alone contains dozens of DOM references, global application state, theme and settings persistence, model/runtime configuration coordination, and UI update functions. The file also imports many already-extracted modules, showing that the project has started modularizing but has not yet completed the separation.

**Impact:** Harder navigation, larger review surface, more coupling, and higher regression risk.

**Recommendation:** Extract by responsibility in small steps. Candidate modules:

| Module | Responsibility |
| --- | --- |
| `app-dom.js` | Centralized DOM element lookup and validation |
| `app-state.js` | Shared mutable application state, with explicit ownership |
| `settings-storage.js` | Safe localStorage reads/writes, defaults, validation, and migrations |
| `theme.js` | Crystal theme definitions, loading, persistence, and application |
| `performance-ui.js` | Performance settings controls and summary rendering |
| `generation-ui.js` | Sampling controls and per-model setting application |
| `model-session.js` | Model load lifecycle, cancellation, and runtime cleanup |
| `chat-controller.js` | Chat submit/clear/render orchestration |
| `coding-controller.js` | Coding submit, continuation, review, and code sandbox orchestration |
| `attachment-controller.js` | Attachment picker, pending attachment state, and edited-file download flow |

These are candidate boundaries, not a requirement to create every file. Avoid splitting code that shares tightly coupled state until that state has a clear owner.

### 2. DOM references and application state are centralized but not encapsulated — high priority

The entry point declares a large group of top-level DOM references followed by mutable variables for both chat workspaces, model loading, generation, diagnostics, settings, and attachments.

**Impact:** Functions can silently depend on unrelated top-level variables, making their inputs and side effects difficult to understand.

**Recommendation:** First group DOM references by feature and group state by lifecycle. Then pass a small dependency object into feature controllers. Do not create a generic global event bus or hide dependencies behind broad mutable singletons.

### 3. Settings persistence is mixed with UI and runtime behavior — medium priority

Theme, performance, generation, and coding settings each have separate storage keys and parsing logic inside the entry point.

**Impact:** Defaults, validation, migrations, and storage failure handling are repeated and harder to test independently.

**Recommendation:** Move persistence and validation into `settings-storage.js` (or a few small domain-specific settings modules). Preserve existing storage keys and migration semantics so current users do not lose saved preferences. Keep DOM updates outside the storage layer.

### 4. Model/runtime lifecycle deserves a dedicated boundary — high priority

The entry point coordinates model selection, hardware capability detection, performance configuration, model presets, runtime state, loading, cancellation, and cleanup. Several lower-level helpers are already extracted, but the orchestration remains in the entry point.

**Impact:** Model lifecycle regressions can affect chat, coding, settings, and page status simultaneously.

**Recommendation:** Extract a model-session controller only after mapping every state transition. It should own load/unload/cancel/cleanup and expose explicit callbacks for progress and status. Keep hardware calculations and model preset data in their existing pure modules.

### 5. Chat and coding workflows should be separated at the controller level — medium priority

The UI has distinct chat and coding workspaces, but both workflows are orchestrated from the same large entry point.

**Impact:** Similar but non-identical behavior (history, attachments, continuation, review, and rendering) can become interleaved.

**Recommendation:** Give each workspace a controller while sharing only genuinely common helpers (generation, stream reading, attachment parsing, Markdown rendering). Keep the coding system prompt and its general coding behavior intact; do not add task-specific prompt tuning.

### 7. Streaming batch helper is compressed into a single line — low priority

`stream-batcher.js` was functionally small but compressed into one line, making its timer lifecycle and flush behavior unnecessarily difficult to inspect.

**Change:** Reformat it into conventional multi-line code and add `verify-stream-batcher.mjs` coverage for scheduled flushes, character-limit flushes, manual flush, cancellation, clearing, invalid input, and missing callbacks. This is a readability/testability improvement; the batching defaults and runtime behavior remain unchanged.

### 8. Chat and coding submission orchestration is still a large shared procedure — high priority

`submitWorkspaceMessage()` currently handles both workspaces and owns transcript persistence, attachment prompt assembly, UI lockout, generation, streaming, sandbox execution, AI review, partial-response recovery, diagnostics, and cleanup.

**Impact:** This is the next major maintainability risk. A change to one stage can accidentally affect the other workspace or bypass cleanup on an error path.

**Recommendation:** Do not split it mechanically. First extract pure helpers for request preparation, history normalization, and response finalization; then move the shared generation lifecycle into a controller with explicit workspace adapters. Keep chat and coding differences explicit, especially coding-only continuation and review. Add focused tests around cancellation, partial replies, attachment preservation, and review fallback before moving the full orchestration.

### 6. Build output and source are both present in the repository — verify before changing

The repository contains source under `Frontend/src` and generated assets under the root `assets/` directory, alongside root and frontend HTML entry points. This may be intentional for GitHub Pages deployment and packaging.

**Impact:** Editing generated assets directly can create drift or be overwritten by the build pipeline.

**Recommendation:** Treat `Frontend/src` and the build configuration as source of truth. Confirm the release and Pages workflows before changing generated-file tracking or deployment layout. Do not delete root assets or duplicate entry points as a cleanup shortcut.

## Recommended refactor sequence

1. **Baseline:** Run the existing frontend test and build commands before editing. Record any pre-existing failures.
2. **Settings extraction:** Move pure parsing, validation, defaults, and persistence out of `main.js`; preserve all storage keys and migration behavior.
3. **Theme extraction:** Move crystal theme data and theme application into a small module.
4. **DOM organization:** Group DOM lookups by feature and add clear startup validation for required elements; do not make optional controls fatal.
5. **Feature controllers:** Extract chat and coding orchestration separately, then attachments and diagnostics where boundaries are clear.
6. **Model session:** Extract lifecycle orchestration last, after its state transitions and cleanup paths are mapped.
7. **Verification:** Run `npm test`, `npm run build`, and the existing browser/release workflows. Compare behavior and generated output before merging.

## Implementation progress

The organization passes have been applied:

- `theme.js` now owns crystal theme definitions, safe theme persistence, and CSS variable application.
- `settings-storage.js` now owns settings defaults, validation, localStorage reads/writes, and the existing GPU-default migration.
- `workspace-state.js` now owns the separate chat/coding conversation contexts and visible transcript arrays.
- `attachment-controller.js` now owns pending-attachment rendering, file attachment processing, and edited-file download actions.
- `main.js` delegates to those modules and retains application startup, DOM ownership, settings UI, and event wiring.
- `verify-settings.mjs` and `verify-workspace-state.mjs` cover the extracted modules; both are included in the normal test and pre-build checks.
- The prompt-budget verification now reads the Amethyst default from `theme.js`, reflecting the new module boundary rather than assuming theme data lives in `main.js`.
- Reformat `stream-batcher.js` without changing its 70 ms batching delay or 14-character flush threshold, and add deterministic unit tests for its timer and flush lifecycle.
- Update the browser test to select one model and expect automatic loading rather than selecting a second model and manually clicking Load.
- Prevent a second model selection from replacing `selectedModel` while a load attempt is active; this avoids a race between the selected file and the in-progress preflight/runtime load.
- Extract model loading, switching, and cleanup into `model-session-controller.js`; mutable state is accessed through explicit getters/setters supplied by `main.js`.
- Extract the shared chat/coding submit, stream, review, partial-response, and cleanup lifecycle into `workspace-submission-controller.js`; workspace UI and state dependencies are injected rather than imported from the entry point.
- Keep `main.js` as the composition root: it creates controllers, supplies dependencies, and wires events.


The entry point has been reduced from approximately 95 KB to 66 KB (about 30%) through the completed extraction passes. `model-session-controller.js` now owns model loading, model switching, runtime cleanup, and failure recovery through explicit state accessors and UI dependencies. `workspace-submission-controller.js` now owns the shared chat/coding submit lifecycle, including streaming, coding-only sandbox/review behavior, partial-response recovery, and final UI cleanup. Workspace differences remain explicit through the supplied workspace adapter and settings. These controllers intentionally retain the existing runtime and prompt behavior.

## Efficiency guidance

- Prefer fewer allocations and repeated DOM queries only where profiling or code inspection shows a real hot path. Most of the current concern is maintainability and regression risk, not proven CPU bottlenecks.
- Keep pure calculations in small testable modules.
- Avoid adding dependencies, frameworks, bundling layers, or abstraction for its own sake.
- Preserve lazy loading and current WASM/model-loading behavior.
- Avoid changing inference defaults, context size, sampling presets, prompt contents, attachment limits, saved-chat semantics, or UI behavior as part of a structural refactor unless a separate bug fix is identified and tested.

## Explicit exclusions

- No idle-game-specific prompt edits, coding heuristics, or benchmark accommodations.
- No changes to the general or coding system prompts in this organizational pass.
- No model behavior, context, sampling, or inference tuning.
- No UI redesign or feature additions.
- No release, deployment, or merge as part of this audit.

## Acceptance criteria for the implementation phase

- Existing user-facing behavior and local storage compatibility are preserved.
- Modules have clear single responsibilities and explicit dependencies.
- No new runtime dependencies are introduced without a demonstrated need.
- Existing tests and build pass; browser checks cover chat, coding, model loading, attachments, saved chats, and sandbox behavior.
- Generated assets are rebuilt from source rather than manually edited.

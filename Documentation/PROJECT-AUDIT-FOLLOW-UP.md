# Jimmy AI Web — Project Audit Follow-up

**Branch:** `chore/codebase-organization-audit`  
**Scope:** Runtime lifecycle, browser verification, storage and attachments, sandbox boundaries, and metadata parsing.  
**Status:** Historical audit record. The controller extraction and regression checks described here were later integrated into main; the verification sections distinguish the original draft result from the current v0.8.1 baseline.

## Fixes and regression coverage

### Model loading and session lifecycle

- Fixed the actual browser-check hang: the extracted model-session controller used the elapsed-load display without receiving it as an injected dependency. The resulting `ReferenceError` occurred before its guarded load lifecycle, leaving the UI stuck. `main.js` now injects `loadElapsed` explicitly.
- The PWA smoke test also gives its deliberately malformed test model a short, test-only load deadline. Normal production load and cleanup timeouts are unchanged.
- The browser test now verifies that malformed-model loading reaches the unavailable state and leaves either a retry or safe-reload action.
- Added controller tests for successful model installation, preflight failure recovery, and prevention of a competing load attempt.
- Existing runtime-helper tests continue to cover GPU fallback and timeout behavior.

### Chat and Coding generation lifecycle

- Added controller tests for successful generation, transcript persistence, UI lock release, and recovery of partial output after a worker error.
- Existing stream-reader tests cover abort and worker-stream failure partial text.
- Chat and Coding continue to use the same general generation lifecycle, with coding-only continuation and review behavior. No prompt changes or benchmark-specific behavior were introduced.

### Storage and attachments

- Existing chat-storage tests already cover malformed data, unavailable storage, and quota/write failures; no new storage key or persistence format was introduced.
- Large attachments already display a warning before file processing begins and remain supported without a hard size cutoff. Added a controller test that verifies the warning is visible while reading is still pending.
- The warning does not promise that every large document can be processed within browser memory or the model context.

### Sandbox

- Existing checks verify the sandbox attribute, restrictive CSP, blocked network connections and form submissions, navigation interception, source/nonce validation, and bounded execution time.
- Sandbox execution remains best-effort browser testing, not proof that generated code is correct or a complete security boundary.

### GGUF metadata parser

- Reformatted the parser into readable functions without changing its 2 MiB metadata read budget, 100,000-entry limit, supported GGUF versions, or extracted metadata fields.
- Added regression cases for unsupported metadata types, excessive entry counts, truncated input, and the metadata read boundary.

## Preserved behavior

- No edits to system prompts or coding prompts.
- No idle-game-specific tuning or benchmark accommodations.
- No changes to sampling presets, inference defaults, the fixed 4,096-token testing context, model presets, or KV-cache settings.
- No new runtime dependencies.
- No change to the no-hard-size-cutoff attachment policy.
- At the time of the original audit, no merge, release, or deployment was included.

## Verification still required

The complete frontend test suite, production build, PWA package checks, PWA browser smoke test, and standalone browser smoke test must pass against the final branch head before this PR is considered ready. A CI failure must be investigated rather than waived or described as a pass.

## Second audit: organization, functionality, and performance

### Organizational review

- Rechecked the extracted module boundaries and composition-root role. `main.js` now delegates settings/theme persistence, workspace state, attachments, model-session lifecycle, and shared submission lifecycle to focused modules.
- The remaining large entry point still owns DOM lookup, page startup, settings UI, event wiring, and the application-specific composition of controllers. This is an intentional boundary for now; further splitting should follow actual feature ownership rather than creating thin wrapper files.
- Confirmed that the extracted controllers use explicit dependency injection rather than importing application globals.
- No new runtime dependencies or prompt changes were introduced.

### Functional review

- Rechecked model preflight, model load/fallback/cleanup, chat and coding submission, cancellation, partial-response persistence, saved-chat restoration, attachment warnings/export, and sandbox execution paths.
- The regular frontend regression suite passes on the audited revision, including model-session, workspace-submission, settings, workspace-state, stream-batcher, attachment, storage, prompt-budget, metadata, and sandbox checks.
- The PWA browser smoke test remains a known failure: its malformed-model probe times out before observing either the runtime-handoff diagnostic or a terminal load failure. The test now captures the UI status, selected-model note, load progress, and diagnostics at that earlier timeout so the next run identifies which stage is stalled. This is not being waived; the browser-level issue remains open until the new diagnostic is reviewed and the test passes.
- PWA packaging and static package validation pass. The standalone browser test is skipped when the PWA browser step fails, so it is not yet considered verified on this revision.

### Performance review and low-risk optimization

- Found an avoidable repeated scan in saved-chat normalization: validating the two active-chat references used `Array.some()` over the full history for each reference. This is now a single `Map` lookup after the chat list is normalized.
- Avoided normalizing the same already-normalized message array again just to derive a fallback chat title.
- Added a 5,000-conversation regression case to exercise large saved-history normalization and active-chat selection.
- Kept attachment file processing sequential. Parallelizing large file reads would reduce wall-clock wait for multiple files but could substantially increase peak memory use, which is a worse tradeoff for a browser-based local inference app.
- Kept stream batching, Markdown finalization, prompt budgeting, and inference configuration unchanged. No measured evidence currently justifies changing their behavior or adding a dependency.

### Historical verification status (original audit branch)

- Frontend regression suite: passed in the latest completed workflow.
- Production Vite build: passed.
- PWA packaging and static verification: passed.
- PWA browser smoke test: failed at the malformed-model runtime-handoff wait; diagnostic capture has been improved for the next run.
- Standalone browser smoke test: skipped after the PWA browser step failed.
- No merge, release, or deployment has been performed.


### Current verification status (v0.8.1)

- The frontend regression suite, model-preset checks, prompt-budget checks, system-prompt checks, dependency audit, PWA browser smoke test, and standalone browser smoke test passed on main at v0.8.1. [Browser workflow](https://github.com/MiniLightSlime/Jimmy-AI-Web/actions/runs/49318589972)
- The v0.8.1 production PWA build and GitHub Pages deployment completed successfully. [Build workflow](https://github.com/MiniLightSlime/Jimmy-AI-Web/actions/runs/49318589975)
- Real-model inference remains a separate manual check. Routine CI validates browser/runtime plumbing with a deliberately truncated GGUF; it does not certify model quality or memory stability on target hardware.

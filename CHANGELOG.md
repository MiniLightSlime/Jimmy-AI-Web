# Jimmy AI Web — Changelog


## [0.9.1] - 2026-12-15

### Fixed
- Treat sandbox timeouts and bridge/infrastructure failures without concrete runtime findings as inconclusive instead of triggering unnecessary AI correction.
- Extend the sandbox watchdog and startup settling window so delayed runtime errors can be detected.
- Bound automatic Coding continuations to two additional requests and preserve earlier conversation context and task instructions.
- Compress consecutive duplicate Wllama diagnostic events.
- Show safe reasoning-progress indicators before visible output without storing or displaying private reasoning text.

### Improved
- Distinguish actionable runtime errors, sandbox infrastructure failures, and timeouts in Coding diagnostics and status messages.
- Keep automatic correction focused on actionable sandbox runtime errors while retaining optional Full AI review.
- Align runtime-context documentation with the active 6,144-token target.

### Tests
- Add regression coverage for delayed sandbox errors, inconclusive timeouts, correction gating, continuation limits and context retention, duplicate diagnostics, and reasoning progress.
- Pass frontend regression, model preset/reasoning, prompt-budget, system-prompt, dependency-audit, PWA browser, and standalone verification checks.

### Notes
- No actual local 1.2B Thinking inference benchmark is included; generation speed and behavior still require testing with the downloaded model on target hardware.
- The browser sandbox remains a startup/load/runtime smoke test, not proof of feature completeness, and cannot interrupt synchronous JavaScript that blocks the browser thread.

## [0.9.0] - 2026-12-15

### Added
- Add opt-in, per-request and per-stage diagnostics for generation, continuation, sandbox testing, AI review/correction, and final verification.
- Record timing, token usage, finish reasons, and privacy-safe reasoning metadata without storing reasoning text, prompts, generated code, or file contents.

### Improved
- Refresh the Chat and Coding workspaces with centered navigation, a shared model toolbar, a streamlined composer, grouped settings, crystal appearance controls, and an overlay drawer.
- Organize the frontend into focused diagnostics and settings modules, with separate base and workspace CSS layers.
- Protect sandbox completion signaling and preserve explicit model finish reasons when deciding whether Coding should continue.
- Bound attachment sizes and reduce PDF/Office document expansion budgets to limit memory use.

### Fixed
- Keep the composer in place when the mobile settings drawer opens and update responsive, PWA, and standalone regression coverage.
- Use the active model context size in large-file warnings and enforce aggregate attachment limits across both workspaces.

### Tests
- Expand regression coverage for diagnostics privacy, stream metrics, sandbox integrity, attachment budgets, settings behavior, responsive layouts, PWA operation, and standalone builds.

### Notes
- Diagnostics are opt-in and remain local to the browser.
- The same-tab sandbox watchdog cannot interrupt synchronous JavaScript that blocks the browser thread.
- No system prompts, benchmark prompts, model presets, sampling defaults, or context budgets were changed.

## [0.8.3] - 2026-12-14

### Improved
- Simplify the Coding workspace and keep model loading in the shared toolbar.
- Show concise Coding progress through generation, testing, review, correction, and verification.
- Present model downloads as clear Hugging Face and GitHub provider choices.
- Keep the settings drawer as an overlay so it does not push or narrow the workspace.
- Use a shared 6,144-token context target across devices and models, while retaining native model limits and memory-aware batch/thread settings.

### Tests
- Update browser checks for the shared 6,144-token context target.
- Verify responsive drawer behavior, model selection, downloads, PWA operation, and standalone browser behavior.

### Notes
- System prompts, benchmark prompts, model presets, sampling defaults, model files, download URLs, and privacy behavior are unchanged.
- No idle-game-specific prompt tuning was added.

## [0.8.2] - 2026-12-14

### Added
- Automatically test generated HTML in an isolated browser sandbox and show the active Coding step while testing, repairing, reviewing, and rechecking.
- Add automatic AI repair after sandbox failures, followed by another sandbox run.
- Keep Full AI review as a separate optional setting that is off by default.

### Improved
- Retain up to eight recent conversation messages for follow-up work while preserving prompt-aware fitting within the fixed 4,096-token context.
- Simplify repeated settings, workspace, and status text; keep detailed runtime information in Diagnostics.
- Shorten the public README and frontend development guide.

### Fixed
- Keep the original generated response when a repair or review is empty, truncated, invalid, fails generation, or does not pass sandbox verification.
- Preserve the original response if the automatic repair cannot be verified.

### Tests
- Expand regression and browser coverage for sandbox success/failure, automatic repair, optional review defaults, Coding progress states, and concise interface copy.
- Verify the fixed context across performance modes and retain prompt-budget, runtime-safety, model-preset, PWA, and standalone checks.

### Notes
- System prompts, model presets, sampling settings, benchmark prompts, and the 4,096-token context are unchanged. No idle-game-specific prompt tuning was added.

## [0.8.1] - 2026-12-14

### Improved
- Shorten Jimmy's base system prompt by about 60%, keeping its role, capability boundaries, and honesty requirements while removing preferences for implementation size and specific web technologies.
- Simplify Coding workspace guidance so Jimmy follows the requested project, language, format, and features without steering toward smaller implementations.

### Tests
- Update prompt verification to enforce concise, general instructions and reject implementation-size or technology preferences.
- Update release-package checks to verify the revised prompt is present in the production bundle.

### Notes
- Model presets, sampling settings, and benchmark prompts are unchanged. No idle-game-specific prompt tuning was added.

## [0.8.0] - 2026-12-14

### Improved
- Organize frontend settings, themes, workspace state, attachments, model sessions, and message submission into focused modules with clearer responsibilities.
- Reduce repeated scans when restoring active conversations by indexing saved chats, improving normalization for large conversation histories.
- Reformat stream batching and GGUF metadata parsing for maintainability while preserving their runtime behavior.

### Fixed
- Initialize saved per-model generation settings before model selection so loading can enter its normal preflight and recovery lifecycle.
- Make model-loading cleanup and standalone browser verification wait for terminal states before proceeding to another model check.

### Tests
- Expand regression coverage for model loading, chat and coding submissions, attachment handling, stream batching, runtime metadata safety, and large saved-chat histories.
- Verify both the installable PWA and standalone file package in browser smoke tests.

### Notes
- No model prompts, model presets, inference settings, or benchmark-specific behavior were changed. Model comparisons remain on the same settings.

## [0.7.0] - 2026-12-11

### Added
- Automatically save separate Chat and Coding conversation histories in browser storage. Restore active conversations after reload, reopen saved chats, and delete conversations from the sidebar.
- Add multi-file attachments to Chat and Coding, including drag-and-drop, removal, and local extraction for supported text/code, CSV/TSV, JSON, XML, RTF, PDF, DOCX, and XLSX files.
- Allow Jimmy to provide edited copies of supported attachments without overwriting the originals.
- Add isolated browser execution checks for complete HTML coding responses, including runtime-error capture and blocking network requests and form submissions. Re-test corrected HTML before accepting a repair.

### Improved
- Use a consistent 4,096-token runtime context across supported models and performance modes for repeatable testing, while retaining native model-context metadata and adaptive batch, microbatch, and CPU-thread limits.
- Add a targeted warning for a known counter-update bug pattern and check corrected HTML again in the sandbox.
- Keep attached file contents local to the browser; Jimmy does not upload them to a server.

### Notes
- Saved conversations remain in the current browser's local storage and are not cloud-synced. Clearing the site's browser data removes them. Attachment contents are not retained in saved-chat history.
- Scanned/image-only PDFs are not readable because OCR is not included. PDF and DOCX edits rebuild document text and may not preserve original layout, images, or rich formatting. RTF exports rebuild plain text. XLSX edits rebuild the first worksheet from CSV, so its formulas and formatting may be lost; other sheets are retained.
- Attachments are limited by available browser memory and the model's active context, even though Jimmy does not impose a fixed file-size cutoff.
- A successful sandbox run confirms that the document loaded without reported runtime errors; it does not prove feature completeness or correctness. The iframe is not an OS-level sandbox.

## [0.6.1] - 2026-12-11

### Added
- Replace the previous model choices with LFM2.5-350M QAD, MiniCPM5-1B, LFM2.5-1.2B-Thinking, and Gemma 4 12B.
- Add a pre-load multi-threading requirement check for Gemma 4 12B, with an explanation and setup guidance when the browser or performance profile only provides one CPU thread.

### Fixed
- Keep an already loaded model active when Gemma 4 12B cannot be loaded because multi-threading is unavailable.
- Preserve partial assistant output when a generation stream or continuation fails, and show the runtime error separately.
- Make the real-model code-generation benchmark fail when generated code does not function instead of treating it as a warning.

### Notes
- Gemma 4 12B is a 7.22 GB download and is available through the Hugging Face source. It requires WebAssembly multi-threading; standalone `file://` launches may not provide the required cross-origin isolation and SharedArrayBuffer support.
- Actual GGUF inference and stability still require testing with the downloaded models on target hardware.

## [0.6.0] - 2026-12-11

### Improved
- Replace fixed Coding continuation counts with continued generation until the model completes, the user stops, an error occurs, or two consecutive continuation attempts add no text.
- Apply automatic code review only after the initial Coding response finishes without being marked truncated.
- Remove extra runtime context, batch, microbatch, and CPU-thread caps based solely on model file size.
- Expand adaptive memory profiles for systems with 16 GB and 32 GB installed RAM, including larger context ceilings.
- Add a manual installed-RAM override for browsers that under-report physical memory.
- Use the manual RAM override consistently for resource selection and model-loading warnings.
- Allow extended context for larger model files when the detected or manually configured memory profile permits it.

### Notes
- Browser RAM estimates and manual RAM values represent installed-memory capacity, not currently free memory. Browsers do not expose reliable free physical RAM to local web applications.
- Model-native context limits and the selected performance profile remain in effect; removing file-size penalties does not guarantee that every model/context combination will fit in memory.
- Actual GGUF inference and memory stability still require testing on target hardware, including the 4 GB Chromebook and 32 GB PC.
- No prompts, generated code, model contents, or device identifiers are added to diagnostics.

## [0.5.2] - 2026-12-10

### Fixed
- Apply smaller context, batch, microbatch, and CPU-thread limits to larger models on every device class, including 8 GB systems.
- Warn when a model file is at least 10% of the browser's approximate total-memory estimate so larger models are not silently treated as low risk.
- Fingerprint PWA cache contents so normal code updates remove stale cached assets even when the app version is unchanged.
- Require standard major.minor.patch version strings and reject legacy `.patchN` suffixes.

### Improved
- Add regression coverage for 8 GB large-model settings and memory warnings.
- Verify that service-worker activation removes the previous build cache.

### Notes
- Device memory and CPU capability values remain local runtime inputs for resource tuning; they are not added to diagnostics or transmitted.
- Real GGUF inference still requires separate testing with downloaded model files and on target Chromebook hardware.

## [0.5.1] - 2026-12-10

### Improved
- Center the Chat and Coding workspace tabs for a more balanced layout.
- Expand the Coding prompt as text is entered instead of using an internal scrollbar.
- Simplify sidebar and settings descriptions while preserving the full diagnostics and privacy disclosures.

### Changed
- Enable automatic code review and repair by default for users without a saved preference; existing saved choices remain respected.

## [0.5.0] - 2026-12-07

### Beta milestone
- Promote the separate Chat and Coding workspaces to the v0.5.0 beta milestone.
- Add a dedicated Coding workspace with its own system prompt, conversation history, code creativity setting, and independent new-session control.
- Add optional automatic continuation when the runtime reports an output-length stop or token counts indicate the output allowance was exhausted.
- Add an optional model-based code review and repair pass; it does not execute generated code.
- Add opt-in local token diagnostics for prompt size, output allowance, generated tokens, stop reason, continuation count, and reasoning tokens when reported.
- Add per-model reasoning controls and persistent per-model sampling overrides.
- Add opt-in experimental extended-context controls for eligible devices, with conservative memory safeguards.
- Clarify model-native context, active runtime context, and dynamically calculated per-prompt output allowance.
- Preserve local-first processing and keep diagnostics numeric/runtime-only; prompts, conversations, generated code, model contents, and device identifiers are not collected.

### Included maintenance improvements
- Refine the Settings drawer toggle placement and refresh the offline app cache for interface updates.
- Strengthen Jimmy's coding guidance to favor complete, runnable programs, targeted debugging, and honest reporting about whether code was actually executed or tested.
- Improve release verification across supported models and appearance themes; add real-model HTML sandbox checks, responsive browser checks, dependency audits, and immutable GitHub Actions dependencies.
- Tighten model-loading deadlines and timeout reporting across metadata reads and WebAssembly preflight; improve low-memory runtime handling and diagnostics privacy.
- Reduce diagnostic collection, avoid exposing embedded model identity, and clarify consent and external model-download metadata disclosures.
- Improve model-specific context and generation guidance, prompt-budget safeguards, and automatic allocation of response tokens after accounting for the actual prompt and chat-template overhead.
- Compact core system instructions to reduce startup prompt size on small-context models without changing their behavior requirements.
- Preserve the standalone package's Content Security Policy and scope GitHub checkout credentials to publishing steps; add locked-dependency vulnerability audits.
- Correct prompt-budget recovery guidance and remove obsolete references to the response-tier selector.
- Improve PWA cache invalidation so updated app assets replace stale cached files even when the app version is unchanged.
- Apply memory-aware context, batch, microbatch, and CPU-thread limits consistently across device classes; warn when large model files may strain available browser memory.
- Standardize release tags on major.minor.patch versioning and reject legacy .patchN suffixes.

### Excluded temporary changes
- The temporary display of .patchN suffixes in the website header and browser tab title was removed; the app now displays standard semantic versions only.
- Temporary patch-tag-specific release and cache handling was superseded by the standard versioning and cache behavior.

### Notes
- Model weights remain separate downloads; inference and conversation processing stay in the browser.
- Device memory and CPU capability values are used locally for resource tuning and are not transmitted in diagnostics.
- Real GGUF inference, performance, and memory stability still require testing with downloaded model files on target hardware.
## Future releases

Use standard semantic versioning for every release: increment PATCH for fixes (for example, 0.5.1), MINOR for backward-compatible features (0.6.0), and MAJOR for breaking changes (1.0.0). Do not create new `.patchN` tags. Add a dated version section at the top of this changelog before publishing; the release workflow uses that section as the GitHub Release description.

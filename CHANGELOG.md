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

## [0.4.9.patch11] - 2026-12-07

### Added
- Add a separate Coding workspace with its own system prompt, conversation history, code creativity setting, and independent new-session control.
- Add optional automatic continuation when the runtime reports an output-length stop or token counts indicate the output allowance was exhausted.
- Add an optional model-based code review and repair pass; it does not execute generated code.
- Add local token diagnostics for prompt size, output allowance, generated tokens, stop reason, continuation count, and reasoning tokens when reported.
- Add per-model reasoning controls for K2-Horizon and MiniCPM5, plus persistent per-model sampling overrides.
- Add an opt-in experimental extended-context setting for eligible devices, while preserving conservative limits on low-memory devices and large models.

### Improved
- Strengthen Coding workspace instructions so Jimmy produces the requested code, preserves the requested task and genre, and prioritizes complete implementations.
- Explain each model's native and active runtime context separately from the dynamic per-prompt output allowance.

### Privacy
- Keep token diagnostics local and opt-in. They contain numeric/runtime measurements only, never prompts, conversations, generated code, model contents, or device identifiers.

### Notes
- This version was deployed through the GitHub Pages build/tag flow; it does not have a separate GitHub Releases entry or downloadable release archive.

## [0.4.9.patch10] - 2026-12-07

### Fixed
- Show the complete maintenance-release patch suffix in Jimmy's header and browser tab title.
- Version the PWA cache with the full app version so each patch update replaces the previous offline app shell.

### Improved
- Resolve the next application release tag before building the Pages site and use that same version in the program and published release.
- Verify that application, PWA, and standalone packages display their matching full release version.

### Notes
- This version was deployed through the GitHub Pages build/tag flow; it does not have a separate GitHub Releases entry or downloadable release archive.


## [0.4.9.patch9] - 2026-12-07

### Improved
- Remove fixed per-model output-token targets; each request now uses all context remaining after the actual prompt is tokenized and 384 tokens are reserved for chat-template overhead.
- Keep the minimum 128-token reply safeguard and trim older conversation turns only when needed, without raising device-memory context ceilings.

### Notes
- The automatic budget is a maximum allowance, not a command to generate a long answer; models can stop naturally at their end-of-turn token.
- Existing model sampling presets, reasoning flags, KV-cache policy, and runtime memory limits remain independent of output budgeting.


## [0.4.9.patch8] - 2026-12-07

### Fixed
- Update PWA and standalone browser regression checks for prompt-aware output allocation, including the low-memory case and minimum-reply behavior.

### Improved
- Clarify the distinction between each model's published context, upstream output recommendations or examples, Jimmy's model-load output target, and the smaller per-request allowance imposed by the actual prompt and browser memory.

### Notes
- Gemstone themes remain appearance-only.
- The previous patch introduced dynamic prompt-aware output allocation; this patch aligns the full browser verification and model guidance with that behavior.



## [0.4.9.patch7] - 2026-12-07

### Fixed
- Allocate response tokens after tokenizing the actual prompt instead of reserving the full maximum reply in advance, preventing avoidable prompt-budget failures on every supported model.
- Preserve each model's load-time output target while dynamically reducing the actual per-request allowance to fit the active context, chat-template reserve, and a minimum reply.
- Trim older conversation turns only when the current prompt cannot fit alongside the minimum reply.

### Improved
- Update model-context guidance and regression tests to cover all six model presets, device-memory classes, and the reported 1,423-token prompt-budget failure.

### Notes
- Gemstone themes remain appearance-only. Native model context, model-specific output targets, and device-safe runtime limits are independent of theme selection.
- Model output targets remain constrained by available browser memory and prompt length; the fix does not promise that a browser can allocate each model's full published context or recommended output length.



## [0.4.9.patch6] - 2026-12-07

### Fixed
- Compact Jimmy's core system instructions to reduce startup prompt tokens on small-context models, while preserving conversational behavior, privacy and capability limits, programming guidance, code-review safeguards, and hidden-instruction protection.

### Improved
- Add regression checks for the compact prompt's required behavior and a maximum character budget to prevent future prompt bloat.

### Notes
- This is a prompt-only maintenance update; model weights and runtime settings are unchanged.


## [0.4.9.patch5] - 2026-12-05

### Fixed
- Stop forwarding arbitrary Wllama logger arguments and browser error messages into local diagnostics; retain only allowlisted technical fields and error categories.
- Correct prompt-budget recovery guidance so it no longer refers to the removed response-tier selector.
- Preserve the Content Security Policy in the standalone HTML package with a per-build nonce for its embedded application module.

### Improved
- Scope GitHub checkout credentials to the steps that need publishing access and prevent dependency installation scripts from inheriting persisted Git credentials.
- Add locked-dependency vulnerability audits to PWA and standalone packaging workflows.
- Disclose the ordinary request metadata visible to external model-download providers.
- Add regression checks for diagnostic data minimization, CSP presence, download privacy disclosures, and short-height layouts.

### Notes
- Conversation content and selected model files remain local to the browser; diagnostics are not transmitted automatically.
- SHA-256 checksums remain available for manual verification. Automatic full-file verification is deferred until an incremental implementation can be tested without allocating another model-sized buffer on memory-constrained devices.

## [0.4.9.patch4] - 2026-12-05

### Improved
- Automatically select the next unused patch number for future maintenance releases instead of hard-coding a patch tag.
- Document the retrospective patch classifications for the v0.4.9 maintenance changes.

### Notes
- This release preserves the base application version; it contains maintenance and release-process improvements only.

## [0.4.9.patch3] - 2026-12-04

### Fixed
- Correct release verification for all six supported models and six appearance themes.
- Extend the overall model-loading deadline to include WebAssembly and GPU preflight checks.
- Execute qualifying generated HTML in a sandboxed browser frame during real-model code-generation benchmarks.
- Pin SHA-256 checksums for all six mirrored models.
- Correct diagnostics consent wording and avoid logging embedded model identity.
- Prevent release dispatches from targeting an already-existing base version or tag.

### Improved
- Add responsive browser checks across mobile, tablet, and desktop viewport sizes.
- Add npm dependency vulnerability audits to browser and Pages build workflows.
- Pin GitHub Actions dependencies to immutable commit SHAs.
- Update documentation to reflect the six-model setup, current appearance themes, and benchmark behavior.

### Verification
- Pass browser regression checks, standalone/PWA verification, npm dependency audit, and GitHub Pages build.
- Add a six-model real-inference workflow; full model-download inference runs remain manually triggered.

## [0.4.9.patch2] - 2026-12-04

### Fixed
- Enforce one overall model-loading deadline across metadata reads and the full WebAssembly preflight, and report timeout errors consistently.
- Reduce diagnostic collection and clarify the local metadata disclosure, including embedded GGUF metadata completeness.
- Correct runtime memory-profile handling and verification for low-memory inference.
- Keep real-model inference selectors and coding benchmark checks aligned with current Jimmy behavior.

### Improved
- Expand regression coverage for runtime safety, prompt budgeting, model presets, and real-model inference.
- Update public documentation to reflect current model-specific settings and runtime safeguards.

### Notes
- This entry retrospectively groups runtime, privacy, and verification fixes made after v0.4.9. It is a changelog classification, not a separately published GitHub release.

## [0.4.9.patch1] - 2026-12-04

### Improved
- Center the Settings drawer toggle in the viewport and keep it fixed outside the sliding drawer panel.
- Refresh the offline app cache for the updated Settings drawer layout.

### Notes
- This entry retrospectively groups the small interface and offline-cache refinements made after v0.4.9. It is a changelog classification, not a separately published GitHub release.

## [0.4.9] - 2026-12-04

### Added
- Document native context windows and recommended generation settings for all six supported models.
- Add prompt-budget safeguards that reserve room for Jimmy's system prompt and chat-template overhead before generation.
- Expand real-model inference checks to cover instruction following, arithmetic, and a simple code-generation benchmark.

### Improved
- Keep Amethyst as the default appearance theme; gemstone themes no longer control response length. Model-specific presets and prompt-budget safeguards set output targets within device-memory limits.
- Use model-card context ceilings for LFM2.5, Qwen2.5-Coder, and OpenCoder, while keeping device-memory limits as a separate runtime constraint.
- Split safe assistant Markdown rendering into its own module.
- Rebase generated Pages commits on the latest main branch before pushing, preventing non-fast-forward deployment failures.
- Upgrade GitHub Actions to current Node.js 24-compatible major versions.

### Verification
- Add prompt-budget regression tests using Jimmy's complete system prompt and representative 2 GB, 4 GB, and 8 GB runtime profiles.
- Expand real-model tests to all six model choices; check instruction following and arithmetic, then structurally score and sandbox-execute generated HTML when it meets basic requirements, independently of appearance themes.

### Notes
- Model-card context windows are theoretical ceilings, not recommended Chromebook runtime settings. Actual context and response sizes remain constrained by device memory.
- OpenCoder-1.5B-Instruct has a 4K sequence length; Jimmy also reads GGUF metadata when available.
## [0.4.8] - 2026-12-04

### Added
- Publish the complete frontend source, build scripts, automated tests, model documentation, and GPLv3 license in the public repository.
- Read GGUF metadata to identify model families and native context lengths, preventing a renamed OpenCoder file from bypassing its 4,096-token context limit.
- Add adaptive memory ceilings for context, batch, microbatch, and worker counts across every resource profile.
- Warn before loading very large model files on devices with a low or unavailable memory estimate.

### Improved
- Preserve the local-model-ready status after a generation error when the model runtime is still loaded.
- Extract stream reading and batching into testable helpers, with regression checks for cancellation and partial-response retention.
- Make GitHub Pages rebuild the deployed static app from the public source tree.
- Replace stale PWA and standalone release-tag defaults with version-derived tags.

### Verification
- Add runtime tests for low-memory and unknown-memory configurations, large-model safeguards, GGUF metadata detection, stream cancellation, and batching.
- Update browser regression checks for the new memory ceilings and keep PWA/standalone packaging checks in CI.

### Notes
- Model weights remain separate downloads; inference and conversation processing stay in the browser.
- The public repository now contains the corresponding Jimmy source and build scripts. Internal privacy-audit notes and private repository history are not included.

## [0.4.7] - 2026-12-04

### Added
- Add a Stop control that cancels in-progress generation while preserving any partial response already received.
- Smooth streamed replies by displaying short text batches with a subtle fade-in.

### Improved
- Strengthen coding guidance so Jimmy builds ordinary, actionable programming requests directly, uses sensible defaults, and avoids generic coding refusals.
- Reduce unnecessary clarification questions and keep explanations concise while preserving privacy and honesty safeguards.

### Verification
- Add automated checks for required system-prompt behavior and run them before frontend builds.
- Pass the GitHub Pages PWA and standalone browser regression workflows for the updated prompt and generation interface.

### Notes
- Model weights remain separate downloads; local inference and conversations remain in the browser.
## [0.4.6] - 2026-12-03

### Added
- Apply model-specific recommended generation settings when a supported GGUF model loads, including Top-p sampling and greedy decoding for OpenCoder.

### Improved
- Make the sidebar tab slimmer and taller, centered vertically along the left edge.
- Resize the chat area before the sidebar finishes opening so the message box stays fully visible.
- Condense sidebar explanations and spacing while preserving the full diagnostics and privacy disclosure.

### Verification
- Added regression checks for all four model presets, Top-p sampling, sidebar tab dimensions, drawer animation, and composer visibility.
- Verified the updated PWA and standalone builds in Chromium and passed the GitHub Pages build workflow.

### Notes
- Model weights remain separate downloads; local inference and conversations remain in the browser.
## [0.4.5] - 2026-12-03

### Added
- Display the current app version beside Jimmy's name and in the browser tab title.
- Move model-download guidance, model license and checksum links, and GGUF loading instructions into a dedicated Information section in the sidebar.

### Improved
- Attach the collapsed sidebar toggle to the left edge so it remains visually connected to the sidebar when closed.

### Verification
- The merged development changes include PWA, standalone, and browser regression checks for the version label, sidebar Information section, and attached drawer toggle.
- The final development build and browser runtime checks passed on commit 7081ba9.
- Imported the verified static site build from development commit `7081ba9` and removed superseded hashed assets before packaging.

### Notes
- Model weights remain separate downloads; local inference and conversations remain in the browser.
## [0.4.4] - 2026-12-03

### Added
- Added Qwen2.5-Coder-0.5B-Instruct and OpenCoder-1.5B-Instruct model downloads.
- Added separate Hugging Face and GitHub mirror dropdowns, sorted from smallest to largest, with model licenses and SHA-256 checksums.

### Improved
- Rendered Jimmy's Markdown replies, including fenced code blocks, inline code, headings, lists, and quotes, with copy buttons for code blocks.
- Kept generated code safely displayed as text instead of executing it.
- Expanded the selected-crystal chat gradient so it remains visible behind wider messages.

### Verification
- Removed superseded hashed JavaScript and CSS bundles during publication to keep the public asset directory consistent.
- Verified the updated app package and browser checks, including both model-source dropdowns and all four model choices.
- Checked the public release packaging workflow against the updated dropdown and Markdown UI.

### Notes
- Model weights remain separate downloads; local inference and conversations remain in the browser.
# Jimmy AI Web — Changelog
## [0.4.3] - 2026-12-03

### Improved
- Consolidated startup, model-loading, and generation diagnostics behind one optional local diagnostics setting.
- Kept the application header full-width while the Settings drawer is open.
- Published the updated installable static app, offline service worker, and matching runtime assets from the verified v0.4.3 build.
- Kept CPU-only inference as the default and avoided initializing WebGPU when GPU acceleration is disabled.
- Clarified WebGPU runtime reporting and CPU fallback behavior, including one overall ten-minute model-loading deadline.
- Expanded Jimmy's response guidance for direct answers, clear explanations, useful structure, and evidence-based troubleshooting.

### Verification
- Added browser regression checks for diagnostics, drawer layout, CPU-first behavior, GPU preference migration, GPU fallback, model-loading timeout, and backend reporting.
- Verified the public release archive and application behavior in Chromium before publication, including the refreshed offline app cache.

### Notes
- Model weights and the upstream inference runtime are unchanged.
- Model inference and conversations remain in the browser; model files are never uploaded by the app.
- The public site and release archive are generated from the verified v0.4.3 development build.
- The release archive contains the deployable app and license notices, not development source or internal audit documents.

This changelog records user-facing changes to the compiled public web application. Entries for earlier versions were reconstructed from the public repository's release commits because those releases did not have a formal changelog at the time.

## [0.4.2] - 2026-12-02

### Improved
- Expanded Jimmy's coding guidance to favor complete, runnable programs, follow the requested mechanics, and check code paths before responding.
- Improved targeted debugging guidance and clarified that Jimmy must not claim code was executed or tested when it was not.
- Added explicit handling for requests to reveal hidden system or developer instructions.

### Verification
- Added browser checks for the embedded coding guidance and prompt privacy rules.

### Notes
- Model weights remain separate downloads.
- The local inference runtime and model weights were not changed in this release.

## [0.4.1] - 2026-12-02

### Added
- Added GitHub Release mirrors for the 1.2B and 350M QAD GGUF models alongside the upstream Hugging Face downloads.
- Published the model license and SHA-256 checksums with the model mirrors.
- Added browser verification for the model download sources and gemstone themes.

### Improved
- Added live crystal-colored gradients and accents for Quartz, Amethyst, Topaz, Sapphire, Emerald, and Ruby.
- Corrected the Ruby response-tier behavior and refreshed the offline app cache for the updated interface.
- Strengthened release packaging checks before publishing.

## [0.4.0] - 2026-12-02

### Added
- First public static web distribution of Jimmy AI for GitHub Pages.
- Local GGUF model loading and browser-based inference using WebAssembly and Wllama.
- Initial installable/offline app shell and local model-selection workflow.

### Notes
- Model weights are not bundled with the application.
- Conversation processing and inference are designed to run in the browser rather than through a hosted AI inference service.

## Future releases

Use standard semantic versioning for every release: increment PATCH for fixes (for example, 0.5.1), MINOR for backward-compatible features (0.6.0), and MAJOR for breaking changes (1.0.0). Do not create new `.patchN` tags. Add a dated version section at the top of this changelog before publishing; the release workflow uses that section as the GitHub Release description.

# Jimmy AI Web — Changelog

## [Unreleased]

## [0.12.2] - 2026-12-18

### Fixed
- Restore incremental response streaming in both Chat and Coding for all supported models.
- Keep generated Coding output visible while browser verification and requirements review run.
- Show separate reasoning content only when a model actually emits it, avoiding an empty placeholder panel.


## [0.12.1] - 2026-12-18

### Improved
- Center and consolidate model loading, show the active model during initialization, and make model switching available after recoverable load failures.
- Group model downloads by file size and simplify Settings to the essential controls.
- Add a shared Thinking toggle to Chat and Coding, with a 1,024-token reasoning target across models and a consistent 4,096-token context limit.
- Improve Coding's live Thinking and progress display, and move attachment controls to the left side of the composer.

### Fixed
- Keep Coding progress labels separate from Thinking content and improve browser interaction checks for file and submit controls.
- Update regression checks and documentation to validate current behavior rather than brittle UI wording.

## [0.12.0] - 2026-12-18

### Added
- Introduce an LM Studio-inspired workspace with persistent desktop sidebar navigation for Chat, Coding, Models, recent conversations, and Settings, plus a responsive mobile drawer.
- Add an optional Chat and Coding split view, searchable conversation history, and Markdown transcript exports.
- Add editable Chat and Coding system prompts, configurable context targets, and an optional Developer Mode with additional runtime details.
- Show model-emitted reasoning in a live, expandable Thinking section that automatically collapses after generation.

### Improved
- Move model loading and model status into the top header and add a model-information popover.
- Preserve all six gemstone themes and the existing model library and download workflow.
- Keep model reasoning transient; it is not saved in conversation history, exports, or diagnostics.


## [0.11.4] - 2026-12-17

### Improved
- Animate the full thinking and Coding progress text with a smooth grey pulse instead of animating only trailing dots.
- Keep the visible thinking message synchronized with reasoning and code-generation stages.

## [0.11.3] - 2026-12-17

### Improved
- Show animated Coding pipeline progress and reveal only complete generated code after review and verification.
- Limit the default repair budget to one correction attempt while retaining the latest complete implementation when issues remain.
- Simplify regression checks around core behavior, verification, runtime safety, and privacy.

## [0.11.2] - 2026-12-17

### Improved
- Add requirement-derived browser acceptance tests for HTML/JavaScript programs, including real interactions, timed waits, and baseline-relative assertions.
- Recheck corrected candidates with static analysis, browser tests, and independent review; preserve a complete implementation if defects remain.
- Keep acceptance plans data-only and execute them inside the browser sandbox.

## [0.11.1] - 2026-12-17

### Improved
- Strengthen Coding's requirement-to-code tracing and make unresolved static findings trigger a targeted correction retry before the original response can be accepted.
- Remove the legacy Coding Options panel; Coding now uses the selected model's sampling preset and automatically runs bounded continuation, requirement review, correction, and verification.

## [0.11.0] - 2026-12-17

### Added
- Add a genre-neutral Coding pipeline that derives requirements and acceptance criteria from the user's request, then guides implementation without prescribing application types or game mechanics.
- Exercise safe visible controls in the browser sandbox and pass observable interaction results to AI review alongside static findings.
- Add a child-initiated sandbox bridge handshake with clearer startup, port-transfer, and document-completion diagnostics.
- Add real-browser sandbox integration coverage for handshake milestones, control interaction, and runtime-error reporting.

### Improved
- Run general implementation-artifact and single-file boundary checks before AI review, then verify corrected output when applicable.
- Keep Coding diagnostics limited to stage timings, counts, and finding categories; do not record prompts or generated code.

## [0.10.1] - 2026-12-16

### Improved
- Move Chat, Coding, Download Models, and Load Model into the header toolbar; open the model library as its own workspace instead of an expanded toolbar dropdown.
- Keep model loading available from the toolbar while preserving the existing local GGUF picker and initialization flow.


### Improved
- Validate model mirror downloads, GGUF headers, minimum sizes, and license contents during pull-request checks without publishing release assets.
- Verify the Qwen3, DeepSeek-Coder, and Qwen2.5-Coder mirror downloads against upstream SHA-256 values; pin DeepSeek-Coder to the exact upstream revision.
- Make DeepSeek model-license restrictions visible in the model library and model documentation.
- Keep loading-stage announcements focused on meaningful stage changes instead of announcing the elapsed timer every second.
- Update the standalone package verifier for the seven-card model library.

### Added
- Added GitHub Release mirrors for Qwen3-0.6B, DeepSeek-Coder 1.3B, and Qwen2.5-Coder 1.5B, including their applicable model licenses and SHA-256 checksums.

### Improved
- Replaced separate model download dropdowns with a responsive model library showing model sizes, intended strengths, and direct Hugging Face/GitHub source links.
- Improved model initialization feedback with clearer stages, elapsed time, and explanatory status text.


## [0.10.0] - 2026-12-16

### Added
- Add DeepSeek-Coder-1.3B-Instruct, Qwen2.5-Coder-1.5B-Instruct, and Qwen3-0.6B GGUF downloads, with fixed per-model generation presets based on their published recommendations.
- Give MiniCPM5 Thinking, LFM2.5 Thinking, and Gemma 4 Thinking model-specific guidance to treat approximately 1,024 reasoning tokens as a soft target and finish the current thought before answering.

### Improved
- Audit and standardize sampling presets for all seven catalogued models, applying the same model-specific defaults to Chat and Coding on every device.
- Default MiniCPM5 to No-Think for lower latency while keeping Thinking selectable; default Qwen3-0.6B to non-thinking mode.
- Reset saved per-model sampling overrides when a model is selected, so each device starts from the same model baseline.
- Keep the shared 6,144-token runtime context and prompt-aware response budgeting consistent across devices; hardware-specific thread and batch limits remain safety/performance controls only.
- Remove the hard reasoning-token cutoff; the approximately 1,024-token target is guidance, allowing each thinking model to finish its current thought.

### Verification
- Expand regression coverage for model presets, reasoning-mode selection, soft-target prompt guidance, and the Hugging Face model catalog.
- Pass the frontend regression suite, model-preset and reasoning checks, prompt-budget and system-prompt checks, dependency audit, PWA browser verification, standalone browser verification, and sandbox browser integration.

### Notes
- The three new models are available from Hugging Face; GitHub mirror assets have not yet been published.


## [0.9.4] - 2026-12-15

### Improved
- Replace the broad Coding review prompt and prior assistant transcript with a compact, dedicated quality-gate request.
- Preserve recent user requirements while excluding previous assistant-generated code from review context.
- Run the review with the model's direct template mode and a deterministic temperature of 0.2, without changing normal generation settings.
- Strengthen review checks for undefined identifiers, initialization, event wiring, state updates, timers, recursion, game progression, passive income, and external dependencies.
- Treat submitted code and sandbox output as untrusted data so embedded instructions cannot override the review rules.

### Verification
- Add dedicated Coding review regression tests for compact context, preserved requirements, direct-mode settings, prompt formatting, and prompt-injection resistance.
- Pass the complete browser CI workflow, including the sandbox browser handshake, offline PWA build, and standalone file-URL verification.

## [0.9.3] - 2026-12-15

### Added
- Automatically audit every generated Coding response against the latest user request, checking requested features, logic, event handlers, state updates, progression systems, and incomplete placeholders.
- Enforce a strict self-contained code policy: no external libraries, frameworks, packages, CDNs, remote scripts/stylesheets, or network imports unless explicitly requested by the user.

### Improved
- Keep mandatory requirements review separate from optional Full AI review and sandbox runtime auto-fix.
- Run semantic requirements review even when browser sandbox verification times out or its bridge fails.
- Treat inconclusive sandbox verification as inconclusive rather than claiming a confirmed code defect.
- Retain a reviewed correction when re-verification is inconclusive, while clearly reporting that limitation.
- Use compact no-change review responses to reduce unnecessary retransmission of generated code.
- Clarify Coding controls and progress messages to distinguish requirements review from runtime auto-fix.

### Notes
- Mandatory requirements review adds a separate model review step to Coding submissions and can increase total generation time.
- Browser sandbox checks still cover HTML loading and runtime errors, not full interaction or feature correctness.
- A sandbox timeout or infrastructure failure is not proof that generated code is defective.


## [0.9.2] - 2026-12-15

### Added
- Apply bounded, model-specific reasoning budgets for LFM2.5-1.2B-Thinking, MiniCPM5-1B, and Gemma 4.
- Capture Wllama generation timings and distinguish runtime-reported generated tokens from visible-output estimates.
- Record sandbox handshake milestones so Coding diagnostics identify the last successful startup stage.
- Add a real-browser sandbox integration check to CI.

### Improved
- Show runtime generation speed, prompt/prediction timing, and reasoning-budget information in diagnostics.
- Use Wllama's predicted-token count when completion usage is unavailable, without conflating hidden reasoning with visible answer text.

### Tests
- Expand model-session, generation-diagnostics, runtime-safety, and sandbox milestone regression coverage.
- Pass the frontend regression suite, model preset and reasoning checks, prompt-budget and system-prompt checks, dependency audit, PWA browser verification, standalone verification, and real-browser sandbox integration test.

### Notes
- The 6,144-token context target and other hard runtime limits are unchanged.
- Sandbox CSP and iframe sandbox permissions are unchanged.
- Reasoning budgets bound model thinking but do not guarantee coding quality.
- No live GGUF inference benchmark is included; model behavior and latency still require testing on target hardware.
- The browser sandbox check verifies startup and runtime-error reporting, not feature completeness. It cannot interrupt synchronous JavaScript that blocks the browser thread.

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

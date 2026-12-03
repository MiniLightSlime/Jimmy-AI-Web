# Jimmy AI Web — Privacy Audit

**Reviewed:** 2026-12-03  
**Reviewed version:** Public static distribution v0.4.2  
**Scope:** The public repository's deployed HTML, JavaScript bundle, CSS, service worker, manifest, headers, and README. This is a source/distribution review, not a penetration test, live network capture, hosting-provider audit, or complete audit of every transitive dependency.

## Summary

No application-level analytics tracker, advertising script, chat-upload endpoint, or automatic diagnostics-upload path was identified in the reviewed public application bundle. The user-facing application is structured around local GGUF file selection and browser-side Wllama/WebAssembly inference.

**Overall application-code privacy risk: low, with hosting and dependency caveats.**

## Data handling observed

### Conversation and model data
- Conversation messages are held in the page's JavaScript runtime. The reviewed app does not write chat history to localStorage or send it to a Jimmy-operated inference API.
- Chat is cleared when the page is reloaded or closed.
- The model is selected through the browser file picker and passed to the local runtime. The app's user-facing flow says the model file is not uploaded.
- The app's service worker caches same-origin application assets. It does not intercept cross-origin requests or send conversation content.

### Browser settings
The application stores performance and generation preferences in browser localStorage. These include the selected resource profile, GPU preference, response tier, and sampling settings. These are local browser settings, not chat history.

### Diagnostics
- Startup/model-loading diagnostics are requested through a confirmation before collection; generation diagnostics have a separate opt-in confirmation in this version.
- Diagnostics are displayed locally and are not automatically transmitted.
- The categories described in the UI include browser capability checks, runtime configuration, relative timing, loading stages, sanitized error details, and generation timing/output-size measurements.
- The UI says diagnostics do not include conversation text, prompts, model contents, browser identity, or device identifiers. Runtime tuning does read browser-reported hardware hints such as logical CPU thread count and approximate device memory; derived runtime settings can appear in diagnostic output.
- Copying diagnostic output requires another confirmation. Users should still inspect the copied text before sharing it because sanitization cannot guarantee removal of every possible unusual error string.

### Network activity and third parties
- The application loads its static assets from the site origin.
- The visible model-download links lead to Hugging Face and GitHub Releases. Opening either provider can disclose ordinary request metadata such as the visitor's IP address, browser/network information, and requested model file to that provider.
- The static hosting provider can observe ordinary website request metadata. Hosting logs and provider retention are outside the application's control.
- The bundled Wllama library contains generic network-capable model-loading helpers and a CDN compatibility default. Jimmy's reviewed UI path selects a local File and configures the bundled same-origin WebAssembly compatibility asset. A browser network capture is still the right way to independently verify the absence of unexpected dependency requests in a running deployment.

## Checks performed

- Reviewed the deployed HTML and bundled JavaScript for analytics/tracking integrations and common outbound telemetry mechanisms.
- Checked for application use of sendBeacon, XMLHttpRequest, WebSocket, cookies, and direct analytics SDK references; none were identified in the reviewed app bundle.
- Reviewed localStorage use, diagnostic consent/copy flows, model selection, WebAssembly loading, and service-worker request handling.
- Confirmed that the service worker handles same-origin GET requests for app caching and does not implement a chat upload path.

## Recommendations and limitations

1. Keep the diagnostics disclosure adjacent to the opt-in control and continue listing every category collected.
2. Continue requiring user review before diagnostics are shared. Error sanitization is defense-in-depth, not a guarantee that arbitrary third-party error text is safe.
3. Keep the model-download links clearly labeled as external providers; users should understand that downloading a model contacts that provider.
4. For higher assurance, run a browser network capture on a clean profile during startup, model loading, and generation, and review all requests including those initiated by dependencies.
5. Pin GitHub Actions to immutable commit SHAs in a future supply-chain hardening pass. The reviewed workflow references major-version action tags; this is a maintenance/security hardening opportunity, not evidence of user-data exfiltration.

## Boundaries

This review does not establish what GitHub, Hugging Face, or any hosting provider retains in its server logs. It does not audit the browser, operating system, account security, model publisher, or every line of upstream Wllama/llama.cpp code. No live traffic interception was performed.
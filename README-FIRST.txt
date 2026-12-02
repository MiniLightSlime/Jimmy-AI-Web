JIMMY AI WEB v0.4.2 — GITHUB PAGES DEPLOYMENT

Publish the contents of this folder at the root of Jimmy-AI-Web main.
In the destination repository, open Settings > Pages and select
Deploy from a branch, branch main, folder /(root).
Relative asset paths support the project-site URL /Jimmy-AI-Web/.

GITHUB PAGES ISOLATION
GitHub Pages does not support custom response-header configuration
files. Jimmy's service worker adds COOP/COEP headers to controlled
navigation responses for SharedArrayBuffer and threaded WebAssembly
where supported. On first visit, allow the service worker to install
and reload once. If crossOriginIsolated remains false, Jimmy falls
back to one thread.

MODEL DOWNLOADS
The app offers two sources for each GGUF model:
- Hugging Face, the upstream source.
- The Jimmy AI Web GitHub Release mirror, an additional source.

The GitHub mirror release includes both model files, the LFM Open
License v1.0, and SHA-256 checksums:
https://github.com/MiniLightSlime/Jimmy-AI-Web/releases/tag/jimmy-models-v1

Download either model and select its GGUF file with the model picker.
The browser requires you to select the file; Jimmy cannot automatically
browse your Downloads folder. Model weights are not included in the app
and are never uploaded by Jimmy.

PRIVACY AND HOSTING
The app and WebAssembly runtime are public static files. Inference
and chat stay in the browser; conversations are not published here.

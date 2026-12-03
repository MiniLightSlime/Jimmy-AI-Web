JIMMY — GITHUB PAGES DEPLOYMENT

Publish the contents of this folder at the root of Jimmy-AI-Web main.
In the destination repository, open Settings > Pages and select
Deploy from a branch, branch main, folder /(root).

Relative asset paths support the project-site URL /Jimmy-AI-Web/.
GitHub Pages does not support custom response-header configuration
files. Jimmy's service worker adds COOP/COEP headers to controlled
navigation responses for SharedArrayBuffer and threaded WebAssembly
where supported. On first visit, allow the service worker to install
and reload once. If crossOriginIsolated remains false, Jimmy falls
back to one thread.

Download a supported GGUF model from the links in the app and select
it with the model picker. Model weights are not included. The model
file is never uploaded by Jimmy.

The app and WebAssembly runtime are public static files. Inference
and chat stay in the browser; no conversations are published here.

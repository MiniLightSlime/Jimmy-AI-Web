JIMMY — GITHUB PAGES DEPLOYMENT

This folder is the generated static site for MiniLightSlime/Jimmy-AI-Web.
The Build and publish Jimmy GitHub Pages site workflow synchronizes
these files to the repository root. GitHub Pages deploys main / (root).

GitHub Pages does not support custom response-header files. Jimmy's
service worker adds COOP/COEP headers to controlled navigation
responses for SharedArrayBuffer and threaded WebAssembly where
supported. On first visit, allow the service worker to install and
reload once. Gemma 4 12B requires at least two configured CPU threads;
Jimmy will explain if the browser or performance profile cannot provide
multi-threading. If crossOriginIsolated remains false, Jimmy uses one thread.

Model weights are separate GGUF downloads. Users select the model
through the browser's file picker; Jimmy does not upload it. Inference
and conversations stay in the browser. The selected download provider
receives ordinary request metadata such as IP address, request time,
and requested model; it does not receive conversations or local model
contents. Static hosts may log ordinary website request metadata.

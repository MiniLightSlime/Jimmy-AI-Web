import { readdir, readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { createHash } from "node:crypto";

const dist = path.resolve("dist");
const packageJson = JSON.parse(await readFile(path.resolve("package.json"), "utf8"));
const appVersion = process.env.JIMMY_APP_VERSION || packageJson.version;

async function walk(directory, prefix = "") {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const relative = prefix ? prefix + "/" + entry.name : entry.name;
    if (entry.isDirectory()) files.push(...await walk(path.join(directory, entry.name), relative));
    else if (entry.isFile()) files.push(relative);
  }
  return files;
}

const allFiles = await walk(dist);
const files = allFiles
  .filter(file => file !== "sw.js" && file !== "_headers" && !file.startsWith("models/"))
  .sort();

for (const required of ["index.html", "manifest.webmanifest", "jimmy-icon.svg", "jimmy-icon-192.png", "jimmy-icon-512.png",
  "wllama/wasm/wllama.wasm", "wllama-compat/wasm/wllama.wasm", "sandbox.html"]) {
  if (!files.includes(required)) throw new Error("PWA build is missing required file: " + required);
}

// Fingerprint file contents so code updates replace the previous cache without a version bump.
const buildHash = createHash("sha256");
for (const file of files) {
  buildHash.update(file);
  buildHash.update(await readFile(path.join(dist, file)));
}
const buildId = buildHash.digest("hex").slice(0, 10);
const cacheName = "jimmy-pwa-v" + appVersion + "-" + buildId;
const urls = ["./", ...files.map(file => "./" + file)];
const worker = `const CACHE_NAME = ${JSON.stringify(cacheName)};
const PRECACHE_URLS = ${JSON.stringify(urls, null, 2)};
const APP_SHELL_URL = new URL("./index.html", self.registration.scope).href;

function addIsolationHeaders(response) {
  if (!response || !response.ok) return response;
  const headers = new Headers(response.headers);
  headers.set("Cross-Origin-Opener-Policy", "same-origin");
  headers.set("Cross-Origin-Embedder-Policy", "require-corp");
  headers.set("Cross-Origin-Resource-Policy", "same-origin");
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers
  });
}

self.addEventListener("install", event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    await cache.addAll(PRECACHE_URLS);
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(key => key.startsWith("jimmy-pwa-") && key !== CACHE_NAME)
      .map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", event => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;

  if (request.mode === "navigate") {
    event.respondWith((async () => {
      const appRootPath = new URL("./", self.registration.scope).pathname;
      const appShellPath = new URL("./index.html", self.registration.scope).pathname;
      const isAppShell = url.pathname === appRootPath || url.pathname === appShellPath;
      try {
        const networkResponse = await fetch(request);
        if (networkResponse.ok) {
          const response = addIsolationHeaders(networkResponse);
          const cache = await caches.open(CACHE_NAME);
          await cache.put(request, response.clone());
          if (isAppShell) await cache.put(APP_SHELL_URL, response.clone());
          return response;
        }
      } catch {
        // The requested page is served from Cache Storage while offline.
      }
      const requestedPage = await caches.match(request, { ignoreSearch: true });
      if (requestedPage) return addIsolationHeaders(requestedPage);
      if (isAppShell) {
        const cachedShell = await caches.match(APP_SHELL_URL);
        if (cachedShell) return addIsolationHeaders(cachedShell);
      }
      return Response.error();
    })());
    return;
  }
  event.respondWith((async () => {
    const cached = await caches.match(request, { ignoreSearch: true });
    if (cached) return cached;
    try {
      const response = await fetch(request);
      if (response.ok) {
        const cache = await caches.open(CACHE_NAME);
        await cache.put(request, response.clone());
      }
      return response;
    } catch {
      return Response.error();
    }
  })());
});
`;

await writeFile(path.join(dist, "sw.js"), worker);
const workerInfo = await stat(path.join(dist, "sw.js"));
if (workerInfo.size < 1000) throw new Error("Generated service worker is unexpectedly small.");

const html = await readFile(path.join(dist, "index.html"), "utf8");
if (!html.includes('rel="manifest"') || !html.includes('id="model-picker"')) {
  throw new Error("Built app is missing its PWA manifest or local model picker.");
}
const applicationBundles = files.filter(file => /^assets\/index-.*\.js$/.test(file));
if (applicationBundles.length !== 1) {
  throw new Error("Built app must contain exactly one application JavaScript bundle.");
}
const applicationCode = await readFile(path.join(dist, applicationBundles[0]), "utf8");
if (!applicationCode.includes("JIMMY_WASM_DEFAULT") ||
    !applicationCode.includes("JIMMY_WASM_COMPAT") ||
    !html.includes("jimmy-icon.svg")) {
  throw new Error("Built app is missing its local WebAssembly configuration or Jimmy brand icon.");
}

console.log("GitHub Pages-compatible PWA site prepared.");
console.log("Precached files: " + files.length);
console.log("Service worker size: " + workerInfo.size + " bytes");
console.log("Model weights are intentionally excluded; users select a local GGUF file.");

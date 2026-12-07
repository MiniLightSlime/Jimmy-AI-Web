const CACHE_NAME = "jimmy-pwa-v0.4.9.patch11-drawer-centered";
const PRECACHE_URLS = [
  "./",
  "./assets/index-0g9UAnMK.css",
  "./assets/index-BlTP0mMd.js",
  "./index.html",
  "./jimmy-icon-192.png",
  "./jimmy-icon-512.png",
  "./jimmy-icon.svg",
  "./licenses/JIMMY-GPL-3.0.txt",
  "./licenses/K2-Horizon-Apache-2.0-LICENSE.txt",
  "./licenses/LFM-OPEN-LICENSE.txt",
  "./licenses/LLAMA-CPP-MIT-LICENSE.txt",
  "./licenses/OpenCoder-INF-License.txt",
  "./licenses/Qwen-Apache-2.0-LICENSE.txt",
  "./licenses/THIRD-PARTY-NOTICES.txt",
  "./licenses/WLLAMA-MIT-LICENSE.txt",
  "./manifest.webmanifest",
  "./wllama-compat/wasm/wllama.wasm",
  "./wllama/wasm/wllama.wasm"
];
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
      try {
        const networkResponse = await fetch(request);
        if (networkResponse.ok) {
          const response = addIsolationHeaders(networkResponse);
          const cache = await caches.open(CACHE_NAME);
          await cache.put(APP_SHELL_URL, response.clone());
          return response;
        }
      } catch {
        // The app shell is available from Cache Storage after installation.
      }
      const cached = await caches.match(APP_SHELL_URL);
      return cached ? addIsolationHeaders(cached) : Response.error();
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

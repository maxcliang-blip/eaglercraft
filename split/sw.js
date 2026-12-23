// Eaglercraft 26.2 service worker — caches binary payloads for offline play
const CACHE_NAME = "eaglercraft-26.2-v1";
const RUNTIME_CACHE = "eaglercraft-26.2-runtime-v1";

// Files to pre-cache on install
const PRECACHE_URLS = [
  "/split/",
  "/split/index.html",
  "/split/loader.js",
  "/split/mods.js",
  "/split/mods/game-api.js",
  "/split/mods/lua-vm-loader.js",
  "/split/code-block-8-rest.js",
  "/split/code-block-9.js",
  "/split/code-block-10.js",
  "/split/code-block-11.js",
  "/split/code-block-12.js",
  "/split/code-block-13.js",
  "/split/code-block-14.js",
  "/split/style-1.css",
  "/split/bin/decoder.wasm",
  "/split/bin/eag-inline-wasm-br.wasm.part.aa",
  "/split/bin/eag-inline-wasm-br.wasm.part.ab",
  "/split/bin/eag-inline-mesh-wasm-br.wasm",
  "/split/bin/eag-inline-server-wasm-br.wasm",
  "/split/bin/eag-inline-terrain-wasm-br.wasm",
  "/split/bin/eag-inline-assets-br.wasm",
  "/split/bin/sounds.epk"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      return Promise.allSettled(
        PRECACHE_URLS.map((url) => {
          return fetch(url).then((response) => {
            if (response.ok) {
              return cache.put(url, response);
            }
          }).catch((err) => {
            console.log("[sw] precache failed for " + url + ":", err);
          });
        })
      );
    })
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) => {
      return Promise.all(
        keys.filter((key) => key !== CACHE_NAME && key !== RUNTIME_CACHE)
          .map((key) => caches.delete(key))
      );
    })
  );
  self.clients.claim();
});

function safeCachePut(cache, request, response) {
  try {
    var cloned = response.clone();
    cache.put(request, cloned).catch(function () {});
  } catch (e) {
    // Clone failed — skip caching
  }
}

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);

  // Serve precached bin/ files from cache, falling back to network
  if (url.pathname.startsWith("/bin/")) {
    event.respondWith(
      caches.open(CACHE_NAME).then((cache) => {
        return cache.match(event.request).then((cached) => {
          if (cached) return cached;
          return fetch(event.request).then((response) => {
            if (response.ok) {
              safeCachePut(cache, event.request, response);
            }
            return response;
          });
        });
      });
    );
    return;
  }

  // For everything else: network first, cache fallback
  event.respondWith(
    fetch(event.request).then((response) => {
      if (response.ok && event.request.method === "GET") {
        caches.open(RUNTIME_CACHE).then((cache) => {
          safeCachePut(cache, event.request, response);
        });
      }
      return response;
    }).catch(() => {
      return caches.match(event.request);
    });
  });
});

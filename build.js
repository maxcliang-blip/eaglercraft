#!/usr/bin/env node
/**
 * Eaglercraft 26.2 Split Build Tool
 *
 * Reads eaglercraft-26.2.html and produces a split build:
 *   split/                    - output directory
 *   split/index.html          - main HTML (references external files)
 *   split/loader.js           - async payload preloader
 *   split/sw.js               - service worker for offline caching
 *   split/style-1.css         - extracted CSS
 *   split/code-block-*.js     - extracted JS code blocks
 *   split/bin/*.br            - base64-decoded Brotli binaries
 *   split/bin/sounds.epk      - raw sounds binary (lazy-loaded)
 *
 * Usage: node build.js [source.html] [outputDir]
 */

const fs = require("fs");
const path = require("path");
const zlib = require("zlib");

const SRC = process.argv[2] || "/Users/max/coding-projects/eaglercraft/eaglercraft-26.2.html";
const OUT = process.argv[3] || "/Users/max/coding-projects/eaglercraft/split";

function log(msg) {
  console.log(`[build] ${msg}`);
}

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

// ── 1. Parse the original HTML ──────────────────────────────────────────

const text = fs.readFileSync(SRC, "utf8");
const lines = text.split("\n");

// Find inline data blob sections (<script type="application/octet-stream" id="...")
const blobSections = [];
let i = 0;
while (i < lines.length) {
  const m = lines[i].match(/<script\b([^>]*)>/);
  if (m) {
    const attrs = m[1];
    const idMatch = attrs.match(/id\s*=\s*["']([^"']+)["']/);
    const typeMatch = attrs.match(/type\s*=\s*["']([^"']+)["']/);
    const dataSizeMatch = attrs.match(/data-size\s*=\s*["'](\d+)["']/);
    const dataRawSizeMatch = attrs.match(/data-raw-size\s*=\s*["'](\d+)["']/);
    const id = idMatch ? idMatch[1] : null;
    const type = typeMatch ? typeMatch[1] : null;
    const dataSize = dataSizeMatch ? Number(dataSizeMatch[1]) : 0;
    const dataRawSize = dataRawSizeMatch ? Number(dataRawSizeMatch[1]) : 0;

    const isDataBlob = type === "application/octet-stream" || (id && id.startsWith("eag-inline-"));
    if (isDataBlob && id) {
      let j = i + 1;
      while (j < lines.length && !lines[j].match(/<\/script>/)) j++;
      if (j < lines.length) {
        const contentLines = lines.slice(i + 1, j);
        const content = contentLines.join("\n");
        blobSections.push({ id, type, dataSize, dataRawSize, start: i, end: j, content });
        i = j + 1;
        continue;
      }
    }
  }
  i++;
}

log(`Found ${blobSections.length} inline data blobs`);

// ── 2. Decode blobs to binary ───────────────────────────────────────────

const BIN_DIR = path.join(OUT, "bin");
ensureDir(BIN_DIR);

// Clean bin directory
for (const f of fs.readdirSync(BIN_DIR)) {
  fs.unlinkSync(path.join(BIN_DIR, f));
}

const blobInfo = []; // { id, fileName, dataSize, dataRawSize, isBrotli }

for (const b of blobSections) {
  const b64 = b.content.trim();
  const compressed = Buffer.from(b64, "base64");

  let isBrotli = b.dataRawSize !== undefined && b.dataRawSize > 0;
  let raw;
  if (isBrotli) {
    // Decompress Brotli at build time so the browser gets raw Wasm bytes
    raw = zlib.brotliDecompressSync(compressed);
  } else {
    raw = compressed;
  }

  // Verify size
  const expectedSize = isBrotli ? b.dataRawSize : b.dataSize;
  if (raw.length !== expectedSize) {
    throw new Error(`SIZE MISMATCH ${b.id}: expected ${expectedSize}, got ${raw.length}`);
  }

  const fileName = b.id === "eag-inline-sounds" ? "sounds.epk"
    : b.id === "eag-inline-decoder" ? "decoder.wasm"
    : b.id + ".wasm";
  const outFile = path.join(BIN_DIR, fileName);
  fs.writeFileSync(outFile, raw);

  blobInfo.push({
    id: b.id,
    fileName,
    dataSize: b.dataSize,
    dataRawSize: b.dataRawSize,
    isBrotli
  });

  log(`${b.id}: ${b64.length.toLocaleString()} chars → ${raw.length.toLocaleString()} bytes (${isBrotli ? "brotli" : "raw"})`);
}

const totalB64 = blobSections.reduce((sum, b) => sum + b.content.trim().length, 0);
const totalBin = blobInfo.reduce((sum, b) => {
  const raw = fs.readFileSync(path.join(BIN_DIR, b.fileName));
  return sum + raw.length;
}, 0);

log(`\nTotal base64 text: ${totalB64.toLocaleString()} bytes`);
log(`Total binary:      ${totalBin.toLocaleString()} bytes`);
log(`Savings vs base64: ${((1 - totalBin / totalB64) * 100).toFixed(1)}%`);

// ── 3. Generate loader.js ───────────────────────────────────────────────

const payloadIds = {
  "assets.epk": "eag-inline-assets-br",
  "sounds.epk": "eag-inline-sounds"
};

const outFileFor = {};
for (const b of blobInfo) {
  outFileFor[b.id] = b.fileName;
}

const eagerIds = blobInfo.filter(b => b.id !== "eag-inline-sounds").map(b => b.id);

const loaderSrc = `(function () {
  "use strict";

  // Binary payloads pre-decoded from base64 at build time.
  // Wasm/assets are Brotli-compressed binary (.br); sounds is raw binary.
  var payloadIds = ${JSON.stringify(payloadIds, null, 2)};

  var payloadMeta = Object.create(null);
  var payloadBin = Object.create(null);   // id -> Uint8Array (binary)
  var payloadPending = Object.create(null); // id -> Promise<Uint8Array> (lazy load)

  window.__eaglerInlinePayloadMeta = payloadMeta;
  window.__eaglerInlinePayloadBin = payloadBin;

  // Known sizes from the original inline script tags
${blobInfo.map(b => `  payloadMeta["${b.id}"] = { dataSize: ${b.dataSize}${b.dataRawSize ? `, dataRawSize: ${b.dataRawSize}` : ""}};`).join("\n")}

  var outFileFor = ${JSON.stringify(outFileFor, null, 2)};

  // Eagerly load all payloads except sounds (lazy) — asynchronously via fetch.
  // code-block-8.js awaits window.__eaglerPayloadsReady before accessing payloads.
  var pending = ${eagerIds.length};
  window.__eaglerPayloadsReady = new Promise(function (resolve) {
    function check() {
      if (--pending === 0) resolve();
    }
    ${JSON.stringify(eagerIds)}.forEach(function (id) {
      fetch("bin/" + outFileFor[id]).then(function (response) {
        if (!response.ok) throw new Error("HTTP " + response.status + " for " + id);
        return response.arrayBuffer();
      }).then(function (ab) {
        payloadBin[id] = new Uint8Array(ab);
        check();
      }).catch(function (err) {
        console.error("[eaglercraft] failed to load inline payload " + id + ":", err);
        check();
      });
    });
  });

  // Lazy-load a payload on demand (used for sounds.epk)
  function loadPayloadAsync(id) {
    if (payloadBin[id]) return Promise.resolve(payloadBin[id]);
    if (payloadPending[id]) return payloadPending[id];
    var outFile = id === "eag-inline-sounds" ? "sounds.epk" : null;
    if (!outFile) return Promise.reject(new Error("unknown lazy payload: " + id));
    payloadPending[id] = fetch("bin/" + outFile).then(function (response) {
      if (!response.ok) throw new Error("HTTP " + response.status + " for " + id);
      return response.arrayBuffer();
    }).then(function (ab) {
      payloadBin[id] = new Uint8Array(ab);
      return payloadBin[id];
    });
    return payloadPending[id];
  }

  window.__eaglerLoadPayloadAsync = loadPayloadAsync;
})();
`;

fs.writeFileSync(path.join(OUT, "loader.js"), loaderSrc);
log("Wrote loader.js");

// ── 4. Generate service worker ──────────────────────────────────────────

const precacheUrls = [
  "/split/", "/split/index.html", "/split/loader.js", "/split/mods.js",
  "/split/mods/game-api.js", "/split/mods/lua-vm-loader.js",
  "/split/code-block-8-rest.js", "/split/code-block-9.js", "/split/code-block-10.js",
  "/split/code-block-11.js", "/split/code-block-12.js", "/split/code-block-13.js", "/split/code-block-14.js",
  "/split/style-1.css"
];
for (const b of blobInfo) {
  if (b.fileName === "eag-inline-wasm-br.wasm") continue; // split into chunks below
  precacheUrls.push("/split/bin/" + b.fileName);
}
precacheUrls.push("/split/bin/eag-inline-wasm-br.wasm.part.aa");
precacheUrls.push("/split/bin/eag-inline-wasm-br.wasm.part.ab");
// sounds.epk is lazy-loaded, not precached

const swSrc = `// Eaglercraft 26.2 service worker — caches binary payloads for offline play
const CACHE_NAME = "eaglercraft-26.2-v1";
const RUNTIME_CACHE = "eaglercraft-26.2-runtime-v1";

// Files to pre-cache on install
const PRECACHE_URLS = ${JSON.stringify(precacheUrls, null, 2)};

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
  if (url.pathname.startsWith("/split/bin/")) {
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
`;

fs.writeFileSync(path.join(OUT, "sw.js"), swSrc);
log("Wrote sw.js");

// ── 5. Generate index.html ──────────────────────────────────────────────

const htmlSrc = `<!-- Eaglercraft 26.2 - split build (generated by build.js)
   Binary payloads loaded from bin/ via loader.js (sounds lazy-loaded).
   Code blocks and CSS in external .js/.css files.
   Service worker caches assets for offline play.
-->
<!DOCTYPE html>
<html style="width:100%;height:100%;background-color:black;">
<head>
	<meta charset="utf-8">

	<link rel="preconnect" href="https://maxcliang-blip.github.io">
	<link rel="dns-prefetch" href="https://maxcliang-blip.github.io">

	<link rel="preload" href="bin/decoder.wasm" as="fetch" crossorigin="anonymous">
	<link rel="preload" href="bin/eag-inline-wasm-br.wasm.part.aa" as="fetch" crossorigin="anonymous">
	<link rel="preload" href="bin/eag-inline-wasm-br.wasm.part.ab" as="fetch" crossorigin="anonymous">
	<link rel="preload" href="bin/eag-inline-mesh-wasm-br.wasm" as="fetch" crossorigin="anonymous">
	<link rel="preload" href="bin/eag-inline-server-wasm-br.wasm" as="fetch" crossorigin="anonymous">
	<link rel="preload" href="bin/eag-inline-terrain-wasm-br.wasm" as="fetch" crossorigin="anonymous">
	<link rel="preload" href="bin/eag-inline-assets-br.wasm" as="fetch" crossorigin="anonymous">

	<script src="loader.js"></script>
	<script src="payload-loader.js"></script>
	<script src="mods.js"></script>
	<script src="mods/game-api.js"></script>
	<script src="mods/lua-vm-loader.js"></script>
	<script src="code-block-8-rest.js"></script>
	<link rel="icon" type="image/png" href="data:image/png;base64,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" />
	<link rel="stylesheet" href="style-1.css">
	<script src="code-block-9.js"></script>
	<script src="code-block-10.js"></script>
	<script src="code-block-11.js"></script>
	<script src="code-block-12.js"></script>
	<script src="code-block-13.js"></script>
	<script type="module" src="code-block-14.js"></script>
	<!-- Service worker caches small assets for faster repeat loads -->
	<script>
	if ("serviceWorker" in navigator) {
	  navigator.serviceWorker.register("./sw.js").catch(function (e) {
	    console.log("Service worker registration failed:", e);
	  });
	}
	</script>
	<!-- Mod HUD render loop (only runs when mods enabled) -->
	<script>
	(function modRenderLoop() {
	  if (window.__eaglerModsEnabled && typeof window.__eaglerModRender === "function") {
	    window.__eaglerModRender();
	  }
	  requestAnimationFrame(modRenderLoop);
	})();
	</script>
	<!-- Mods toggle button script -->
	<script>
	(function () {
	  document.addEventListener("DOMContentLoaded", function () {
	    var btn = document.getElementById("eagler-mod-toggle");
	    var txt = document.getElementById("eagler-mod-toggle-text");
	    if (!btn || !txt) return;
	    var enabled = window.__eaglerModsEnabled === true;
	    function setEnabled(e) {
	      enabled = e;
	      window.__eaglerModsEnabled = enabled;
	      if (window.eaglerLua) window.eaglerLua.enabled = enabled;
	      txt.textContent = enabled ? "ON" : "OFF";
	      btn.style.borderColor = enabled ? "#0f0" : "#f00";
	      btn.style.background = enabled ? "#030" : "#300";
	      console.log("[Lua Mods] " + (enabled ? "ENABLED" : "DISABLED"));
	      if (enabled && typeof window.__eaglerModRender === "function") {
	        window.__eaglerModRender();
	      }
	    }
	    txt.textContent = enabled ? "ON" : "OFF";
	    btn.style.borderColor = enabled ? "#0f0" : "#f00";
	    btn.style.background = enabled ? "#030" : "#300";
	    btn.onclick = function () { setEnabled(!enabled); };
	    window.addEventListener("keydown", function (e) {
	      if (e.key === "F1" || e.key === "~") {
	        setEnabled(!enabled);
	      }
	    });
	  }
	})();
	</script>
	</script>
</head>
<body style="position:fixed;inset:0;margin:0;width:100%;height:100%;min-width:0;min-height:0;overflow:hidden;background-color:black;">
	<!-- Mods toggle button (top-right corner) -->
	<div id="eagler-mod-toggle" style="position:fixed;top:10px;right:10px;z-index:2147483647;padding:10px 16px;background:#222;color:#fff;border:3px solid #f00;border-radius:8px;font-family:sans-serif;font-size:16px;font-weight:bold;cursor:pointer;user-select:none;pointer-events:auto;box-shadow:0 4px 12px rgba(0,0,0,1);">
		<span id="eagler-mod-toggle-text" style="font-weight:bold;">MODS: OFF</span>
	</div>
	<div id="loading_screen" style="margin:0px;position:fixed;top:0;left:0;right:0;bottom:0;z-index:2147483646;background-color:white;display:flex;align-items:center;justify-content:center;user-select:none;-webkit-user-select:none;">
		<div style="text-align:center;">
			<div id="loading_progress_text">Loading Eaglercraft 26.2…</div>
			<div id="loading_progress_bar" style="margin-top:12px;width:300px;height:20px;background:#ddd;border-radius:10px;overflow:hidden;">
				<div id="loading_progress_fill" style="width:0%;height:100%;background:#4caf50;transition:width 0.2s;"></div>
			</div>
		</div>
	</div>
	<div id="game_frame" style="position:fixed;inset:0;margin:0;width:100%;height:100%;min-width:0;min-height:0;overflow:hidden;background-color:black;"></div>
	<div id="rotate_device" role="status" aria-live="polite">
		<div class="phone" aria-hidden="true"></div>
		<div><strong>Rotate your device</strong>Eaglercraft requires landscape mode on phones.</div>
	</div>
	<script>
	// Loading progress indicator
	(function () {
	  var textEl = document.getElementById("loading_progress_text");
	  var barEl = document.getElementById("loading_progress_fill");
	  var screenEl = document.getElementById("loading_screen");

	  var totalEager = ${eagerIds.length};
	  var loadedEager = 0;

	  function update() {
	    loadedEager++;
	    var pct = Math.round((loadedEager / totalEager) * 100);
	    if (textEl) textEl.textContent = "Loading Eaglercraft 26.2… (" + pct + "%)";
	    if (barEl) barEl.style.width = pct + "%";
	    if (loadedEager >= totalEager && screenEl) {
	      setTimeout(function () { screenEl.style.display = "none"; }, 500);
	    }
	  }

	  // Hook into loader progress — hide when all eager payloads are ready
	  var origReady = window.__eaglerPayloadsReady;
	  window.__eaglerPayloadsReady = new Promise(function (resolve) {
	    origReady.then(function () {
	      if (screenEl) {
	        setTimeout(function () { screenEl.style.display = "none"; }, 400);
	      }
	      resolve();
	    });
	  });
	})();
	</script>
</body>
</html>
`;

fs.writeFileSync(path.join(OUT, "index.html"), htmlSrc);
log("Wrote index.html");

// ── Done ────────────────────────────────────────────────────────────────

log("\nBuild complete! Output in " + OUT);
log("Run: cd " + OUT + " && python3 -m http.server 8000");
log("Open: http://localhost:8000/index.html");

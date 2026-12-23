/**
 * payload-loader.js — Async payload infrastructure for Eaglercraft 26.2 split build.
 *
 * Waits for loader.js to finish fetching binaries, then sets up payload lookup,
 * the Brotli decoder module, and the server-worker asset bootstrap text.
 * All cross-module values are exposed on window.
 */
(async function () {
  "use strict";

  // ── Payload binary lookup ─────────────────────────────────────────────
  function payloadBin(id) {
    var b = window.__eaglerInlinePayloadBin[id];
    if (!b) throw new Error("inline payload not loaded: " + id);
    return b;
  }
  window.payloadBin = payloadBin;

  // Payload metadata lookup (data-size / data-raw-size)
  function payloadMeta(id) {
    var m = window.__eaglerInlinePayloadMeta[id];
    if (!m) throw new Error("inline payload not loaded: " + id);
    return m;
  }
  window.payloadMeta = payloadMeta;

  var inlinePayloadPrefix = "eagler-inline-payload://";
  window.inlinePayloadPrefix = inlinePayloadPrefix;

  var payloadIds = {
    "assets.epk": "eag-inline-assets-br",
    "sounds.epk": "eag-inline-sounds"
  };
  window.payloadIds = payloadIds;

  var inlinePayloadCache = Object.create(null);
  var inlinePayloadCacheBytes = 0;
  window.inlinePayloadCache = inlinePayloadCache;
  window.inlinePayloadCacheBytes = inlinePayloadCacheBytes;

  function decodePayload(id) {
    return payloadBin(id);
  }
  window.decodePayload = decodePayload;

  function decodePayloadAsync(id) {
    if (inlinePayloadCache[id]) return inlinePayloadCache[id];
    var loadPromise = payloadBin[id]
      ? Promise.resolve(payloadBin[id])
      : window.__eaglerLoadPayloadAsync(id);
    inlinePayloadCache[id] = loadPromise.then(function (bytes) {
      delete inlinePayloadCache[id];
      return bytes.buffer;
    }, function (error) {
      delete inlinePayloadCache[id];
      throw error;
    });
    return inlinePayloadCache[id];
  }
  window.decodePayloadAsync = decodePayloadAsync;

  // ── Compatibility stub (defined BEFORE await so code-block-14.js can call it) ──
  window.__eagPrepareInlineAssets = function () {};

  // ── Intercept wasm fetches ──
  // code-block-14.js fetches "classes.wasm?v=..." but we serve raw Wasm from bin/.
  // Override window.__eaglerWasmUrl to point to an external host (e.g. GitHub Releases)
  // if GitHub Pages LFS serving doesn't work for large Wasm files.
  // Override window.__eaglerCorsProxy with a CORS proxy URL (e.g. "https://api.allorigins.win/raw?url=")
  // if the external host doesn't send Access-Control-Allow-Origin headers.
  var wasmUrl = (typeof window.__eaglerWasmUrl === "string" && window.__eaglerWasmUrl)
    ? window.__eaglerWasmUrl
    : "bin/eag-inline-wasm-br.wasm";
  var corsProxy = (typeof window.__eaglerCorsProxy === "string" && window.__eaglerCorsProxy)
    ? window.__eaglerCorsProxy
    : "";

  function fetchWasm(url, init) {
    var fetchUrl = corsProxy ? corsProxy + encodeURIComponent(url) : url;
    return originalFetch(fetchUrl, init).then(function (resp) {
      if (!resp.ok) {
        throw new Error("Wasm fetch failed: HTTP " + resp.status + " for " + url +
          ". If using GitHub Pages, the file may be served as an LFS pointer. " +
          "Host the Wasm externally (e.g. GitHub Releases) and set window.__eaglerWasmUrl before payload-loader.js loads.");
      }
      // Detect LFS pointer content (starts with "version https://git-lfs")
      const ct = resp.headers.get("content-type") || "";
      if (ct.indexOf("text") !== -1 || ct.indexOf("html") !== -1) {
        return resp.text().then(function (text) {
          if (text.indexOf("version https://git-lfs") === 0) {
            throw new Error("Wasm fetch returned an LFS pointer file instead of the binary. " +
              "GitHub Pages is not serving the LFS object correctly. " +
              "Host the Wasm externally (e.g. GitHub Releases) and set window.__eaglerWasmUrl before payload-loader.js loads.");
          }
          throw new Error("Wasm fetch returned unexpected content type: " + ct);
        });
      }
      return new Response(resp.body, {
        status: resp.status,
        statusText: resp.statusText,
        headers: { "Content-Type": "application/wasm" }
      });
    });
  }

  const originalFetch = window.fetch.bind(window);
  window.fetch = async function (input, init) {
    const url = typeof input === "string" ? input : String(input);
    if (url.indexOf("classes.wasm") !== -1 || url.indexOf("classes-jspi.wasm") !== -1 || url.indexOf("classes-lite.wasm") !== -1) {
      return fetchWasm(wasmUrl, init);
    }
    if (url.indexOf("assets.epk") !== -1) {
      const epkPath = "bin/eag-inline-assets-br.wasm";
      const resp = await originalFetch(epkPath, init);
      if (!resp.ok) {
        throw new Error("Assets fetch failed: HTTP " + resp.status + " for " + epkPath);
      }
      return new Response(resp.body, {
        status: resp.status,
        statusText: resp.statusText,
        headers: { "Content-Type": "application/octet-stream" }
      });
    }
    return originalFetch(input, init);
  };

  // ── Wait for binaries, then set up decoder ────────────────────────────
  await window.__eaglerPayloadsReady;

  var decoderBin = payloadBin("eag-inline-decoder");
  var decoderModule = new WebAssembly.Module(decoderBin);
  window.decoderBin = decoderBin;
  window.decoderModule = decoderModule;

  var reusablePayloads = { "eag-inline-server-wasm-br": true, "eag-inline-terrain-wasm-br": true };
  window.reusablePayloads = reusablePayloads;

  var retainedPayloads = Object.create(null);
  window.retainedPayloads = retainedPayloads;

  var assetsBin = payloadBin("eag-inline-assets-br");
  window.assetsBin = assetsBin;

})();

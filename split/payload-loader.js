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
  // Wasm is split into chunks (part.aa, part.ab) to stay under GitHub's 100 MB limit.
  var wasmChunks = [
    "bin/eag-inline-wasm-br.wasm.part.aa",
    "bin/eag-inline-wasm-br.wasm.part.ab"
  ];

  function fetchWasmChunks(init) {
    var buffers = [];
    var index = 0;
    function next() {
      if (index >= wasmChunks.length) {
        var total = 0;
        for (var i = 0; i < buffers.length; i++) total += buffers[i].byteLength;
        var combined = new Uint8Array(total);
        var off = 0;
        for (var i = 0; i < buffers.length; i++) {
          combined.set(new Uint8Array(buffers[i]), off);
          off += buffers[i].byteLength;
        }
        return new Response(combined, {
          status: 200,
          statusText: "OK",
          headers: { "Content-Type": "application/wasm" }
        });
      }
      return originalFetch(wasmChunks[index], init).then(function (resp) {
        if (!resp.ok) {
          throw new Error("Wasm chunk fetch failed: HTTP " + resp.status + " for " + wasmChunks[index]);
        }
        return resp.arrayBuffer();
      }).then(function (ab) {
        buffers.push(ab);
        index++;
        return next();
      });
    }
    return next();
  }

  const originalFetch = window.fetch.bind(window);
  window.fetch = async function (input, init) {
    const url = typeof input === "string" ? input : String(input);
    if (url.indexOf("classes.wasm") !== -1 || url.indexOf("classes-jspi.wasm") !== -1 || url.indexOf("classes-lite.wasm") !== -1) {
      return fetchWasmChunks(init);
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
    if (url.indexOf("sounds-boot.epk") !== -1 || url.indexOf("sounds.epk") !== -1) {
      const soundsPath = "bin/sounds.epk";
      const resp = await originalFetch(soundsPath, init);
      if (!resp.ok) {
        throw new Error("Sounds fetch failed: HTTP " + resp.status + " for " + soundsPath);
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

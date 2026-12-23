(function () {
  "use strict";

  // Binary payloads pre-decoded from base64 at build time.
  // Wasm/assets are Brotli-compressed binary (.br); sounds is raw binary.
  var payloadIds = {
  "assets.epk": "eag-inline-assets-br",
  "sounds.epk": "eag-inline-sounds"
};

  var payloadMeta = Object.create(null);
  var payloadBin = Object.create(null);   // id -> Uint8Array (binary)
  var payloadPending = Object.create(null); // id -> Promise<Uint8Array> (lazy load)

  window.__eaglerInlinePayloadMeta = payloadMeta;
  window.__eaglerInlinePayloadBin = payloadBin;

  // Known sizes from the original inline script tags
  payloadMeta["eag-inline-decoder"] = { dataSize: 208439};
  payloadMeta["eag-inline-wasm-br"] = { dataSize: 15429533, dataRawSize: 110698069};
  payloadMeta["eag-inline-mesh-wasm-br"] = { dataSize: 2002538, dataRawSize: 15394164};
  payloadMeta["eag-inline-server-wasm-br"] = { dataSize: 7636728, dataRawSize: 42097571};
  payloadMeta["eag-inline-terrain-wasm-br"] = { dataSize: 331859, dataRawSize: 2793774};
  payloadMeta["eag-inline-assets-br"] = { dataSize: 5987706, dataRawSize: 15589048};
  payloadMeta["eag-inline-sounds"] = { dataSize: 25921893};

  var outFileFor = {
  "eag-inline-decoder": "decoder.wasm",
  "eag-inline-wasm-br": "eag-inline-wasm-br.wasm",
  "eag-inline-mesh-wasm-br": "eag-inline-mesh-wasm-br.wasm",
  "eag-inline-server-wasm-br": "eag-inline-server-wasm-br.wasm",
  "eag-inline-terrain-wasm-br": "eag-inline-terrain-wasm-br.wasm",
  "eag-inline-assets-br": "eag-inline-assets-br.wasm",
  "eag-inline-sounds": "sounds.epk"
  };

  // Files split into chunks to stay under GitHub's 100 MB file limit.
  var chunkedFiles = {
  "eag-inline-wasm-br": [
    "eag-inline-wasm-br.wasm.part.aa",
    "eag-inline-wasm-br.wasm.part.ab"
  ]
  };

  function fetchFile(url) {
    return fetch(url).then(function (response) {
      if (!response.ok) throw new Error("HTTP " + response.status + " for " + url);
      return response.arrayBuffer();
    });
  }

  function fetchChunks(id) {
    var chunks = chunkedFiles[id];
    var buffers = [];
    var index = 0;
    function next() {
      if (index >= chunks.length) {
        var total = 0;
        for (var i = 0; i < buffers.length; i++) total += buffers[i].byteLength;
        var combined = new Uint8Array(total);
        var off = 0;
        for (var i = 0; i < buffers.length; i++) {
          combined.set(new Uint8Array(buffers[i]), off);
          off += buffers[i].byteLength;
        }
        return combined;
      }
      return fetchFile("bin/" + chunks[index]).then(function (ab) {
        buffers.push(ab);
        index++;
        return next();
      });
    }
    return next();
  }

  // Eagerly load all payloads except sounds (lazy) — asynchronously via fetch.
  // code-block-8.js awaits window.__eaglerPayloadsReady before accessing payloads.
  var pending = 6;
  window.__eaglerPayloadsReady = new Promise(function (resolve) {
    function check() {
      if (--pending === 0) resolve();
    }
    ["eag-inline-decoder","eag-inline-wasm-br","eag-inline-mesh-wasm-br","eag-inline-server-wasm-br","eag-inline-terrain-wasm-br","eag-inline-assets-br"].forEach(function (id) {
      var loadPromise = chunkedFiles[id] ? fetchChunks(id) : fetchFile("bin/" + outFileFor[id]);
      loadPromise.then(function (ab) {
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

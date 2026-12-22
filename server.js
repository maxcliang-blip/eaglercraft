const http = require("http");
const fs = require("fs");
const path = require("path");
const zlib = require("zlib");

const dir = "/Users/max/coding-projects/eaglercraft/split";
const port = 8767;

const mimeTypes = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".css": "text/css",
  ".wasm": "application/wasm",
  ".br": "application/octet-stream",
  ".epk": "application/octet-stream",
  ".sw.js": "application/javascript",
  ".lua": "text/plain",
  ".json": "application/json",
};

const compressible = /\.(html|js|css|txt|json|svg|lua)$/;
const cacheable = /^\/(bin|code-block|style|loader|payload-loader|code-block-8-rest|mods)\//;

// Pre-compress text assets at startup for production-grade serving
const compressedCache = new Map();

function preCompress(filePath, data) {
  const ext = path.extname(filePath);
  if (!compressible.test(ext)) return;
  try {
    const gz = zlib.gzipSync(data, { level: 9 });
    compressedCache.set(filePath + ".gz", gz);
    try {
      const br = zlib.brotliCompressSync(data, { level: 11 });
      compressedCache.set(filePath + ".br", br);
    } catch (e) {}
  } catch (e) {}
}

function getCompressed(filePath, acceptEncoding) {
  const ext = path.extname(filePath);
  if (!compressible.test(ext)) return null;

  const ae = acceptEncoding || "";
  const wantsBr = ae.includes("br");
  const wantsGz = ae.includes("gzip");

  if (wantsBr && compressedCache.has(filePath + ".br")) {
    return { data: compressedCache.get(filePath + ".br"), encoding: "br" };
  }
  if (wantsGz && compressedCache.has(filePath + ".gz")) {
    return { data: compressedCache.get(filePath + ".gz"), encoding: "gzip" };
  }
  return null;
}

// Pre-load and pre-compress all text assets
function preloadAssets(dirPath) {
  const entries = fs.readdirSync(dirPath, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      preloadAssets(fullPath);
    } else {
      const ext = path.extname(entry.name);
      if (compressible.test(ext)) {
        try {
          const data = fs.readFileSync(fullPath);
          preCompress(fullPath, data);
        } catch (e) {}
      }
    }
  }
}

preloadAssets(dir);

const server = http.createServer((req, res) => {
  let urlPath = req.url.split("?")[0].split("#")[0];

  // Direct routes for assets that the game fetches by name (bypassing fetch interceptor cache issues)
  if (urlPath === "/assets.epk") {
    const filePath = path.join(dir, "bin", "eag-inline-assets-br.wasm");
    fs.readFile(filePath, (err, data) => {
      if (err) {
        res.writeHead(404);
        res.end("Not found: " + req.url);
        return;
      }
      res.writeHead(200, { "Content-Type": "application/octet-stream" });
      res.end(data);
    });
    return;
  }
  if (urlPath === "/classes.wasm" || urlPath === "/classes-jspi.wasm" || urlPath === "/classes-lite.wasm") {
    const filePath = path.join(dir, "bin", "eag-inline-wasm-br.wasm");
    fs.readFile(filePath, (err, data) => {
      if (err) {
        res.writeHead(404);
        res.end("Not found: " + req.url);
        return;
      }
      res.writeHead(200, { "Content-Type": "application/wasm" });
      res.end(data);
    });
    return;
  }
  if (urlPath === "/sounds-boot.epk" || urlPath === "/sounds.epk") {
    const filePath = path.join(dir, "bin", "sounds.epk");
    fs.readFile(filePath, (err, data) => {
      if (err) {
        res.writeHead(404);
        res.end("Not found: " + req.url);
        return;
      }
      res.writeHead(200, { "Content-Type": "application/octet-stream" });
      res.end(data);
    });
    return;
  }
  if (urlPath === "/mods.json") {
    const filePath = path.join(dir, "mods", "mods.json");
    fs.readFile(filePath, (err, data) => {
      if (err) {
        res.writeHead(404);
        res.end("Not found: " + req.url);
        return;
      }
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(data);
    });
    return;
  }

  let filePath = path.join(dir, req.url === "/" ? "/index.html" : req.url);
  const ext = path.extname(filePath);
  const contentType = mimeTypes[ext] || "application/octet-stream";
  const acceptEncoding = req.headers["accept-encoding"] || "";

  fs.readFile(filePath, (err, data) => {
    if (err) {
      res.writeHead(404);
      res.end("Not found: " + req.url);
      return;
    }

    const headers = { "Content-Type": contentType };

    // Try to serve compressed version for text assets
    const compressed = getCompressed(filePath, acceptEncoding);
    if (compressed) {
      data = compressed.data;
      headers["Content-Encoding"] = compressed.encoding;
      headers["Vary"] = "Accept-Encoding";
    }

    // Cache static assets aggressively
    if (cacheable.test(req.url) || ext === ".html") {
      headers["Cache-Control"] = "public, max-age=31536000, immutable";
    }

    res.writeHead(200, headers);
    res.end(data);
  });
});

server.listen(port, () => {
  console.log("Server running at http://localhost:" + port);
  console.log("Pre-compressed assets: " + compressedCache.size);
});

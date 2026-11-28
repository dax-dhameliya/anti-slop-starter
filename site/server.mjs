// Local dev server — run with: node site/server.mjs
// Serves site/ at http://localhost:3000 with auto-refresh on file change

import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dir = path.join(path.dirname(fileURLToPath(import.meta.url)));
const PORT = 3000;

const MIME = {
  ".html": "text/html",
  ".js":   "application/javascript",
  ".mjs":  "application/javascript",
  ".css":  "text/css",
  ".json": "application/json",
  ".svg":  "image/svg+xml",
  ".png":  "image/png",
  ".ico":  "image/x-icon",
};

const server = http.createServer((req, res) => {
  let url = req.url === "/" ? "/index.html" : req.url;
  // strip query strings
  url = url.split("?")[0];
  const file = path.join(__dir, url);

  if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    res.writeHead(404); res.end("Not found");
    return;
  }

  const ext = path.extname(file);
  const mime = MIME[ext] ?? "application/octet-stream";
  res.writeHead(200, { "Content-Type": mime });
  fs.createReadStream(file).pipe(res);
});

server.listen(PORT, () => {
  console.log(`\n🚀 Dev server running at http://localhost:${PORT}`);
  console.log(`   Serving: ${__dir}`);
  console.log(`   Press Ctrl+C to stop\n`);
});

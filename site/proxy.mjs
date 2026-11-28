/**
 * proxy.mjs — Simple Claude API proxy server for browser apps
 * Run with: node site/proxy.mjs
 * Then call /api/claude from your frontend
 *
 * Why needed: Claude API doesn't allow direct browser calls (CORS).
 * Gemini does — use ai.js directly in the browser for Gemini.
 */

import http from "node:http";
import { readFileSync, existsSync } from "node:fs";

// Load .env if it exists
const envPath = new URL("../.env", import.meta.url).pathname.replace(/^\/([A-Z]:)/, "$1");
if (existsSync(envPath)) {
  for (const line of readFileSync(envPath, "utf8").split("\n")) {
    const [k, ...v] = line.split("=");
    if (k && !k.startsWith("#") && v.length) process.env[k.trim()] = v.join("=").trim();
  }
}

const PORT = 3001;
const CLAUDE_API = "https://api.anthropic.com/v1/messages";

http.createServer(async (req, res) => {
  // CORS headers for local dev
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, x-api-key");
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");

  if (req.method === "OPTIONS") { res.writeHead(200); res.end(); return; }

  if (req.method === "POST" && req.url === "/api/claude") {
    let body = "";
    req.on("data", c => body += c);
    req.on("end", async () => {
      try {
        const apiKey = process.env.ANTHROPIC_API_KEY ?? "";
        if (!apiKey) throw new Error("ANTHROPIC_API_KEY not set in .env");

        const upstream = await fetch(CLAUDE_API, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-api-key": apiKey,
            "anthropic-version": "2023-06-01",
          },
          body,
        });

        const data = await upstream.json();
        res.writeHead(upstream.status, { "Content-Type": "application/json" });
        res.end(JSON.stringify(data));
      } catch (e) {
        res.writeHead(500, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: e.message }));
      }
    });
    return;
  }

  res.writeHead(404); res.end("Not found");
}).listen(PORT, () => {
  console.log(`\n🤖 Claude proxy running at http://localhost:${PORT}/api/claude`);
  console.log(`   Set ANTHROPIC_API_KEY in .env to use Claude API\n`);
});

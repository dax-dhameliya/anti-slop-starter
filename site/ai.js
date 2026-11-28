/**
 * ai.js — Simple AI API helper
 *
 * Supports Gemini (Google) and Claude (Anthropic).
 * API keys go in your .env or as window.ENV_* variables.
 *
 * Usage:
 *   import { ask, askGemini, askClaude } from "./ai.js";
 *
 *   const reply = await ask("Summarise this grant for a bakery owner");
 *   console.log(reply);
 */

// ── Gemini ──────────────────────────────────────────────────────────────────

/**
 * Call Gemini (Google AI).
 * @param {string} prompt
 * @param {object} opts
 * @param {string} [opts.apiKey]   - defaults to window.GEMINI_API_KEY
 * @param {string} [opts.model]    - defaults to "gemini-2.0-flash"
 * @param {string} [opts.system]   - optional system instruction
 * @returns {Promise<string>}
 */
export async function askGemini(prompt, { apiKey, model = "gemini-2.0-flash", system } = {}) {
  const key = apiKey ?? window.GEMINI_API_KEY ?? "";
  if (!key) throw new Error("GEMINI_API_KEY is not set. Set window.GEMINI_API_KEY before calling askGemini().");

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${key}`;

  const body = {
    contents: [{ role: "user", parts: [{ text: prompt }] }],
    ...(system ? { systemInstruction: { parts: [{ text: system }] } } : {}),
    generationConfig: { temperature: 0.3, maxOutputTokens: 2048 },
  };

  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const err = await res.text();
    throw new Error(`Gemini API error ${res.status}: ${err}`);
  }

  const data = await res.json();
  return data.candidates?.[0]?.content?.parts?.[0]?.text ?? "";
}

// ── Claude ───────────────────────────────────────────────────────────────────

/**
 * Call Claude (Anthropic).
 * @param {string} prompt
 * @param {object} opts
 * @param {string} [opts.apiKey]  - defaults to window.ANTHROPIC_API_KEY
 * @param {string} [opts.model]   - defaults to "claude-sonnet-4-5"
 * @param {string} [opts.system]  - optional system instruction
 * @returns {Promise<string>}
 *
 * NOTE: Claude's API does not support direct browser calls (no CORS).
 * You need a backend proxy. See site/proxy-example.mjs for a simple Node proxy.
 */
export async function askClaude(prompt, { apiKey, model = "claude-sonnet-4-5", system, proxyUrl } = {}) {
  const url = proxyUrl ?? "/api/claude"; // point to your proxy
  const key = apiKey ?? window.ANTHROPIC_API_KEY ?? "";

  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-api-key": key },
    body: JSON.stringify({
      model,
      max_tokens: 2048,
      system: system ?? "You are a helpful business assistant.",
      messages: [{ role: "user", content: prompt }],
    }),
  });

  if (!res.ok) {
    const err = await res.text();
    throw new Error(`Claude API error ${res.status}: ${err}`);
  }

  const data = await res.json();
  return data.content?.[0]?.text ?? "";
}

// ── Default (Gemini) ─────────────────────────────────────────────────────────

/**
 * ask() — calls Gemini by default.
 * Set window.GEMINI_API_KEY before calling.
 */
export const ask = askGemini;

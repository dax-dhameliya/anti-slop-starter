/**
 * utils.js — Common helpers for quick hackathon UI building
 *
 * Usage:
 *   import { $, $$, show, hide, setText, setHTML, loading, euro, percent } from "./utils.js";
 */

// ── DOM shortcuts ────────────────────────────────────────────────────────────

/** Get one element by CSS selector */
export const $ = (sel, root = document) => root.querySelector(sel);

/** Get all elements by CSS selector */
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

/** Get element by id */
export const byId = (id) => document.getElementById(id);

/** Show an element (removes hidden) */
export const show = (el) => { if (el) el.hidden = false; };

/** Hide an element (sets hidden) */
export const hide = (el) => { if (el) el.hidden = true; };

/** Toggle hidden */
export const toggle = (el) => { if (el) el.hidden = !el.hidden; };

/** Set text content safely */
export const setText = (el, text) => { if (el) el.textContent = text; };

/** Set HTML content */
export const setHTML = (el, html) => { if (el) el.innerHTML = html; };

/** Add a CSS class */
export const addClass = (el, cls) => el?.classList.add(cls);

/** Remove a CSS class */
export const removeClass = (el, cls) => el?.classList.remove(cls);

// ── State helpers ────────────────────────────────────────────────────────────

/**
 * Show a loading spinner on a button while async work runs.
 * Restores original text when done.
 *
 * @example
 *   btn.addEventListener("click", () => loading(btn, fetchGrants()));
 */
export async function loading(btn, promise) {
  const original = btn.textContent;
  btn.disabled = true;
  btn.textContent = "Working…";
  try {
    return await promise;
  } finally {
    btn.disabled = false;
    btn.textContent = original;
  }
}

/**
 * Render a simple list of items into a container element.
 * Each item = { title, body, badge?, color? }
 */
export function renderCards(container, items) {
  container.innerHTML = items.map(({ title, body, badge, color = "#1f5c4a" }) => `
    <div style="border:1px solid #d9d4c7;border-radius:8px;padding:1rem;margin-bottom:0.75rem">
      ${badge ? `<span style="background:${color};color:#fff;font-size:0.75rem;padding:0.2rem 0.5rem;border-radius:4px;margin-bottom:0.5rem;display:inline-block">${badge}</span>` : ""}
      <h3 style="margin:0.25rem 0 0.5rem;font-size:1rem">${title}</h3>
      <p style="margin:0;opacity:0.8;font-size:0.9rem">${body}</p>
    </div>
  `).join("");
}

// ── Formatters ───────────────────────────────────────────────────────────────

/** Format a number as Euro (German locale) */
export const euro = new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR" });

/** Format a number as percentage */
export const percent = new Intl.NumberFormat("de-DE", { style: "percent", maximumFractionDigits: 1 });

/** Format a number with thousands separators */
export const number = new Intl.NumberFormat("de-DE");

// ── Fetch helpers ────────────────────────────────────────────────────────────

/**
 * POST JSON to a URL and return parsed JSON.
 * @example const data = await postJSON("/api/grants", { sector: "tech" });
 */
export async function postJSON(url, body) {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
  return res.json();
}

/**
 * GET JSON from a URL.
 * @example const grants = await getJSON("/data/grants.json");
 */
export async function getJSON(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
  return res.json();
}

// ── Form helpers ─────────────────────────────────────────────────────────────

/**
 * Read all named inputs/selects from a form into a plain object.
 * @example const data = formData($("form"));
 */
export function formData(formEl) {
  const fd = new FormData(formEl);
  const obj = {};
  for (const [k, v] of fd.entries()) obj[k] = v;
  return obj;
}

// ── Error display ─────────────────────────────────────────────────────────────

/**
 * Show an error message in an element and auto-hide after ms.
 */
export function showError(el, message, ms = 5000) {
  if (!el) return;
  el.textContent = message;
  el.hidden = false;
  setTimeout(() => { el.hidden = true; }, ms);
}

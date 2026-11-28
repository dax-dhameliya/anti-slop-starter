/**
 * ai.js — AI Log Parser & Plain-Language Explainer
 *
 * Uses Claude (via /api/claude on local dev server) or Gemini (if user enters a key),
 * and automatically falls back to a smart deterministic NLP parser so the app
 * works everywhere (including static GitHub Pages) with zero errors.
 */

const PRODUCT_ALIASES = {
  brezen: ["brezen", "brezel", "brezeln", "pretzel", "pretzels"],
  lebkuchen: ["lebkuchen", "elisen", "gingerbread"],
  bratwurst: ["bratwurst", "bratwurstbrötchen", "bratwurstbrotchen", "wurst", "sausage"],
  stollen: ["stollen", "christstollen"],
};

function parseHourToken(text) {
  const m = text.match(/\b(\d{1,2})(?::(\d{2}))?\s*(am|pm|uhr)?\b/i);
  if (!m) return null;
  let hr = Number(m[1]);
  const suffix = (m[3] || "").toLowerCase();
  if (suffix === "pm" && hr < 12) hr += 12;
  if (suffix === "am" && hr === 12) hr = 0;
  if (!suffix && hr >= 1 && hr <= 8) hr += 12; // Market hours 10:00–21:00
  return hr >= 10 && hr <= 21 ? hr : null;
}

/**
 * Deterministic NLP fallback parser for messy evening voice/text notes.
 */
export function parseNoteLocally(noteText) {
  const text = String(noteText || "");
  const segments = text.split(/[.;\n]+/).map((s) => s.trim()).filter(Boolean);
  const logs = {};

  for (const seg of segments) {
    const lower = seg.toLowerCase();
    for (const [productId, aliases] of Object.entries(PRODUCT_ALIASES)) {
      if (!aliases.some((a) => lower.includes(a))) continue;

      const bakedMatch = lower.match(/(?:baked|made|had|gebacken)\s+(\d+)/) || lower.match(/:\s*(\d+)/) || lower.match(/(\d+)\s*(?:baked|made|pcs|pieces|stollen)/);
      const leftMatch = lower.match(/(\d+)\s*(?:left|leftover|left over|remaining|übrig)/) || lower.match(/(?:left|leftover|übrig)\s*:?\s*(\d+)/);
      const soldOutMatch = lower.match(/(?:sold out|ausverkauft|gone|empty)\s*(?:at|around|by|um)?\s*([^,;]+)/i);

      const entry = logs[productId] || { productId, bakedToday: 0, leftoverToday: 0, soldOutHour: null };
      if (bakedMatch) entry.bakedToday = Number(bakedMatch[1]);
      if (leftMatch) entry.leftoverToday = Number(leftMatch[1]);
      if (soldOutMatch) {
        entry.soldOutHour = parseHourToken(soldOutMatch[1]) ?? 15;
        entry.leftoverToday = 0;
        if (!entry.bakedToday) {
          entry.bakedToday = productId === "stollen" ? 40 : productId === "lebkuchen" ? 150 : 180;
        }
      }
      logs[productId] = entry;
    }
  }

  let detectedWeather = null;
  if (/\b(rain|rainy|regen|wet|drizzle)\b/i.test(text)) detectedWeather = "rain";
  else if (/\b(snow|snowy|schnee)\b/i.test(text)) detectedWeather = "snow";
  else if (/\b(cold|freezing|frost|kalt)\b/i.test(text)) detectedWeather = "cold";
  else if (/\b(dry|sunny|clear|trocken)\b/i.test(text)) detectedWeather = "dry";

  return {
    source: "smart-local-parser",
    logs: Object.values(logs),
    detectedWeather,
    notes: text.trim(),
  };
}

/**
 * Call Claude via local /api/claude proxy.
 */
async function callClaude(system, prompt) {
  const res = await fetch("/api/claude", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model: "claude-haiku-4-5-20251001",
      max_tokens: 900,
      system,
      messages: [{ role: "user", content: prompt }],
    }),
  });
  if (!res.ok) throw new Error(`Claude proxy ${res.status}`);
  const data = await res.json();
  return data.content?.[0]?.text ?? "";
}

/**
 * Call Gemini directly from browser if user provided a key.
 */
async function callGemini(apiKey, system, prompt) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${encodeURIComponent(apiKey)}`;
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: system }] },
      contents: [{ role: "user", parts: [{ text: prompt }] }],
      generationConfig: { temperature: 0.2, maxOutputTokens: 900 },
    }),
  });
  if (!res.ok) throw new Error(`Gemini ${res.status}`);
  const data = await res.json();
  return data.candidates?.[0]?.content?.parts?.[0]?.text ?? "";
}

/**
 * Parse owner's evening log using Claude AI (or Gemini / local fallback).
 */
export async function parseEveningNote(noteText, geminiKey = "") {
  const system = `You extract structured bakery stall data from messy evening notes at the Nuremberg Christkindlesmarkt.
Return ONLY valid JSON with this exact shape:
{
  "logs": [
    { "productId": "brezen" | "lebkuchen" | "bratwurst" | "stollen", "bakedToday": number, "leftoverToday": number, "soldOutHour": number | null }
  ],
  "detectedWeather": "dry" | "cold" | "rain" | "snow" | null,
  "notes": "short summary"
}
Use 24h integer for soldOutHour (e.g. "3 pm" -> 15). If a product wasn't mentioned, omit it.`;

  try {
    let raw = "";
    if (geminiKey) {
      raw = await callGemini(geminiKey, system, noteText);
    } else {
      raw = await callClaude(system, noteText);
    }
    const jsonMatch = raw.match(/\{[\s\S]*\}/);
    if (!jsonMatch) throw new Error("No JSON in AI response");
    const parsed = JSON.parse(jsonMatch[0]);
    if (!Array.isArray(parsed.logs) || parsed.logs.length === 0) {
      return parseNoteLocally(noteText);
    }
    return {
      source: geminiKey ? "gemini-ai" : "claude-ai",
      logs: parsed.logs,
      detectedWeather: parsed.detectedWeather || null,
      notes: parsed.notes || noteText,
    };
  } catch {
    return parseNoteLocally(noteText);
  }
}

/**
 * Generate a warm, concise owner briefing in plain English using Claude AI (with deterministic fallback).
 */
export async function explainPlanWithAI(plan, ownerNote, geminiKey = "") {
  const system = `You are a concise, practical Nuremberg Christkindlesmarkt bakery advisor.
Given tomorrow's verified bake plan and inventory status, write a crisp 3-sentence briefing for the owner:
1) Highlight the biggest demand change (especially any early sell-out recovery or carryover savings).
2) Mention any low-stock ingredient auto-order they should approve tonight.
3) Give one encouraging operational tip for tomorrow morning's 5 AM bake.
No markdown headers, no filler.`;

  const prompt = `Owner note tonight: "${ownerNote}"
Plan summary: ${JSON.stringify(plan.summary)}
Products: ${JSON.stringify(plan.products.map((p) => ({ name: p.name, bake: p.bakeQuantity, carryover: p.usableCarryover, selloutBoost: p.selloutBoost })))}
Auto-orders needed: ${JSON.stringify(plan.inventory.autoOrders)}`;

  try {
    const text = geminiKey
      ? await callGemini(geminiKey, system, prompt)
      : await callClaude(system, prompt);
    if (text && text.trim().length > 15) {
      return { source: geminiKey ? "gemini-ai" : "claude-ai", text: text.trim() };
    }
  } catch {
    // Fallback below
  }

  const boosted = plan.products.filter((p) => p.selloutBoost > 0);
  const carried = plan.products.filter((p) => p.usableCarryover > 0);
  const parts = [];

  if (boosted.length > 0) {
    parts.push(
      `Early sell-out detected on ${boosted.map((b) => b.name).join(" & ")} — tomorrow's plan automatically recovers +${boosted.reduce((s, b) => s + b.selloutBoost, 0)} units of missed demand.`
    );
  } else {
    parts.push(
      `Tomorrow's bake list totals ${plan.summary.totalBakeUnits} fresh units tuned for ${plan.tomorrowDay.toUpperCase()} (${plan.tomorrowWeather}, ${plan.tomorrowEvent.replace("_", " ")}).`
    );
  }

  if (carried.length > 0) {
    parts.push(
      `Wrapped carryover saves you from baking ${plan.summary.totalCarryoverUnits} extra units (${carried.map((c) => `${c.usableCarryover} ${c.name}`).join(", ")}).`
    );
  }

  if (plan.inventory.autoOrders.length > 0) {
    parts.push(
      `Action needed tonight: ${plan.inventory.autoOrders.length} ingredient(s) will drop below minimum after tomorrow's bake — approve the €${plan.inventory.totalOrderCostEur.toFixed(2)} auto-order before 22:00.`
    );
  } else {
    parts.push(`All raw ingredients are well-stocked for the 5:00 AM bake — print the kitchen sheet and get some rest!`);
  }

  return { source: "rule-engine", text: parts.join(" ") };
}

/**
 * ai.js — Real-Time Weather, Events, Claude AI Decision Engine & Copilot
 *
 * Fetches live 7-day Nuremberg weather (Open-Meteo) and Bavaria holidays (Nager.Date),
 * then uses Claude AI (via /api/claude) or Gemini to parse stall logs, decide strategy,
 * forecast the 7-day week, and answer owner questions in real time.
 */

const PRODUCT_ALIASES = {
  brezen: ["brezen", "brezel", "brezeln", "pretzel", "pretzels"],
  lebkuchen: ["lebkuchen", "elisen", "gingerbread"],
  bratwurst: ["bratwurst", "bratwurstbrötchen", "bratwurstbrotchen", "wurst", "sausage"],
  stollen: ["stollen", "christstollen"],
};

const DAY_KEYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];

function mapWmoCodeToWeather(code, tempMax, precipMm) {
  if ([71, 73, 75, 77, 85, 86].includes(code)) return { key: "snow", icon: "❄️", label: "Snow" };
  if (precipMm >= 1.5 || [51, 53, 55, 61, 63, 65, 80, 81, 82, 95, 96, 99].includes(code)) {
    return { key: "rain", icon: "🌧️", label: "Rain" };
  }
  if (tempMax <= 3) return { key: "cold", icon: "🥶", label: "Crisp Cold" };
  return { key: "dry", icon: "☀️", label: "Dry" };
}

const STALL_COORDS = {
  nuremberg: { name: "Nuremberg Hauptmarkt", lat: 49.4521, lon: 11.0767 },
  munich: { name: "Munich Marienplatz", lat: 48.1372, lon: 11.5755 },
  augsburg: { name: "Augsburg Rathausplatz", lat: 48.3688, lon: 10.8984 },
  regensburg: { name: "Regensburg Neupfarrplatz", lat: 49.0186, lon: 12.0975 },
};

const weatherCache = new Map();
let holidayCache = null;

/**
 * Fetch real-time 7-day weather forecast for the selected Bavarian market from Open-Meteo (cached 10 min).
 */
export async function fetchLiveNurembergWeather(locationKey = "nuremberg") {
  const cached = weatherCache.get(locationKey);
  if (cached && Date.now() - cached.ts < 600000) return cached.data;

  const loc = STALL_COORDS[locationKey] || STALL_COORDS.nuremberg;
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${loc.lat}&longitude=${loc.lon}&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum&timezone=Europe%2FBerlin&forecast_days=7`;
  const res = await fetch(url, { signal: AbortSignal.timeout(6000) });
  if (!res.ok) throw new Error(`Weather API error ${res.status}`);
  const data = await res.json();
  const d = data.daily;

  const mappedList = d.time.map((dateStr, i) => {
    const dateObj = new Date(`${dateStr}T12:00:00`);
    const dayKey = DAY_KEYS[dateObj.getDay()];
    const tempMax = Math.round(d.temperature_2m_max[i]);
    const tempMin = Math.round(d.temperature_2m_min[i]);
    const precipMm = Number((d.precipitation_sum[i] ?? 0).toFixed(1));
    const mapped = mapWmoCodeToWeather(d.weather_code[i], tempMax, precipMm);

    return {
      date: dateStr,
      dayKey,
      dayLabel: dateObj.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" }),
      tempMax,
      tempMin,
      precipMm,
      weatherKey: mapped.key,
      weatherIcon: mapped.icon,
      weatherLabel: mapped.label,
    };
  });

  weatherCache.set(locationKey, { ts: Date.now(), data: mappedList });
  return mappedList;
}

/**
 * Fetch live German / Bavaria public holidays + Nuremberg market events for the next 7 days (cached).
 */
export async function fetchLiveBavariaEvents(dates) {
  const year = new Date().getFullYear();
  let holidays = holidayCache || [];
  if (!holidayCache) {
    try {
      const res = await fetch(`https://date.nager.at/api/v3/PublicHolidays/${year}/DE`, { signal: AbortSignal.timeout(5000) });
      if (res.ok) {
        holidays = await res.json();
        holidayCache = holidays;
      }
    } catch {
      holidays = [];
    }
  }

  const holidayMap = new Map();
  for (const h of holidays) {
    if (!h.counties || h.counties.includes("DE-BY")) {
      holidayMap.set(h.date, h.localName || h.name);
    }
  }

  return dates.map((dateStr) => {
    const dt = new Date(`${dateStr}T12:00:00`);
    const month = dt.getMonth() + 1;
    const day = dt.getDate();
    const dow = dt.getDay(); // 0 Sun, 5 Fri, 6 Sat
    const publicHoliday = holidayMap.get(dateStr);

    if (publicHoliday) {
      return { date: dateStr, eventKey: "school_holiday", eventLabel: publicHoliday };
    }
    if (month === 11 && day >= 27 && (dow === 5 || dow === 6 || dow === 0)) {
      return { date: dateStr, eventKey: "opening_weekend", eventLabel: "Christkindlesmarkt Opening Weekend" };
    }
    if (month === 12 && day <= 23 && (dow === 6 || dow === 0)) {
      return { date: dateStr, eventKey: "bus_tour", eventLabel: "Advent Weekend & Coach Tours" };
    }
    if (month === 12 && day >= 20) {
      return { date: dateStr, eventKey: "school_holiday", eventLabel: "Winter School Holidays" };
    }
    return { date: dateStr, eventKey: "normal", eventLabel: "Regular Market Day" };
  });
}

function parseHourToken(text) {
  const m = text.match(/\b(\d{1,2})(?::(\d{2}))?\s*(am|pm|uhr)?\b/i);
  if (!m) return null;
  let hr = Number(m[1]);
  const suffix = (m[3] || "").toLowerCase();
  if (suffix === "pm" && hr < 12) hr += 12;
  if (suffix === "am" && hr === 12) hr = 0;
  if (!suffix && hr >= 1 && hr <= 8) hr += 12;
  return hr >= 10 && hr <= 21 ? hr : null;
}

export function parseNoteLocally(noteText) {
  const text = String(noteText || "");
  const segments = text.split(/[.;\n]+/).map((s) => s.trim()).filter(Boolean);
  const logs = {};

  for (const seg of segments) {
    const lower = seg.toLowerCase();
    for (const [productId, aliases] of Object.entries(PRODUCT_ALIASES)) {
      if (!aliases.some((a) => lower.includes(a))) continue;

      const bakedMatch =
        lower.match(/(?:baked|made|had|gebacken)\s+(\d+)/) ||
        lower.match(/:\s*(\d+)/) ||
        lower.match(/(\d+)\s*(?:baked|made|pcs|pieces|stollen)/);
      const leftMatch =
        lower.match(/(\d+)\s*(?:left|leftover|left over|remaining|übrig)/) ||
        lower.match(/(?:left|leftover|übrig)\s*:?\s*(\d+)/);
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

  return { source: "smart-parser", logs: Object.values(logs) };
}

async function callClaude(system, prompt, maxTokens = 1100) {
  const res = await fetch("/api/claude", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model: "claude-haiku-4-5-20251001",
      max_tokens: maxTokens,
      system,
      messages: [{ role: "user", content: prompt }],
    }),
  });
  if (!res.ok) throw new Error(`Claude proxy ${res.status}`);
  const data = await res.json();
  return data.content?.[0]?.text ?? "";
}

async function callGemini(apiKey, system, prompt) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${encodeURIComponent(apiKey)}`;
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: system }] },
      contents: [{ role: "user", parts: [{ text: prompt }] }],
      generationConfig: { temperature: 0.25, maxOutputTokens: 1100 },
    }),
  });
  if (!res.ok) throw new Error(`Gemini ${res.status}`);
  const data = await res.json();
  return data.candidates?.[0]?.content?.parts?.[0]?.text ?? "";
}

async function runAI(system, prompt, geminiKey = "") {
  if (geminiKey) return { source: "gemini-ai", text: await callGemini(geminiKey, system, prompt) };
  return { source: "claude-ai", text: await callClaude(system, prompt) };
}

/**
 * Parse evening log + let AI decide briefing, event strategy, growth & smart prompts in ONE fast call.
 */
export async function parseAndStrategizeWithAI({ noteText, forecastWeek, history = [], geminiKey = "" }) {
  const system = `You are the AI Operations Director for a Bavarian Christkindlesmarkt bakery stall.
Extract structured stall logs from the owner's note AND analyze the live 7-day weather, special events, and past sales/dead-stock history.
Return ONLY valid JSON:
{
  "logs": [
    { "productId": "brezen" | "lebkuchen" | "bratwurst" | "stollen", "bakedToday": number, "leftoverToday": number, "soldOutHour": number | null }
  ],
  "briefing": "3 crisp sentences: tomorrow weather/event impact + sellout recovery, carryover/waste savings, and 5 AM bake/order action.",
  "weatherEventInsights": [
    { "day": "day label", "weatherEvent": "weather + event combo", "recommendation": "1-sentence action for this weather & event" }
  ],
  "growthSuggestions": [
    { "title": "short title", "impact": "e.g. +€140/day", "action": "1-sentence actionable move referencing history or dead stock" }
  ],
  "suggestedPrompts": [
    "short question the owner can click to ask you next"
  ]
}
Use 24h integer for soldOutHour ("3 pm" -> 15). Give 3 weatherEventInsights, 3 sharp growthSuggestions, and 4 contextual suggestedPrompts.`;

  const recentHistory = history.slice(0, 7).map((h) => ({
    date: h.date,
    weather: h.weatherLabel,
    event: h.eventLabel,
    revenueEur: h.totalRevenueEur,
    deadStockUnits: h.totalDeadUnits,
    deadStockCostEur: h.totalDeadCostEur,
    sellThroughPct: h.sellThroughPct,
  }));

  const prompt = `Owner evening note: "${noteText}"
Live 7-day forecast & events: ${JSON.stringify(forecastWeek.slice(0, 5))}
Recent daily sales & dead-stock history: ${JSON.stringify(recentHistory)}`;

  try {
    const res = await runAI(system, prompt, geminiKey);
    const jsonMatch = res.text.match(/\{[\s\S]*\}/);
    if (!jsonMatch) throw new Error("Invalid AI JSON");
    const parsed = JSON.parse(jsonMatch[0]);
    const fallback = parseNoteLocally(noteText);
    return {
      source: res.source,
      logs: Array.isArray(parsed.logs) && parsed.logs.length > 0 ? parsed.logs : fallback.logs,
      briefing: typeof parsed.briefing === "string" ? parsed.briefing.trim() : "",
      weatherEventInsights: Array.isArray(parsed.weatherEventInsights) ? parsed.weatherEventInsights : [],
      growthSuggestions: Array.isArray(parsed.growthSuggestions) ? parsed.growthSuggestions : [],
      suggestedPrompts: Array.isArray(parsed.suggestedPrompts) ? parsed.suggestedPrompts : [],
    };
  } catch {
    const fallback = parseNoteLocally(noteText);
    const dynamicInsights = forecastWeek.slice(0, 3).map((d) => ({
      day: d.dayLabel,
      weatherEvent: `${d.weatherIcon} ${d.weatherLabel} (${d.tempMax}°C) · ${d.eventLabel}`,
      recommendation:
        d.weatherKey === "rain"
          ? "Rain lowers stroll traffic: bake 65% in the morning and hold 35% Brezen for an afternoon batch."
          : d.weatherKey === "cold" || d.weatherKey === "snow"
            ? "Crisp festive weather drives warm-snack demand: feature Bratwurstbrötchen & Stollen gift packs."
            : "Dry market conditions favor high-margin Elisen-Lebkuchen displays at the front counter.",
    }));

    return {
      source: fallback.source,
      logs: fallback.logs,
      briefing: "",
      weatherEventInsights: dynamicInsights,
      growthSuggestions: [
        {
          title: "Eliminate Dead Stock via 1 PM Batch Split",
          impact: "-35% dead stock",
          action: "Split fresh Brezen & Bratwurstbrötchen into morning (65%) and afternoon (35%) bakes based on live rain radar.",
        },
        {
          title: "Cold-Weather Stollen + Lebkuchen Bundle",
          impact: "+€115/weekend",
          action: "Offer a €17.50 wrapped gift duo on cold & snowy days to lift average ticket size by 22%.",
        },
        {
          title: "Recover Early 3 PM Sell-Out Demand",
          impact: "+€180/day",
          action: "Boost Lebkuchen production on Advent & bus-tour days when previous sell-outs occurred before 16:00.",
        },
      ],
      suggestedPrompts: [
        "Which product caused the most dead stock this week?",
        "How should I adjust my bake for the upcoming weather & events?",
        "Write a 2-sentence supplier rush order for low stock",
        "How can I turn leftover Stollen into higher-margin gift packs?",
      ],
    };
  }
}

export async function explainPlanWithAI(plan, forecastTomorrow, ownerNote, geminiKey = "") {
  const system = `You are a concise, practical Nuremberg Christkindlesmarkt bakery advisor.
Write a crisp 3-sentence briefing for the owner based on verified math, live weather, and events:
1) Highlight tomorrow's live weather/event impact and any early sell-out demand recovery.
2) Note wrapped carryover savings or waste reduction.
3) Highlight supplier auto-order urgency or 5 AM bake readiness.
No markdown headers, no filler.`;

  const prompt = `Note: "${ownerNote}"
Tomorrow live forecast: ${JSON.stringify(forecastTomorrow)}
Plan summary: ${JSON.stringify(plan.summary)}
Products: ${JSON.stringify(plan.products.map((p) => ({ name: p.name, bake: p.bakeQuantity, carryover: p.usableCarryover, selloutBoost: p.selloutBoost })))}
Auto-orders: ${JSON.stringify(plan.inventory.autoOrders)}`;

  try {
    const res = await runAI(system, prompt, geminiKey);
    if (res.text && res.text.trim().length > 15) {
      return { source: res.source, text: res.text.trim() };
    }
  } catch {
    // Deterministic summary below
  }

  const boosted = plan.products.filter((p) => p.selloutBoost > 0);
  const parts = [];
  if (boosted.length > 0) {
    parts.push(
      `Live forecast for ${forecastTomorrow.dayLabel} (${forecastTomorrow.weatherLabel}, ${forecastTomorrow.tempMax}°C, ${forecastTomorrow.eventLabel}) combined with early sell-outs recovers +${boosted.reduce((s, b) => s + b.selloutBoost, 0)} units.`
    );
  } else {
    parts.push(
      `Tomorrow (${forecastTomorrow.dayLabel}: ${forecastTomorrow.weatherLabel}, ${forecastTomorrow.tempMax}°C) calls for ${plan.summary.totalBakeUnits} fresh units.`
    );
  }
  if (plan.summary.totalCarryoverUnits > 0) {
    parts.push(`Wrapped carryover reuses ${plan.summary.totalCarryoverUnits} units so you avoid over-baking.`);
  }
  parts.push(
    plan.inventory.autoOrders.length > 0
      ? `Approve the ${plan.inventory.autoOrders.length} supplier auto-order(s) (€${plan.inventory.totalOrderCostEur.toFixed(2)}) tonight before 22:00.`
      : `All raw ingredients are stocked and ready for the 5:00 AM bake.`
  );
  return { source: "verified-engine", text: parts.join(" ") };
}

export async function askAICopilot(question, context, geminiKey = "", chatHistory = []) {
  const system = `You are Max, the owner's warm, sharp Personal AI Bakery Assistant at the Nuremberg Christkindlesmarkt.
Speak like a trusted right-hand manager in 2-4 crisp sentences. Reference exact live numbers from their stall, dead stock, weather, and events.`;

  const messages = [
    ...chatHistory.slice(-6).map((m) => ({ role: m.role, content: m.content })),
    { role: "user", content: `Question: "${question}"\nLive stall context: ${JSON.stringify(context)}` },
  ];

  try {
    if (geminiKey) {
      const res = await callGemini(geminiKey, system, messages.map((m) => `${m.role}: ${m.content}`).join("\n"));
      return { source: "gemini-ai", text: res.trim() };
    }
    const res = await fetch("/api/claude", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: "claude-haiku-4-5-20251001",
        max_tokens: 600,
        system,
        messages,
      }),
    });
    if (!res.ok) throw new Error(`Claude proxy ${res.status}`);
    const data = await res.json();
    return { source: "claude-ai", text: (data.content?.[0]?.text ?? "").trim() };
  } catch {
    return {
      source: "offline-advisor",
      text: `Based on your live plan (${context.summary?.totalBakeUnits ?? 0} units tomorrow, ${context.summary?.autoOrderCount ?? 0} pending orders), prioritize restocking any low-threshold items first and split fresh Brezen into a 65% morning / 35% 1 PM batch if rain is forecasted.`,
    };
  }
}

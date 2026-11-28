import { buildBakePlan, DEFAULT_INVENTORY, PRODUCTS } from "./planner.js";
import {
  fetchLiveNurembergWeather,
  fetchLiveBavariaEvents,
  parseAndStrategizeWithAI,
  explainPlanWithAI,
  askAICopilot,
} from "./ai.js";
import { byId, show, hide, setText, euro } from "./utils.js";

const STORAGE_KEY = "christkindlbake_os_v2";

const PRESETS = {
  rainySellout:
    "Brezen: baked 200, 15 left. Lebkuchen: baked 150, sold out at 3 pm. Stollen: baked 40, 10 left. Bratwurstbrötchen: baked 140, 30 left.",
  openingRush:
    "Brezen: baked 240, sold out at 4 pm. Lebkuchen: baked 180, sold out at 2 pm. Bratwurstbrötchen: baked 180, sold out at 5 pm. Stollen: baked 50, 5 left.",
  quietLeftovers:
    "Brezen: baked 180, 45 left. Lebkuchen: baked 130, 35 left. Stollen: baked 35, 14 left. Bratwurstbrötchen: baked 120, 28 left.",
};

function cloneDefaults() {
  return JSON.parse(JSON.stringify(DEFAULT_INVENTORY));
}

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) throw new Error("empty");
    const p = JSON.parse(raw);
    return {
      inventory: p.inventory || cloneDefaults(),
      orders: p.orders || [],
      steps: p.steps || { log: false, plan: false, order: false, print: false },
      reminderTime: p.reminderTime || "20:30",
      lastLoggedDate: p.lastLoggedDate || null,
      lastLogs: p.lastLogs || [],
      history: p.history || [],
    };
  } catch {
    return {
      inventory: cloneDefaults(),
      orders: [],
      steps: { log: false, plan: false, order: false, print: false },
      reminderTime: "20:30",
      lastLoggedDate: null,
      lastLogs: [],
      history: [],
    };
  }
}

let state = loadState();
let liveForecast = [];
let selectedDayIndex = 1; // Default to tomorrow (index 1 of 7-day forecast)
let currentPlan = null;
let weekChartInstance = null;
let deadStockChartInstance = null;
let chatHistory = [];

function refreshIcons() {
  if (window.lucide && typeof window.lucide.createIcons === "function") {
    window.lucide.createIcons();
  }
}

function saveState() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

function showToast(msg) {
  const el = byId("toast");
  setText(el, msg);
  show(el);
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => hide(el), 3600);
}

function setLoaderStep(stepKey, done, text) {
  const li = document.querySelector(`#loaderSteps li[data-lstep="${stepKey}"]`);
  if (!li) return;
  li.classList.toggle("done", done);
  li.textContent = `${done ? "✅" : "⏳"} ${text}`;
}

function updateChecklistUI() {
  let doneCount = 0;
  document.querySelectorAll("#checklist li").forEach((li) => {
    const isDone = Boolean(state.steps[li.dataset.step]);
    li.classList.toggle("done", isDone);
    li.querySelector(".chk").textContent = isDone ? "✓" : "○";
    if (isDone) doneCount += 1;
  });
  setText(byId("progressBadge"), `${doneCount}/4`);
}

function markStep(step) {
  state.steps[step] = true;
  saveState();
  updateChecklistUI();
}

function switchView(viewName) {
  document.querySelectorAll(".nav-btn").forEach((b) => b.classList.toggle("active", b.dataset.view === viewName));
  document.querySelectorAll(".view").forEach((v) => { v.hidden = v.id !== `view-${viewName}`; });
  const titles = {
    overview: "Live Stall Command Center",
    week: "7-Day AI Week & Revenue Planner",
    history: "Daily Sales, Leftovers & Dead Stock Ledger",
    inventory: "Raw Inventory & Supplier Auto-Orders",
    copilot: "AI Growth & Margin Copilot",
  };
  setText(byId("viewTitle"), titles[viewName] || "ChristkindlBake AI");
}

function estimateRevenue(plan) {
  return plan.products.reduce((sum, p) => sum + p.targetDemand * (PRODUCTS[p.productId]?.priceEur ?? 0), 0);
}

function renderForecastStrip() {
  const strip = byId("forecastStrip");
  strip.innerHTML = liveForecast
    .map(
      (d, idx) => `
      <div class="day-pill ${idx === selectedDayIndex ? "selected" : ""}" data-day-idx="${idx}">
        <strong>${idx === 0 ? "Today" : idx === 1 ? "Tomorrow" : d.dayLabel}</strong>
        <span>${d.weatherIcon} ${d.weatherLabel} · ${d.tempMax}°C</span>
        <span class="muted" style="font-size:0.72rem">${d.eventLabel}</span>
      </div>`
    )
    .join("");
}

function recordDayHistory(logs, todayForecast) {
  let totalBaked = 0;
  let totalSold = 0;
  let totalCarried = 0;
  let totalDeadUnits = 0;
  let totalDeadCostEur = 0;
  let totalRevenueEur = 0;

  for (const log of logs) {
    const prod = PRODUCTS[log.productId];
    if (!prod) continue;
    const baked = Number(log.bakedToday || 0);
    const left = Math.min(baked, Number(log.leftoverToday || 0));
    const sold = Math.max(0, baked - left);
    const carried = prod.canCarryOver ? left : 0;
    const dead = prod.canCarryOver ? 0 : left;

    totalBaked += baked;
    totalSold += sold;
    totalCarried += carried;
    totalDeadUnits += dead;
    totalDeadCostEur += dead * prod.costEur;
    totalRevenueEur += sold * prod.priceEur;
  }

  const sellThroughPct = totalBaked > 0 ? Math.round((totalSold / totalBaked) * 100) : 0;
  const entry = {
    date: new Date().toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }),
    weatherLabel: todayForecast ? `${todayForecast.weatherIcon} ${todayForecast.weatherLabel}` : "Live",
    eventLabel: todayForecast?.eventLabel || "Regular Market Day",
    totalBaked,
    totalSold,
    totalCarried,
    totalDeadUnits,
    totalDeadCostEur: Number(totalDeadCostEur.toFixed(2)),
    totalRevenueEur: Number(totalRevenueEur.toFixed(2)),
    sellThroughPct,
  };

  state.history.unshift(entry);
  state.history = state.history.slice(0, 30);
  saveState();
}

function renderCharts() {
  const weekPlans = liveForecast.map((d) => {
    const p = buildBakePlan({
      logs: state.lastLogs,
      tomorrowDay: d.dayKey,
      tomorrowWeather: d.weatherKey,
      tomorrowEvent: d.eventKey,
      inventory: state.inventory,
    });
    return { day: d, rev: Math.round(estimateRevenue(p)), units: p.summary.totalBakeUnits };
  });

  // 1. Chart.js 7-Day Revenue & Bake Units Chart
  const weekCanvas = byId("weekChartCanvas");
  if (weekCanvas && window.Chart) {
    if (weekChartInstance) weekChartInstance.destroy();
    weekChartInstance = new window.Chart(weekCanvas, {
      type: "bar",
      data: {
        labels: weekPlans.map((w) => `${w.day.dayKey.toUpperCase()} (${w.day.tempMax}°C)`),
        datasets: [
          {
            label: "Projected Revenue (€)",
            data: weekPlans.map((w) => w.rev),
            backgroundColor: weekPlans.map((w) => (w.day.eventKey !== "normal" ? "#d4942a" : "#1c5744")),
            borderRadius: 6,
          },
          {
            label: "Bake Units",
            data: weekPlans.map((w) => w.units),
            type: "line",
            borderColor: "#d4942a",
            backgroundColor: "rgba(212, 148, 42, 0.15)",
            tension: 0.35,
            yAxisID: "y1",
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: { duration: 650 },
        scales: {
          y: { beginAtZero: true, title: { display: true, text: "EUR (€)" } },
          y1: { beginAtZero: true, position: "right", grid: { drawOnChartArea: false }, title: { display: true, text: "Units" } },
        },
      },
    });
  }

  // 2. Chart.js Sell-Through vs Dead Stock Doughnut
  const latest = state.history[0] || { totalSold: 0, totalDeadUnits: 0, totalCarried: 0, sellThroughPct: 0 };
  setText(byId("sellThroughTag"), `${latest.sellThroughPct}% Sell-Through`);
  const donutCanvas = byId("deadStockCanvas");
  if (donutCanvas && window.Chart) {
    if (deadStockChartInstance) deadStockChartInstance.destroy();
    deadStockChartInstance = new window.Chart(donutCanvas, {
      type: "doughnut",
      data: {
        labels: ["Sold", "Carried Over", "Dead Stock"],
        datasets: [
          {
            data: [latest.totalSold, latest.totalCarried, latest.totalDeadUnits],
            backgroundColor: ["#15803d", "#d4942a", "#b91c1c"],
            borderWidth: 0,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        cutout: "66%",
        animation: { duration: 650 },
        plugins: { legend: { position: "bottom" } },
      },
    });
  }
}

function renderHistoryView(weatherEventInsights = []) {
  const totalRev = state.history.reduce((s, h) => s + h.totalRevenueEur, 0);
  const totalDead = state.history.reduce((s, h) => s + h.totalDeadUnits, 0);
  const totalDeadCost = state.history.reduce((s, h) => s + h.totalDeadCostEur, 0);
  const avgSell = state.history.length > 0
    ? Math.round(state.history.reduce((s, h) => s + h.sellThroughPct, 0) / state.history.length)
    : 0;

  setText(byId("histTotalRev"), euro.format(totalRev));
  setText(byId("histDeadUnits"), String(totalDead));
  setText(byId("histDeadCost"), euro.format(totalDeadCost));
  setText(byId("histSellThrough"), `${avgSell}%`);

  byId("historyBody").innerHTML = state.history.length === 0
    ? `<tr><td colspan="8" class="muted">No days logged yet. Submit an evening log to track sales and dead stock.</td></tr>`
    : state.history
        .map(
          (h) => `
        <tr>
          <td><strong>${h.date}</strong></td>
          <td>${h.weatherLabel} · ${h.eventLabel}</td>
          <td>${h.totalBaked}</td>
          <td>${h.totalSold}</td>
          <td>${h.totalCarried}</td>
          <td class="${h.totalDeadUnits > 20 ? "status-critical" : "status-ok"}">${h.totalDeadUnits}</td>
          <td>${euro.format(h.totalDeadCostEur)}</td>
          <td><strong>${euro.format(h.totalRevenueEur)}</strong></td>
        </tr>`
        )
        .join("");

  if (weatherEventInsights.length > 0) {
    byId("weatherEventInsights").innerHTML = weatherEventInsights
      .map(
        (w) => `
        <article class="growth-card">
          <strong>${w.day}</strong>
          <span class="growth-impact">${w.weatherEvent}</span>
          <p class="muted small">${w.recommendation}</p>
        </article>`
      )
      .join("");
  }
}

function renderWeekTable() {
  const tbody = byId("weekBody");
  tbody.innerHTML = liveForecast
    .map((d) => {
      const dayPlan = buildBakePlan({
        logs: state.lastLogs,
        tomorrowDay: d.dayKey,
        tomorrowWeather: d.weatherKey,
        tomorrowEvent: d.eventKey,
        inventory: state.inventory,
      });
      const byIdMap = Object.fromEntries(dayPlan.products.map((p) => [p.productId, p.bakeQuantity]));
      const rev = estimateRevenue(dayPlan);
      return `
      <tr>
        <td><strong>${d.dayLabel}</strong></td>
        <td>${d.weatherIcon} ${d.tempMax}°C (${d.weatherLabel})</td>
        <td>${d.eventLabel}</td>
        <td>${byIdMap.brezen}</td>
        <td>${byIdMap.lebkuchen}</td>
        <td>${byIdMap.bratwurst}</td>
        <td>${byIdMap.stollen}</td>
        <td><strong>${euro.format(rev)}</strong></td>
      </tr>`;
    })
    .join("");
}

function renderPlan(plan, forecastDay) {
  currentPlan = plan;
  setText(byId("kpiBakeTotal"), String(plan.summary.totalBakeUnits));
  setText(byId("kpiRevenue"), euro.format(estimateRevenue(plan)));
  setText(byId("kpiSavedEur"), euro.format(plan.summary.totalPotentialSavedEur));
  setText(byId("kpiOrders"), String(plan.summary.autoOrderCount));

  const orderBadge = byId("navOrderBadge");
  if (orderBadge) {
    orderBadge.textContent = String(plan.summary.autoOrderCount);
    orderBadge.hidden = plan.summary.autoOrderCount === 0;
  }
  const histBadge = byId("navHistoryBadge");
  if (histBadge) {
    histBadge.textContent = String(state.history.length);
    histBadge.hidden = state.history.length === 0;
  }

  if (forecastDay) {
    setText(byId("planContextTag"), `${forecastDay.dayLabel} · ${forecastDay.weatherIcon} ${forecastDay.tempMax}°C · ${forecastDay.eventLabel}`);
  }

  byId("bakeCards").innerHTML = plan.products
    .map(
      (p) => `
      <article class="bake-item">
        <div class="bake-item-head">
          <span class="bake-item-name">${p.name}</span>
          <span class="bake-qty">${p.bakeQuantity} <small style="font-size:0.72rem;font-weight:500">${p.unit}</small></span>
        </div>
        <div class="bake-badges">
          ${p.selloutBoost > 0 ? `<span class="badge-boost">+${p.selloutBoost} Sell-Out Recovery</span>` : ""}
          ${p.usableCarryover > 0 ? `<span class="badge-carry">-${p.usableCarryover} Carried Over</span>` : ""}
          ${p.wasteAdjustment < 0 ? `<span class="badge-boost">${p.wasteAdjustment} Waste Trim</span>` : ""}
        </div>
        <p class="bake-reason">${p.reason}</p>
      </article>`
    )
    .join("");

  const totalValue = Object.values(state.inventory).reduce((s, item) => s + item.stock * (item.unitCostEur || 0), 0);
  const lowCount = plan.inventory.items.filter((i) => i.status !== "ok").length;
  setText(byId("invTotalValue"), euro.format(totalValue));
  setText(byId("invItemCount"), String(plan.inventory.items.length));
  setText(byId("invLowCount"), String(lowCount));
  setText(byId("invReorderCost"), euro.format(plan.inventory.totalOrderCostEur));

  byId("inventoryBody").innerHTML = plan.inventory.items
    .map((item) => {
      const pct = Math.max(4, Math.min(100, Math.round((item.projectedAfterBake / Math.max(1, item.minThreshold * 2)) * 100)));
      const supplier = state.inventory[item.id]?.supplier || "Local Supplier";
      return `
      <tr>
        <td>
          <strong>${item.name}</strong>
          <div class="muted" style="font-size:0.73rem">${supplier} · Min ${item.minThreshold} ${item.unit}</div>
          <div class="stock-bar-bg"><div class="stock-bar-fill fill-${item.status}" style="width:${pct}%"></div></div>
        </td>
        <td>
          <div style="display:flex;align-items:center;gap:0.3rem">
            <input type="number" step="0.1" min="0" class="inv-input stock-edit" data-ing="${item.id}" value="${item.currentStock}" aria-label="${item.name} stock" />
            <span>${item.unit}</span>
          </div>
        </td>
        <td>${item.neededTomorrow} ${item.unit}</td>
        <td>${item.projectedAfterBake} ${item.unit}</td>
        <td class="status-${item.status}">${item.status.toUpperCase()}</td>
        <td>
          <div style="display:flex;gap:0.3rem">
            <button type="button" class="btn btn-outline btn-xs restock-btn" data-ing="${item.id}">+Restock</button>
          </div>
        </td>
      </tr>`;
    })
    .join("");

  const autoBox = byId("autoOrderBox");
  if (plan.inventory.autoOrders.length > 0) {
    show(autoBox);
    setText(byId("autoOrderSummary"), `${plan.inventory.autoOrders.length} item(s) low · Total: ${euro.format(plan.inventory.totalOrderCostEur)}`);
    byId("autoOrderList").innerHTML = plan.inventory.autoOrders
      .map(
        (o) => `
        <div class="order-row">
          <div>
            <strong>${o.ingredientName}</strong> — ${o.orderQty} ${o.unit} (${o.supplier})
            <div class="muted small">${o.reason}</div>
          </div>
          <div style="display:flex;align-items:center;gap:0.5rem">
            <strong>${euro.format(o.estimatedCostEur)}</strong>
            <button type="button" class="btn btn-primary btn-xs approve-one-btn" data-ing="${o.ingredientId}" data-qty="${o.orderQty}">Order</button>
          </div>
        </div>`
      )
      .join("");
  } else {
    hide(autoBox);
    markStep("order");
  }

  const histBox = byId("orderHistoryBox");
  if (state.orders.length > 0) {
    show(histBox);
    byId("orderHistoryList").innerHTML = state.orders
      .slice(0, 5)
      .map((o) => `<li>${o.time} — Ordered <strong>${o.qty} ${o.unit}</strong> ${o.name}</li>`)
      .join("");
  } else {
    hide(histBox);
  }
}

function renderGrowthAndPrompts(suggestions, prompts) {
  byId("growthCards").innerHTML = suggestions
    .map(
      (g) => `
      <article class="growth-card">
        <strong>${g.title}</strong>
        <span class="growth-impact">${g.impact}</span>
        <p class="muted small">${g.action}</p>
      </article>`
    )
    .join("");

  byId("promptChips").innerHTML = prompts
    .map((p) => `<button type="button" class="chip copilot-chip">${p}</button>`)
    .join("");
}

function receiveStock(ingId, qtyOverride = null) {
  const item = state.inventory[ingId];
  if (!item) return;
  const qty = qtyOverride ?? item.reorderQty;
  item.stock = Number((item.stock + qty).toFixed(2));
  state.orders.unshift({
    time: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
    name: item.name,
    qty,
    unit: item.unit,
  });
  saveState();
  showToast(`Restocked +${qty} ${item.unit} of ${item.name}`);
  const day = liveForecast[selectedDayIndex];
  const plan = buildBakePlan({
    logs: state.lastLogs,
    tomorrowDay: day?.dayKey ?? "sat",
    tomorrowWeather: day?.weatherKey ?? "dry",
    tomorrowEvent: day?.eventKey ?? "normal",
    inventory: state.inventory,
  });
  renderPlan(plan, day);
}

async function runFullLivePipeline(noteText = byId("eveningNote").value.trim(), markAsLogged = false) {
  const overlay = byId("loaderOverlay");
  show(overlay);
  setLoaderStep("weather", false, "Fetching live 7-day weather (Open-Meteo)…");
  setLoaderStep("events", false, "Checking Bavaria holidays & market events…");
  setLoaderStep("ai", false, "Claude AI parsing log & generating growth strategy…");
  setLoaderStep("math", false, "Computing verified bake math & supplier auto-orders…");

  try {
    const locationKey = byId("stallLocation")?.value || "nuremberg";
    // Fetch weather & Bavaria holidays in parallel!
    const [weather, events] = await Promise.all([
      fetchLiveNurembergWeather(locationKey),
      fetchLiveBavariaEvents(
        Array.from({ length: 7 }, (_, i) => new Date(Date.now() + i * 86400000).toISOString().slice(0, 10))
      ),
    ]);
    setLoaderStep("weather", true, `Live weather loaded (${weather[1].tempMax}°C ${weather[1].weatherLabel})`);
    const eventMap = new Map(events.map((e) => [e.date, e]));
    liveForecast = weather.map((w) => ({ ...w, ...(eventMap.get(w.date) || { eventKey: "normal", eventLabel: "Regular Market Day" }) }));
    setLoaderStep("events", true, `Bavaria event feed synced (${liveForecast[1].eventLabel})`);

    const geminiKey = byId("geminiKey").value.trim();
    const aiResult = await parseAndStrategizeWithAI({
      noteText,
      forecastWeek: liveForecast,
      history: state.history,
      geminiKey,
    });
    state.lastLogs = aiResult.logs;
    if (markAsLogged || state.history.length === 0) {
      recordDayHistory(aiResult.logs, liveForecast[0]);
    }
    if (markAsLogged) {
      state.lastLoggedDate = new Date().toISOString().slice(0, 10);
      hide(byId("reminderBanner"));
      markStep("log");
      markStep("plan");
    }
    saveState();
    setLoaderStep("ai", true, `AI parsed ${aiResult.logs.length} products (${aiResult.source})`);

    const targetDay = liveForecast[selectedDayIndex] || liveForecast[1];
    const plan = buildBakePlan({
      logs: state.lastLogs,
      tomorrowDay: targetDay.dayKey,
      tomorrowWeather: targetDay.weatherKey,
      tomorrowEvent: targetDay.eventKey,
      inventory: state.inventory,
    });

    renderForecastStrip();
    renderPlan(plan, targetDay);
    renderWeekTable();
    renderCharts();
    renderHistoryView(aiResult.weatherEventInsights);
    renderGrowthAndPrompts(aiResult.growthSuggestions, aiResult.suggestedPrompts);
    setText(byId("liveContextLine"), `Live Forecast: ${targetDay.dayLabel} · ${targetDay.weatherIcon} ${targetDay.tempMax}°C · ${targetDay.eventLabel}`);
    setLoaderStep("math", true, "Verified bake plan & supplier auto-orders ready!");

    const listEl = byId("aiBriefingList");
    const tipsEl = byId("overviewWeatherTips");
    let bullets = aiResult.briefingBullets;
    if (!bullets || bullets.length === 0) {
      const boosted = plan.products.filter((p) => p.selloutBoost > 0);
      bullets = [
        {
          label: "Weather & Event",
          text: `${targetDay.dayLabel}: ${targetDay.weatherIcon} ${targetDay.weatherLabel} (${targetDay.tempMax}°C) · ${targetDay.eventLabel}`,
        },
        {
          label: "Bake & Waste",
          text: boosted.length > 0
            ? `${plan.summary.totalBakeUnits} units (+${boosted.reduce((s, b) => s + b.selloutBoost, 0)} sell-out recovery, ${plan.summary.totalCarryoverUnits} carried over)`
            : `${plan.summary.totalBakeUnits} fresh units · ${plan.summary.totalCarryoverUnits} wrapped units reused`,
        },
        {
          label: "Action Tonight",
          text: plan.inventory.autoOrders.length > 0
            ? `Approve ${plan.inventory.autoOrders.length} supplier auto-order(s) (${euro.format(plan.inventory.totalOrderCostEur)})`
            : "All ingredients stocked — ready for 5:00 AM bake",
        },
      ];
    }
    listEl.innerHTML = bullets
      .map((b) => `<li><span class="briefing-label">${b.label}</span><span>${b.text}</span></li>`)
      .join("");

    tipsEl.innerHTML = (aiResult.weatherEventInsights || [])
      .slice(0, 3)
      .map((w) => `<div class="weather-tip-pill"><strong>${w.day} · ${w.weatherEvent}</strong>${w.recommendation}</div>`)
      .join("");

    setText(byId("briefingSource"), `${aiResult.source} + verified math`);
    refreshIcons();
  } catch (err) {
    showToast(`Live sync issue: ${err.message}`);
  } finally {
    setTimeout(() => hide(overlay), 220);
  }
}

function setupVoice() {
  const voiceBtn = byId("voiceBtn");
  const voiceStatus = byId("voiceStatus");
  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SpeechRecognition) {
    voiceBtn.disabled = true;
    setText(voiceStatus, "Voice works in Chrome / Edge.");
    return;
  }
  const rec = new SpeechRecognition();
  rec.lang = "en-US";
  voiceBtn.addEventListener("click", () => {
    setText(voiceStatus, "Listening… speak now");
    rec.start();
  });
  rec.onresult = (e) => {
    byId("eveningNote").value = e.results[0][0].transcript;
    setText(voiceStatus, "Captured! Click Run Real-Time AI Plan.");
  };
  rec.onerror = () => setText(voiceStatus, "Voice error — type your note instead.");
}

function triggerReminder(title, body) {
  setText(byId("reminderTitle"), title);
  setText(byId("reminderText"), body);
  show(byId("reminderBanner"));
  if ("Notification" in window && Notification.permission === "granted") {
    new Notification(title, { body });
  }
}

async function checkAIProxyHealth() {
  const pill = byId("aiStatusPill");
  try {
    const res = await fetch("/api/health");
    const data = await res.json();
    if (data.claudeConfigured) {
      setText(pill, "AI: Claude Active");
      pill.className = "pill pill-ok";
      return;
    }
  } catch {
    // Static host
  }
  setText(pill, "AI: Smart Mode (Pages)");
}

function init() {
  byId("reminderTime").value = state.reminderTime;
  updateChecklistUI();
  setupVoice();
  checkAIProxyHealth();

  document.querySelectorAll(".nav-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      switchView(btn.dataset.view);
      byId("sidebar")?.classList.remove("open");
    });
  });

  document.querySelectorAll("#checklist li[data-goto]").forEach((li) => {
    li.addEventListener("click", () => {
      switchView(li.dataset.goto);
      byId("sidebar")?.classList.remove("open");
    });
  });

  byId("openSidebarBtn")?.addEventListener("click", () => byId("sidebar")?.classList.add("open"));
  byId("closeSidebarBtn")?.addEventListener("click", () => byId("sidebar")?.classList.remove("open"));

  byId("stallLocation")?.addEventListener("change", () => {
    runFullLivePipeline(byId("eveningNote").value.trim(), false);
  });

  byId("exportCsvBtn")?.addEventListener("click", () => {
    if (state.history.length === 0) {
      showToast("Log at least one day first to export CSV.");
      return;
    }
    const headers = ["Date", "Weather", "Event", "Baked", "Sold", "CarriedOver", "DeadStock", "DeadCostEUR", "RevenueEUR"];
    const rows = state.history.map((h) =>
      [h.date, h.weatherLabel, h.eventLabel, h.totalBaked, h.totalSold, h.totalCarried, h.totalDeadUnits, h.totalDeadCostEur, h.totalRevenueEur]
        .map((v) => `"${String(v).replace(/"/g, '""')}"`)
        .join(",")
    );
    const blob = new Blob([[headers.join(","), ...rows].join("\n")], { type: "text/csv;charset=utf-8;" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "christkindlbake-sales-deadstock.csv";
    a.click();
    showToast("Exported sales & dead stock CSV!");
  });

  document.querySelectorAll(".chip[data-preset]").forEach((btn) => {
    btn.addEventListener("click", () => {
      byId("eveningNote").value = PRESETS[btn.dataset.preset] || "";
      runFullLivePipeline(byId("eveningNote").value, true);
    });
  });

  byId("logForm").addEventListener("submit", (e) => {
    e.preventDefault();
    runFullLivePipeline(byId("eveningNote").value.trim(), true);
  });

  byId("refreshLiveBtn").addEventListener("click", () => runFullLivePipeline(byId("eveningNote").value.trim(), false));

  document.body.addEventListener("click", (e) => {
    const dayCard = e.target.closest(".day-pill[data-day-idx]");
    if (dayCard) {
      selectedDayIndex = Number(dayCard.dataset.dayIdx);
      const day = liveForecast[selectedDayIndex];
      const plan = buildBakePlan({
        logs: state.lastLogs,
        tomorrowDay: day.dayKey,
        tomorrowWeather: day.weatherKey,
        tomorrowEvent: day.eventKey,
        inventory: state.inventory,
      });
      renderForecastStrip();
      renderPlan(plan, day);
    }

    const restock = e.target.closest(".restock-btn");
    if (restock) receiveStock(restock.dataset.ing);

    const approveOne = e.target.closest(".approve-one-btn");
    if (approveOne) receiveStock(approveOne.dataset.ing, Number(approveOne.dataset.qty));

    const promptChip = e.target.closest(".copilot-chip");
    if (promptChip) {
      byId("copilotInput").value = promptChip.textContent;
      byId("copilotForm").requestSubmit();
    }
  });

  byId("approveAllOrdersBtn").addEventListener("click", () => {
    if (!currentPlan) return;
    for (const o of currentPlan.inventory.autoOrders) receiveStock(o.ingredientId, o.orderQty);
    markStep("order");
    showToast("All supplier auto-orders approved!");
  });

  byId("resetInventoryBtn").addEventListener("click", () => {
    state.inventory = cloneDefaults();
    state.orders = [];
    saveState();
    runFullLivePipeline(byId("eveningNote").value.trim(), false);
  });

  byId("inventoryBody").addEventListener("change", (e) => {
    const input = e.target.closest(".stock-edit");
    if (!input) return;
    const ingId = input.dataset.ing;
    const val = Math.max(0, Number(input.value || 0));
    if (state.inventory[ingId]) {
      state.inventory[ingId].stock = Number(val.toFixed(2));
      saveState();
      const day = liveForecast[selectedDayIndex];
      const plan = buildBakePlan({
        logs: state.lastLogs,
        tomorrowDay: day?.dayKey ?? "sat",
        tomorrowWeather: day?.weatherKey ?? "dry",
        tomorrowEvent: day?.eventKey ?? "normal",
        inventory: state.inventory,
      });
      renderPlan(plan, day);
      showToast(`Updated ${state.inventory[ingId].name} stock to ${val} ${state.inventory[ingId].unit}`);
    }
  });

  byId("deductBakeBtn")?.addEventListener("click", () => {
    if (!currentPlan) return;
    for (const item of currentPlan.inventory.items) {
      if (state.inventory[item.id]) {
        state.inventory[item.id].stock = Math.max(0, Number((state.inventory[item.id].stock - item.neededTomorrow).toFixed(2)));
      }
    }
    saveState();
    const day = liveForecast[selectedDayIndex];
    const plan = buildBakePlan({
      logs: state.lastLogs,
      tomorrowDay: day?.dayKey ?? "sat",
      tomorrowWeather: day?.weatherKey ?? "dry",
      tomorrowEvent: day?.eventKey ?? "normal",
      inventory: state.inventory,
    });
    renderPlan(plan, day);
    showToast("Deducted raw materials used for bake!");
  });

  byId("addMaterialForm")?.addEventListener("submit", (e) => {
    e.preventDefault();
    const name = byId("matName").value.trim();
    const id = name.toLowerCase().replace(/[^a-z0-9]+/g, "_") + "_" + Date.now().toString().slice(-3);
    state.inventory[id] = {
      name,
      unit: byId("matUnit").value.trim() || "kg",
      stock: Number(byId("matStock").value || 0),
      minThreshold: Number(byId("matMin").value || 5),
      reorderQty: Number(byId("matReorder").value || 10),
      unitCostEur: Number(byId("matCost").value || 1),
      supplier: byId("matSupplier").value.trim() || "Local Supplier",
    };
    saveState();
    e.target.reset();
    const day = liveForecast[selectedDayIndex];
    const plan = buildBakePlan({
      logs: state.lastLogs,
      tomorrowDay: day?.dayKey ?? "sat",
      tomorrowWeather: day?.weatherKey ?? "dry",
      tomorrowEvent: day?.eventKey ?? "normal",
      inventory: state.inventory,
    });
    renderPlan(plan, day);
    showToast(`Added ${name} to stockroom!`);
  });

  byId("clearHistoryBtn").addEventListener("click", () => {
    state.history = [];
    saveState();
    renderCharts();
    renderHistoryView();
    showToast("Sales & dead stock history cleared.");
  });

  byId("openAssistantBtn").addEventListener("click", () => {
    switchView("copilot");
    byId("copilotInput").focus();
  });

  byId("copilotForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const input = byId("copilotInput");
    const q = input.value.trim();
    if (!q) return;
    input.value = "";

    const thread = byId("chatThread");
    const userMsg = document.createElement("div");
    userMsg.className = "chat-msg user";
    userMsg.innerHTML = `<div class="chat-avatar"><i data-lucide="user" class="ico-xs"></i></div><div class="chat-bubble"></div>`;
    userMsg.querySelector(".chat-bubble").textContent = q;
    thread.appendChild(userMsg);

    const typingMsg = document.createElement("div");
    typingMsg.className = "chat-msg ai";
    typingMsg.innerHTML = `<div class="chat-avatar"><i data-lucide="bot" class="ico-xs"></i></div><div class="chat-bubble">Max is analyzing your live stall data…</div>`;
    thread.appendChild(typingMsg);
    refreshIcons();
    thread.scrollTop = thread.scrollHeight;

    const res = await askAICopilot(
      q,
      {
        summary: currentPlan?.summary,
        forecast: liveForecast.slice(0, 4),
        inventory: currentPlan?.inventory?.items,
        recentHistory: state.history.slice(0, 5),
      },
      byId("geminiKey").value.trim(),
      chatHistory
    );

    typingMsg.querySelector(".chat-bubble").textContent = res.text;
    chatHistory.push({ role: "user", content: q }, { role: "assistant", content: res.text });
    thread.scrollTop = thread.scrollHeight;
  });

  byId("printSheetBtn").addEventListener("click", () => {
    markStep("print");
    switchView("overview");
    setTimeout(() => window.print(), 100);
  });

  byId("testReminderBtn").addEventListener("click", () => {
    triggerReminder("🔔 Next-Step Reminder", "Evening stall log not saved yet! Log leftovers & approve tomorrow's auto-order.");
  });

  byId("dismissReminderBtn").addEventListener("click", () => hide(byId("reminderBanner")));
  byId("saveReminderBtn").addEventListener("click", () => {
    state.reminderTime = byId("reminderTime").value || "20:30";
    saveState();
    showToast(`Reminder time saved: ${state.reminderTime}`);
  });

  byId("enableBrowserNotifBtn").addEventListener("click", async () => {
    if (!("Notification" in window)) return;
    const perm = await Notification.requestPermission();
    showToast(perm === "granted" ? "Browser notifications enabled!" : "Notifications blocked.");
  });

  refreshIcons();
  runFullLivePipeline(byId("eveningNote").value.trim(), false);
}

init();

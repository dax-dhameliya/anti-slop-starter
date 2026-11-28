import { buildBakePlan, DEFAULT_INVENTORY } from "./planner.js";
import { parseEveningNote, explainPlanWithAI } from "./ai.js";
import { byId, show, hide, setText, euro } from "./utils.js";

const STORAGE_KEY = "christkindlbake_state_v1";

const PRESETS = {
  rainySellout:
    "Brezen: baked 200, 15 left. Lebkuchen: baked 150, sold out at 3 pm. Stollen: baked 40, 10 left. Bratwurstbrötchen: baked 140, 30 left. Rainy afternoon.",
  openingRush:
    "Brezen: baked 240, sold out at 4 pm. Lebkuchen: baked 180, sold out at 2 pm. Bratwurstbrötchen: baked 180, sold out at 5 pm. Stollen: baked 50, 5 left. Opening weekend crowds!",
  quietLeftovers:
    "Brezen: baked 180, 45 left. Lebkuchen: baked 130, 35 left. Stollen: baked 35, 14 left. Bratwurstbrötchen: baked 120, 28 left. Freezing cold Wednesday.",
};

function cloneDefaults() {
  return JSON.parse(JSON.stringify(DEFAULT_INVENTORY));
}

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) throw new Error("empty");
    const parsed = JSON.parse(raw);
    return {
      inventory: parsed.inventory || cloneDefaults(),
      orders: parsed.orders || [],
      steps: parsed.steps || { log: false, plan: false, order: false, print: false },
      reminderTime: parsed.reminderTime || "20:30",
      lastLoggedDate: parsed.lastLoggedDate || null,
      lastPlan: parsed.lastPlan || null,
    };
  } catch {
    return {
      inventory: cloneDefaults(),
      orders: [],
      steps: { log: false, plan: false, order: false, print: false },
      reminderTime: "20:30",
      lastLoggedDate: null,
      lastPlan: null,
    };
  }
}

let state = loadState();

function saveState() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

function showToast(message) {
  const toast = byId("toast");
  setText(toast, message);
  show(toast);
  clearTimeout(showToast._timer);
  showToast._timer = setTimeout(() => hide(toast), 3800);
}

function updateChecklistUI() {
  const items = document.querySelectorAll("#checklist li");
  let doneCount = 0;
  items.forEach((li) => {
    const step = li.dataset.step;
    const isDone = Boolean(state.steps[step]);
    li.classList.toggle("done", isDone);
    li.querySelector(".chk").textContent = isDone ? "✓" : "○";
    if (isDone) doneCount += 1;
  });
  setText(byId("progressBadge"), `${doneCount} / 4 Done`);
}

function markStep(step) {
  state.steps[step] = true;
  saveState();
  updateChecklistUI();
}

function renderPlan(plan) {
  state.lastPlan = plan;
  saveState();

  // KPIs
  setText(byId("kpiBakeTotal"), String(plan.summary.totalBakeUnits));
  setText(byId("kpiCarryover"), String(plan.summary.totalCarryoverUnits));
  setText(byId("kpiSavedEur"), euro.format(plan.summary.totalPotentialSavedEur));
  setText(byId("kpiOrders"), String(plan.summary.autoOrderCount));

  setText(
    byId("planContextTag"),
    `${plan.tomorrowDay.toUpperCase()} · ${plan.tomorrowWeather} · ${plan.tomorrowEvent.replace("_", " ")}`
  );

  // Bake cards
  const container = byId("bakeCards");
  container.innerHTML = plan.products
    .map(
      (p) => `
      <article class="bake-item">
        <div class="bake-item-head">
          <span class="bake-item-name">${p.name}</span>
          <span class="bake-qty">${p.bakeQuantity} <small style="font-size:0.75rem;font-weight:500">${p.unit}</small></span>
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

  // Inventory table
  const tbody = byId("inventoryBody");
  tbody.innerHTML = plan.inventory.items
    .map(
      (item) => `
      <tr>
        <td><strong>${item.name}</strong></td>
        <td>${item.currentStock} ${item.unit}</td>
        <td>${item.neededTomorrow} ${item.unit}</td>
        <td>${item.projectedAfterBake} ${item.unit}</td>
        <td class="status-${item.status}">${item.status.toUpperCase()}</td>
        <td>
          <button type="button" class="btn btn-outline btn-sm restock-btn" data-ing="${item.id}">+Restock</button>
        </td>
      </tr>`
    )
    .join("");

  // Auto-order queue
  const autoBox = byId("autoOrderBox");
  const orderList = byId("autoOrderList");
  if (plan.inventory.autoOrders.length > 0) {
    show(autoBox);
    setText(
      byId("autoOrderSummary"),
      `${plan.inventory.autoOrders.length} ingredient(s) below threshold · Total: ${euro.format(plan.inventory.totalOrderCostEur)}`
    );
    orderList.innerHTML = plan.inventory.autoOrders
      .map(
        (o) => `
        <div class="order-row">
          <div>
            <strong>${o.ingredientName}</strong> — Order <strong>${o.orderQty} ${o.unit}</strong> from <em>${o.supplier}</em>
            <div class="muted small" style="margin:0">${o.reason}</div>
          </div>
          <div style="display:flex;align-items:center;gap:0.5rem">
            <strong>${euro.format(o.estimatedCostEur)}</strong>
            <button type="button" class="btn btn-primary btn-sm approve-one-btn" data-ing="${o.ingredientId}" data-qty="${o.orderQty}">Order Now</button>
          </div>
        </div>`
      )
      .join("");
  } else {
    hide(autoBox);
    markStep("order");
  }

  renderOrderHistory();
}

function renderOrderHistory() {
  const box = byId("orderHistoryBox");
  const list = byId("orderHistoryList");
  if (state.orders.length === 0) {
    hide(box);
    return;
  }
  show(box);
  list.innerHTML = state.orders
    .slice(0, 5)
    .map((o) => `<li>${o.time} — Ordered <strong>${o.qty} ${o.unit}</strong> ${o.name} (${o.supplier})</li>`)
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
    supplier: item.supplier,
  });
  saveState();
  showToast(`Ordered & restocked +${qty} ${item.unit} of ${item.name}`);
  recomputeCurrentPlan();
}

function recomputeCurrentPlan() {
  const day = byId("tomorrowDay").value;
  const weather = byId("tomorrowWeather").value;
  const event = byId("tomorrowEvent").value;
  const existingLogs = state.lastPlan
    ? state.lastPlan.products.map((p) => ({
        productId: p.productId,
        bakedToday: 150,
        leftoverToday: p.usableCarryover,
        soldOutHour: p.selloutBoost > 0 ? 15 : null,
      }))
    : [];
  const plan = buildBakePlan({
    logs: existingLogs,
    tomorrowDay: day,
    tomorrowWeather: weather,
    tomorrowEvent: event,
    inventory: state.inventory,
  });
  renderPlan(plan);
}

async function handleFormSubmit(event) {
  event.preventDefault();
  const btn = byId("generateBtn");
  const note = byId("eveningNote").value.trim();
  const geminiKey = byId("geminiKey").value.trim();
  const tomorrowDay = byId("tomorrowDay").value;
  const tomorrowWeatherSelect = byId("tomorrowWeather");
  const tomorrowEvent = byId("tomorrowEvent").value;

  btn.disabled = true;
  btn.textContent = "🤖 AI Parsing & Computing…";

  try {
    const parsed = await parseEveningNote(note, geminiKey);
    const tomorrowWeather = tomorrowWeatherSelect.value;

    const plan = buildBakePlan({
      logs: parsed.logs,
      tomorrowDay,
      tomorrowWeather,
      tomorrowEvent,
      inventory: state.inventory,
    });

    renderPlan(plan);
    state.lastLoggedDate = new Date().toISOString().slice(0, 10);
    hide(byId("reminderBanner"));
    markStep("log");
    markStep("plan");

    const briefing = await explainPlanWithAI(plan, note, geminiKey);
    setText(byId("aiBriefingText"), briefing.text);
    setText(byId("briefingSource"), `${parsed.source} + verified rules`);
    showToast("Bake plan & inventory updated!");
  } finally {
    btn.disabled = false;
    btn.textContent = "⚡ Parse Note & Build Tomorrow's Plan";
  }
}

// Voice input via Web Speech API
function setupVoice() {
  const voiceBtn = byId("voiceBtn");
  const voiceStatus = byId("voiceStatus");
  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;

  if (!SpeechRecognition) {
    voiceBtn.disabled = true;
    setText(voiceStatus, "Voice input works in Chrome / Edge.");
    return;
  }

  const rec = new SpeechRecognition();
  rec.lang = "en-US";
  rec.interimResults = false;

  voiceBtn.addEventListener("click", () => {
    setText(voiceStatus, "Listening… speak your stall summary");
    rec.start();
  });

  rec.onresult = (e) => {
    const transcript = e.results[0][0].transcript;
    byId("eveningNote").value = transcript;
    setText(voiceStatus, "Captured! Click Parse Note below.");
  };

  rec.onerror = () => setText(voiceStatus, "Could not hear voice — try typing.");
}

// Notifications & missed-log reminders
function triggerReminder(title, body) {
  setText(byId("reminderTitle"), title);
  setText(byId("reminderText"), body);
  show(byId("reminderBanner"));

  if ("Notification" in window && Notification.permission === "granted") {
    new Notification(title, { body });
  }
}

function checkReminderSchedule() {
  const today = new Date().toISOString().slice(0, 10);
  if (state.lastLoggedDate === today) return;

  const [hh, mm] = (state.reminderTime || "20:30").split(":").map(Number);
  const now = new Date();
  if (now.getHours() > hh || (now.getHours() === hh && now.getMinutes() >= mm)) {
    triggerReminder(
      "⏰ Forgot to log today's stall?",
      "Log your leftover Brezen, Lebkuchen & Stollen now so tomorrow's 5 AM bake list and auto-orders are ready."
    );
  }
}

async function checkAIProxyHealth() {
  const pill = byId("aiStatusPill");
  try {
    const res = await fetch("/api/health");
    if (!res.ok) throw new Error("no proxy");
    const data = await res.json();
    if (data.claudeConfigured) {
      setText(pill, "AI: Claude Active");
      pill.className = "pill pill-ok";
      return;
    }
  } catch {
    // Running on static host (GitHub Pages)
  }
  setText(pill, "AI: Smart Parser (Offline/Pages)");
}

function init() {
  byId("reminderTime").value = state.reminderTime;
  updateChecklistUI();
  setupVoice();
  checkAIProxyHealth();

  // Preset buttons
  document.querySelectorAll(".chip[data-preset]").forEach((btn) => {
    btn.addEventListener("click", () => {
      byId("eveningNote").value = PRESETS[btn.dataset.preset] || "";
      showToast("Preset loaded — click Parse Note!");
    });
  });

  byId("logForm").addEventListener("submit", handleFormSubmit);

  // Inventory & Auto-order delegation
  document.body.addEventListener("click", (e) => {
    const restock = e.target.closest(".restock-btn");
    if (restock) receiveStock(restock.dataset.ing);

    const approveOne = e.target.closest(".approve-one-btn");
    if (approveOne) receiveStock(approveOne.dataset.ing, Number(approveOne.dataset.qty));
  });

  byId("approveAllOrdersBtn").addEventListener("click", () => {
    if (!state.lastPlan) return;
    for (const o of state.lastPlan.inventory.autoOrders) {
      receiveStock(o.ingredientId, o.orderQty);
    }
    markStep("order");
    showToast("All supplier auto-orders approved & inventory updated!");
  });

  byId("resetInventoryBtn").addEventListener("click", () => {
    state.inventory = cloneDefaults();
    state.orders = [];
    saveState();
    recomputeCurrentPlan();
    showToast("Inventory reset to morning defaults.");
  });

  byId("printSheetBtn").addEventListener("click", () => {
    markStep("print");
    window.print();
  });

  byId("testReminderBtn").addEventListener("click", () => {
    triggerReminder(
      "🔔 Next-Step Reminder: Christkindlesmarkt Stall",
      "Today's evening log isn't saved yet! Log leftovers & approve tomorrow's flour/butter auto-order."
    );
  });

  byId("dismissReminderBtn").addEventListener("click", () => hide(byId("reminderBanner")));

  byId("enableBrowserNotifBtn").addEventListener("click", async () => {
    if (!("Notification" in window)) {
      showToast("Browser notifications not supported here.");
      return;
    }
    const perm = await Notification.requestPermission();
    showToast(perm === "granted" ? "Browser alerts enabled!" : "Browser alerts blocked.");
  });

  byId("saveReminderBtn").addEventListener("click", () => {
    state.reminderTime = byId("reminderTime").value || "20:30";
    saveState();
    showToast(`Daily reminder set for ${state.reminderTime}`);
  });

  // Initial render so the dashboard looks alive immediately
  recomputeCurrentPlan();
  checkReminderSchedule();
  setInterval(checkReminderSchedule, 60000);
}

init();

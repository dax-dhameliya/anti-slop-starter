// Where the bakery's data lives: the browser's local storage on this device.
// The starting numbers are DEMO VALUES so the app can be tried at once.
// They are not a real bakery's numbers: the owner sets their own in Settings.

const KEY = "bake-planner.v1";

export function demoState() {
  return {
    demo: true,
    settings: {
      bakery: "My bakery",
      openAt: "07:00",
      closeAt: "18:00",
      soldOutGraceMin: 60,
      soldOutBoostPct: 20,
      wastePct: 10,
      leftoverCutPct: 15,
      weather: { dry: 100, cold: 105, rain: 80, snow: 90 },
      events: [
        { name: "Normal day", pct: 100 },
        { name: "Market weekend", pct: 125 },
        { name: "Public holiday", pct: 70 },
      ],
      reminders: { log: "18:30", plan: "20:00", order: "10:00" },
      autoOrder: true,
    },
    products: [
      { id: "brezen", name: "Brezen", shelfLifeDays: 1, batchSize: 20, base: [160, 160, 160, 170, 200, 260, 120], recipe: { flour: 80, butter: 4, yeast: 2 } },
      { id: "broetchen", name: "Brötchen", shelfLifeDays: 1, batchSize: 25, base: [250, 250, 250, 250, 280, 350, 150], recipe: { flour: 60, yeast: 2 } },
      { id: "lebkuchen", name: "Lebkuchen", shelfLifeDays: 21, batchSize: 30, base: [90, 90, 90, 90, 120, 180, 150], recipe: { flour: 30, honey: 20, nuts: 15, sugar: 10 } },
      { id: "stollen", name: "Stollen", shelfLifeDays: 14, batchSize: 10, base: [10, 10, 10, 10, 15, 25, 20], recipe: { flour: 400, butter: 200, sugar: 80, nuts: 100 } },
    ],
    ingredients: [
      { id: "flour", name: "Flour", stock: 60000, reorderPoint: 30000, parLevel: 100000, packSize: 25000, supplierId: "mill" },
      { id: "butter", name: "Butter", stock: 8000, reorderPoint: 4000, parLevel: 15000, packSize: 5000, supplierId: "wholesale" },
      { id: "yeast", name: "Yeast", stock: 2000, reorderPoint: 1000, parLevel: 4000, packSize: 500, supplierId: "wholesale" },
      { id: "sugar", name: "Sugar", stock: 10000, reorderPoint: 5000, parLevel: 20000, packSize: 5000, supplierId: "wholesale" },
      { id: "honey", name: "Honey", stock: 6000, reorderPoint: 3000, parLevel: 12000, packSize: 3000, supplierId: "wholesale" },
      { id: "nuts", name: "Nuts", stock: 8000, reorderPoint: 4000, parLevel: 15000, packSize: 5000, supplierId: "wholesale" },
    ],
    suppliers: [
      { id: "mill", name: "Flour mill", email: "", leadDays: 2 },
      { id: "wholesale", name: "Wholesaler", email: "", leadDays: 1 },
    ],
    lots: {},
    days: [],
    plans: {},
    orders: [],
    notified: {},
    snoozed: {},
  };
}

export function load() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return demoState();
    const saved = JSON.parse(raw);
    const base = demoState();
    return { ...base, ...saved, settings: { ...base.settings, ...saved.settings, reminders: { ...base.settings.reminders, ...(saved.settings || {}).reminders } } };
  } catch {
    return demoState();
  }
}

export function save(state) {
  localStorage.setItem(KEY, JSON.stringify(state));
}

export function reset() {
  localStorage.removeItem(KEY);
  return demoState();
}

/** A backup file the owner can keep or move to another device. */
export function exportJson(state) {
  return JSON.stringify(state, null, 2);
}

export function importJson(text) {
  const data = JSON.parse(text);
  if (!data || !Array.isArray(data.products) || !Array.isArray(data.ingredients)) {
    throw new Error("This file is not a bake planner backup.");
  }
  return data;
}

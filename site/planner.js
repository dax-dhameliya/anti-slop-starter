/**
 * planner.js — Tested Christkindlesmarkt Bake & Inventory Planning Engine
 *
 * Pure deterministic rules so every calculation is verifiable and tested
 * against cases/cases.json. AI handles messy natural-language parsing and
 * rich explanations; this module guarantees the numbers never hallucinate.
 */

export const PRODUCTS = {
  brezen: {
    id: "brezen",
    name: "Brezen",
    unit: "pcs",
    priceEur: 2.2,
    costEur: 0.55,
    canCarryOver: false, // Fresh daily; leftovers cannot be sold next day
    weekdayBase: { mon: 160, tue: 170, wed: 180, thu: 190, fri: 230, sat: 280, sun: 240 },
    ingredientsPerUnit: { flourKg: 0.08, butterKg: 0.01, yeastKg: 0.004, saltLyeKg: 0.006, packaging: 1 },
  },
  lebkuchen: {
    id: "lebkuchen",
    name: "Elisen-Lebkuchen",
    unit: "pcs",
    priceEur: 4.5,
    costEur: 1.4,
    canCarryOver: true, // Wrapped; unsold stock carries over to tomorrow
    weekdayBase: { mon: 120, tue: 125, wed: 135, thu: 150, fri: 180, sat: 220, sun: 190 },
    ingredientsPerUnit: { flourKg: 0.03, honeySpicesKg: 0.06, sugarPeelKg: 0.03, packaging: 1 },
  },
  bratwurst: {
    id: "bratwurst",
    name: "Bratwurstbrötchen",
    unit: "pcs",
    priceEur: 4.8,
    costEur: 1.65,
    canCarryOver: false,
    weekdayBase: { mon: 110, tue: 120, wed: 125, thu: 140, fri: 175, sat: 220, sun: 185 },
    ingredientsPerUnit: { flourKg: 0.06, yeastKg: 0.003, bratwurstPcs: 1, packaging: 1 },
  },
  stollen: {
    id: "stollen",
    name: "Christstollen",
    unit: "loaves",
    priceEur: 14.5,
    costEur: 4.8,
    canCarryOver: true,
    weekdayBase: { mon: 30, tue: 32, wed: 35, thu: 40, fri: 50, sat: 65, sun: 55 },
    ingredientsPerUnit: { flourKg: 0.35, butterKg: 0.14, honeySpicesKg: 0.12, sugarPeelKg: 0.15, yeastKg: 0.02, packaging: 1 },
  },
};

export const WEATHER_FACTORS = {
  dry: 1.0,
  cold: 1.1, // Crisp cold boosts Christkindlesmarkt foot traffic
  rain: 0.82, // Rain reduces outdoor stall visits by ~18%
  snow: 1.08, // Festive snow draws evening crowds
};

export const EVENT_FACTORS = {
  normal: 1.0,
  opening_weekend: 1.3,
  school_holiday: 1.15,
  bus_tour: 1.2,
};

export const MARKET_OPEN_HOUR = 10;
export const MARKET_CLOSE_HOUR = 21;
export const MARKET_HOURS = MARKET_CLOSE_HOUR - MARKET_OPEN_HOUR; // 11 hours

export const DEFAULT_INVENTORY = {
  flourKg: { name: "Baking Flour (Mehl Type 550)", unit: "kg", stock: 42, minThreshold: 25, reorderQty: 50, unitCostEur: 1.35, supplier: "Franken Mühle GmbH" },
  butterKg: { name: "Alpine Butter", unit: "kg", stock: 12, minThreshold: 10, reorderQty: 20, unitCostEur: 7.2, supplier: "Bayern Molkerei" },
  honeySpicesKg: { name: "Honey & Lebkuchen Spices", unit: "kg", stock: 16, minThreshold: 12, reorderQty: 25, unitCostEur: 9.5, supplier: "Nürnberger Gewürzhaus" },
  sugarPeelKg: { name: "Powdered Sugar & Candied Peel", unit: "kg", stock: 14, minThreshold: 10, reorderQty: 20, unitCostEur: 3.4, supplier: "Südzucker Großhandel" },
  yeastKg: { name: "Fresh Baker's Yeast (Hefe)", unit: "kg", stock: 2.2, minThreshold: 1.5, reorderQty: 4, unitCostEur: 4.8, supplier: "Franken Bäckerbedarf" },
  saltLyeKg: { name: "Pretzel Salt & Baking Lye", unit: "kg", stock: 3.5, minThreshold: 2.0, reorderQty: 5, unitCostEur: 2.9, supplier: "Franken Bäckerbedarf" },
  bratwurstPcs: { name: "Nürnberger Bratwürste", unit: "pcs", stock: 190, minThreshold: 150, reorderQty: 300, unitCostEur: 0.95, supplier: "Metzgerei Hofmann" },
  packaging: { name: "Festive Paper Bags & Wraps", unit: "pcs", stock: 450, minThreshold: 400, reorderQty: 1000, unitCostEur: 0.08, supplier: "PackFranken" },
};

function roundTo5(n) {
  return Math.max(0, Math.round(n / 5) * 5);
}

/**
 * Calculate the uncensored demand boost when a product sells out early.
 * If 150 sold out at 15:00 (5 hours into an 11-hour day), real demand was higher.
 */
export function computeSelloutBoost(baked, soldOutHour) {
  if (!soldOutHour || soldOutHour >= MARKET_CLOSE_HOUR || baked <= 0) return 0;
  const activeHours = Math.max(2, soldOutHour - MARKET_OPEN_HOUR);
  const uncensoredRatio = Math.min(1.45, MARKET_HOURS / activeHours);
  const extraDemand = Math.round(baked * (uncensoredRatio - 1) * 0.65);
  return Math.max(10, roundTo5(extraDemand));
}

/**
 * Plan a single product for tomorrow based on today's log and tomorrow's conditions.
 */
export function planProduct({
  productId,
  bakedToday = 0,
  leftoverToday = 0,
  soldOutHour = null,
  tomorrowDay = "sat",
  tomorrowWeather = "dry",
  tomorrowEvent = "normal",
}) {
  const product = PRODUCTS[productId];
  if (!product) throw new Error(`Unknown product: ${productId}`);

  const base = product.weekdayBase[tomorrowDay] ?? product.weekdayBase.tue;
  const weatherFactor = WEATHER_FACTORS[tomorrowWeather] ?? 1.0;
  const eventFactor = EVENT_FACTORS[tomorrowEvent] ?? 1.0;

  let targetDemand = Math.round(base * weatherFactor * eventFactor);

  // Adjust for today's waste if > 10% left over
  const wasteRate = bakedToday > 0 ? leftoverToday / bakedToday : 0;
  let wasteAdjustment = 0;
  if (wasteRate > 0.1) {
    wasteAdjustment = -roundTo5(targetDemand * Math.min(0.2, wasteRate * 0.5));
    targetDemand = Math.max(10, targetDemand + wasteAdjustment);
  }

  // Adjust for early sellout
  const selloutBoost = computeSelloutBoost(bakedToday, soldOutHour);
  targetDemand += selloutBoost;
  targetDemand = roundTo5(targetDemand);

  const usableCarryover = product.canCarryOver ? Math.max(0, Math.round(leftoverToday)) : 0;
  const bakeQuantity = Math.max(0, targetDemand - usableCarryover);

  const wastedUnits = product.canCarryOver ? 0 : Math.max(0, Math.round(leftoverToday));
  const wasteCostEur = Number((wastedUnits * product.costEur).toFixed(2));
  const potentialSavedEur = Number(
    ((selloutBoost * (product.priceEur - product.costEur)) + (wasteAdjustment < 0 ? Math.abs(wasteAdjustment) * product.costEur : 0)).toFixed(2)
  );

  const reasons = [];
  reasons.push(`Base ${tomorrowDay.toUpperCase()} (${base})`);
  if (weatherFactor !== 1) reasons.push(`${tomorrowWeather} (${weatherFactor > 1 ? "+" : ""}${Math.round((weatherFactor - 1) * 100)}%)`);
  if (eventFactor !== 1) reasons.push(`${tomorrowEvent.replace("_", " ")} (+${Math.round((eventFactor - 1) * 100)}%)`);
  if (selloutBoost > 0) reasons.push(`sold out at ${soldOutHour}:00 (+${selloutBoost} demand recovery)`);
  if (wasteAdjustment < 0) reasons.push(`trimmed ${Math.abs(wasteAdjustment)} from today's ${leftoverToday} leftovers`);
  if (usableCarryover > 0) reasons.push(`minus ${usableCarryover} carried over`);

  return {
    productId,
    name: product.name,
    unit: product.unit,
    targetDemand,
    usableCarryover,
    bakeQuantity,
    selloutBoost,
    wasteAdjustment,
    wastedUnits,
    wasteCostEur,
    potentialSavedEur,
    reason: reasons.join(" · "),
  };
}

/**
 * Compute ingredient usage for a bake plan and generate auto-orders if stock drops below threshold.
 */
export function evaluateInventoryAndAutoOrders(productPlans, currentInventory = DEFAULT_INVENTORY) {
  const usage = {};
  for (const plan of productPlans) {
    const prod = PRODUCTS[plan.productId];
    if (!prod) continue;
    for (const [ingKey, perUnit] of Object.entries(prod.ingredientsPerUnit)) {
      usage[ingKey] = (usage[ingKey] || 0) + plan.bakeQuantity * perUnit;
    }
  }

  const items = [];
  const autoOrders = [];
  let totalOrderCostEur = 0;

  for (const [ingKey, item] of Object.entries(currentInventory)) {
    const needed = Number((usage[ingKey] || 0).toFixed(2));
    const projectedAfterBake = Number((item.stock - needed).toFixed(2));
    const needsOrder = projectedAfterBake < item.minThreshold;
    const status = projectedAfterBake < 0 ? "critical" : needsOrder ? "low" : "ok";

    items.push({
      id: ingKey,
      name: item.name,
      unit: item.unit,
      currentStock: item.stock,
      neededTomorrow: needed,
      projectedAfterBake,
      minThreshold: item.minThreshold,
      status,
    });

    if (needsOrder) {
      const orderCostEur = Number((item.reorderQty * item.unitCostEur).toFixed(2));
      totalOrderCostEur += orderCostEur;
      autoOrders.push({
        ingredientId: ingKey,
        ingredientName: item.name,
        supplier: item.supplier,
        orderQty: item.reorderQty,
        unit: item.unit,
        estimatedCostEur: orderCostEur,
        reason: projectedAfterBake < 0
          ? `Shortage of ${Math.abs(projectedAfterBake)} ${item.unit} for tomorrow's bake`
          : `Drops to ${projectedAfterBake} ${item.unit} (below ${item.minThreshold} ${item.unit} minimum)`,
      });
    }
  }

  return {
    items,
    autoOrders,
    totalOrderCostEur: Number(totalOrderCostEur.toFixed(2)),
  };
}

/**
 * Full daily planning entry point.
 */
export function buildBakePlan({
  logs = [],
  tomorrowDay = "sat",
  tomorrowWeather = "dry",
  tomorrowEvent = "normal",
  inventory = DEFAULT_INVENTORY,
}) {
  const logMap = new Map(logs.map((l) => [l.productId, l]));
  const productPlans = Object.keys(PRODUCTS).map((productId) => {
    const log = logMap.get(productId) || {};
    return planProduct({
      productId,
      bakedToday: Number(log.bakedToday || 0),
      leftoverToday: Number(log.leftoverToday || 0),
      soldOutHour: log.soldOutHour ? Number(log.soldOutHour) : null,
      tomorrowDay,
      tomorrowWeather,
      tomorrowEvent,
    });
  });

  const inventoryReport = evaluateInventoryAndAutoOrders(productPlans, inventory);
  const totalBakeUnits = productPlans.reduce((s, p) => s + p.bakeQuantity, 0);
  const totalCarryoverUnits = productPlans.reduce((s, p) => s + p.usableCarryover, 0);
  const totalWasteCostEur = Number(productPlans.reduce((s, p) => s + p.wasteCostEur, 0).toFixed(2));
  const totalPotentialSavedEur = Number(productPlans.reduce((s, p) => s + p.potentialSavedEur, 0).toFixed(2));

  return {
    tomorrowDay,
    tomorrowWeather,
    tomorrowEvent,
    products: productPlans,
    inventory: inventoryReport,
    summary: {
      totalBakeUnits,
      totalCarryoverUnits,
      totalWasteCostEur,
      totalPotentialSavedEur,
      autoOrderCount: inventoryReport.autoOrders.length,
    },
  };
}

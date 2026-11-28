// Verified wrapper for cases/cases.json and checks/run-cases.mjs.
// Runs the Christkindlesmarkt Bake Planner rules in site/planner.js
// and returns flat, exact values so every business rule is automatically verified.
import { planProduct } from "./planner.js";

export function quote(input) {
  const result = planProduct(input);
  return {
    targetDemand: result.targetDemand,
    usableCarryover: result.usableCarryover,
    bakeQuantity: result.bakeQuantity,
    selloutBoost: result.selloutBoost,
    wasteAdjustment: result.wasteAdjustment,
    wasteCostEur: result.wasteCostEur,
  };
}

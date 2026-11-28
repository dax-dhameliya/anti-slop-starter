// Check: the real cases.
// Runs every case in cases/cases.json through the business rules and compares
// the result with the answer the business owner confirmed.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { quote } from "../site/quote.js";
import * as planner from "../site/planner.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

// Every helper a case can name with "helper". A case without "helper" tests the quote.
// Nested results are flattened ("Brezen.baked") so each expected value is one plain number or text.
function flatten(value, prefix = "", out = {}) {
  for (const [key, inner] of Object.entries(value || {})) {
    const name = prefix ? `${prefix}.${key}` : key;
    if (inner && typeof inner === "object" && !Array.isArray(inner)) flatten(inner, name, out);
    else out[name] = inner;
  }
  return out;
}
export const HELPERS = {
  quote,
  bakePlan: planner.bakePlan,
  applyDay: planner.applyDay,
  ingredientNeeds: planner.ingredientNeeds,
  reorder: planner.reorder,
  parseNotes: (input) => flatten(planner.parseNotes(input.text, input.products)),
  nextSteps: (input) => {
    const steps = planner.nextSteps(input);
    return { count: steps.length, first: steps[0] ? steps[0].id : "none", overdue: steps.filter((s) => s.overdue).length };
  },
};

export function readCases(text) {
  let cases;
  try {
    cases = JSON.parse(text);
  } catch (error) {
    return {
      cases: null,
      problem:
        `cases/cases.json is not valid JSON: ${error.message}. ` +
        `Most often a comma is missing between two cases, or there is one too many after the last case.`,
    };
  }
  if (!Array.isArray(cases)) {
    return { cases: null, problem: "cases/cases.json must be a list of cases inside [ ]." };
  }
  return { cases, problem: null };
}

// helper: the function under test for every case. The self-test passes a broken one on purpose.
// Without it, each case is run through the helper it names (default: quote).
export function runCases(helper = null) {
  let text;
  try {
    text = readFileSync(join(root, "cases", "cases.json"), "utf8");
  } catch (error) {
    return { passed: 0, total: 0, problems: [`cases/cases.json cannot be opened: ${error.message}`] };
  }
  const { cases, problem } = readCases(text);
  if (problem) return { passed: 0, total: 0, problems: [problem] };
  if (cases.length === 0) {
    return { passed: 0, total: 0, problems: ["cases/cases.json has no cases. A helper with no cases is unchecked."] };
  }

  const problems = [];
  const seen = new Set();
  let passed = 0;
  cases.forEach((c, index) => {
    const label = c && c.name ? c.name : `case ${index + 1}`;
    if (!c || typeof c !== "object") {
      problems.push(`${label}: this entry is not a case. A case looks like { "name": ..., "input": ..., "expected": ..., "confirmedBy": ... }`);
      return;
    }
    if (!c.name || String(c.name).trim() === "") {
      problems.push(`${label}: "name" is empty. Every case needs a name, so a failure can be traced.`);
      return;
    }
    if (seen.has(c.name)) {
      problems.push(`${label}: two cases have this name. Names must be different.`);
      return;
    }
    seen.add(c.name);
    if (!c.confirmedBy || String(c.confirmedBy).trim() === "") {
      problems.push(`${label}: "confirmedBy" is empty. Who in the business confirmed this answer?`);
      return;
    }
    if (!c.input || typeof c.input !== "object") {
      problems.push(`${label}: "input" is missing.`);
      return;
    }
    if (!c.expected || typeof c.expected !== "object" || Object.keys(c.expected).length === 0) {
      problems.push(`${label}: "expected" is empty. What is the right answer?`);
      return;
    }
    const run = helper || HELPERS[c.helper || "quote"];
    if (!run) {
      problems.push(`${label}: "helper" is "${c.helper}", but there is no such helper. Known: ${Object.keys(HELPERS).join(", ")}`);
      return;
    }
    let actual;
    try {
      actual = run(c.input);
    } catch (error) {
      problems.push(`${label}: the helper stopped with an error: ${error.message}`);
      return;
    }
    const wrong = Object.entries(c.expected).filter(([key, want]) => !actual || actual[key] !== want);
    if (wrong.length === 0) {
      passed += 1;
    } else {
      for (const [key, want] of wrong) {
        const got = actual && key in actual ? actual[key] : "nothing (the helper has no such result)";
        problems.push(`${label}: ${key} should be ${want}, the helper says ${got}`);
      }
    }
  });
  return { passed, total: cases.length, problems };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const result = runCases();
  console.log(`Real cases: ${result.passed} of ${result.total} correct`);
  for (const p of result.problems) console.log(`  WRONG  ${p}`);
  process.exit(result.problems.length === 0 ? 0 : 1);
}

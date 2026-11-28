#!/usr/bin/env node
// Basic CI checks that work out of the box: no packages, Node only.
// Run locally with: node tools/basic-ci.mjs
// On a pull request, set BASE_REF to the target branch (the workflow does this).
import { execSync } from "node:child_process";
import { readFileSync, statSync } from "node:fs";

const MAX_BYTES = 1_000_000;
const SECRET_PATTERNS = [
  ["Anthropic API key", /sk-ant-[A-Za-z0-9_-]{20,}/],
  ["OpenAI-style API key", /\bsk-[A-Za-z0-9]{32,}\b/],
  ["GitHub token", /\b(ghp|gho|ghs|ghu)_[A-Za-z0-9]{30,}\b|github_pat_[A-Za-z0-9_]{30,}/],
  ["AWS access key", /\bAKIA[0-9A-Z]{16}\b/],
  ["Private key", /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
];
const SKIP_SECRET_SCAN = new Set(["tools/basic-ci.mjs"]);

const git = (cmd) => execSync(`git ${cmd}`, { encoding: "utf8" }).trim();
const files = git("ls-files").split("\n").filter(Boolean);
const problems = [];
let passed = 0;

function check(name, fn) {
  const before = problems.length;
  fn();
  const found = problems.length - before;
  console.log(`${found ? "FAIL" : "ok  "}  ${name}${found ? ` (${found})` : ""}`);
  if (!found) passed++;
}

check("JSON files are valid", () => {
  for (const f of files.filter((f) => f.endsWith(".json"))) {
    try { JSON.parse(readFileSync(f, "utf8")); }
    catch (e) { problems.push(`${f}: not valid JSON (${e.message})`); }
  }
});

check("No secrets in the code", () => {
  for (const f of files) {
    if (SKIP_SECRET_SCAN.has(f)) continue;
    let text;
    try { text = readFileSync(f, "utf8"); } catch { continue; }
    text.split("\n").forEach((line, i) => {
      for (const [label, re] of SECRET_PATTERNS) {
        if (re.test(line)) problems.push(`${f}:${i + 1}: looks like a secret (${label}). Remove it and rotate it.`);
      }
    });
  }
});

check("No .env files committed", () => {
  for (const f of files) {
    const name = f.split("/").pop();
    if (name === ".env" || (name.startsWith(".env.") && name !== ".env.example")) {
      problems.push(`${f}: environment files hold secrets. Remove it and add it to .gitignore.`);
    }
  }
});

check(`No file over ${MAX_BYTES / 1_000_000} MB`, () => {
  for (const f of files) {
    const size = statSync(f).size;
    if (size > MAX_BYTES) problems.push(`${f}: ${(size / 1_000_000).toFixed(1)} MB. Large files do not belong in the repo.`);
  }
});

const base = process.env.BASE_REF;
if (base) {
  check("Pre-PR review passed for this code", () => {
    let review;
    try { review = readFileSync("REVIEW.md", "utf8"); }
    catch { problems.push("REVIEW.md is missing. Run /pre-pr-review in Claude Code before opening the PR."); return; }
    const verdict = review.match(/^Verdict:\s*(\w+)/m)?.[1];
    const sha = review.match(/^Reviewed:\s*([0-9a-f]{7,40})/m)?.[1];
    if (verdict !== "PASS") { problems.push(`REVIEW.md verdict is ${verdict ?? "missing"}, not PASS.`); return; }
    if (!sha) { problems.push("REVIEW.md has no 'Reviewed: <sha>' line."); return; }
    try { git(`merge-base --is-ancestor ${sha} HEAD`); }
    catch { problems.push(`The reviewed commit ${sha.slice(0, 7)} is not part of this branch.`); return; }
    const changed = git(`diff --name-only ${sha} HEAD`).split("\n").filter(Boolean).filter((f) => f !== "REVIEW.md");
    if (changed.length) problems.push(`Code changed after the review: ${changed.join(", ")}. Run /pre-pr-review again.`);
  });
}

console.log("");
if (problems.length) {
  for (const p of problems) console.log(`  WRONG  ${p}`);
  console.log(`\nRESULT: basic CI FAILED. Not done yet.`);
  process.exit(1);
}
console.log(`RESULT: basic CI passed (${passed} checks)`);

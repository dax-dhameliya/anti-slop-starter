// The Claude Code hook. Claude Code runs this by itself (see .claude/settings.json):
//   after every file edit   -> Claude is told straight away when a check breaks
//   before Claude says done -> Claude is sent back to work while a check is red
// Exit code 2 is how a hook tells Claude Code "blocked, here is why".
// If the checks cannot run at all, that also blocks: unknown is not done.
import { readFileSync } from "node:fs";

const mode = process.argv[2] || "edit";

let event = {};
try {
  event = JSON.parse(readFileSync(0, "utf8") || "{}");
} catch {
  event = {};
}

let result;
try {
  const { runAll } = await import("./all.mjs");
  result = runAll();
} catch (error) {
  result = { ok: false, report: `The checks could not run: ${error.message}\nRESULT: checks FAILED. Not done yet.` };
}

if (result.ok) process.exit(0);

if (mode === "stop" && event.stop_hook_active) {
  // Claude was already sent back once and the checks are still red.
  // Let the turn end so the person can step in; the pipeline still refuses to deploy.
  console.error("Checks are still failing after a retry. Stopping so a person can look.\n" + result.report);
  process.exit(0);
}

console.error(
  (mode === "stop"
    ? "You are not done: the checks are failing. Fix the cause, do not change the expected answers.\n"
    : "This edit broke a check. Fix the cause, do not change the expected answers.\n") + result.report,
);
process.exit(2);

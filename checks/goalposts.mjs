// Check: nobody moved the goalposts.
// Compares the cases with the last saved version. A confirmed answer may only change
// together with a new confirmation, and a case may only disappear if it is listed in
// cases/retired.json with who agreed. This stops the quiet fix: editing the right
// answer, or deleting the case, instead of fixing the helper.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { readCases } from "./run-cases.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const CASES = "cases/cases.json";

function git(args) {
  return execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
}
function tryGit(args) {
  try {
    return { ok: true, out: git(args) };
  } catch {
    return { ok: false, out: "" };
  }
}

// Which earlier version do we compare with?
//   in the pipeline: the version before this change
//   on a laptop:     the last commit (so unsaved edits are compared with it)
function findBaseline() {
  if (!tryGit(["rev-parse", "--is-inside-work-tree"]).ok) {
    return { text: null, note: "no version history here, nothing to compare with" };
  }
  if (!tryGit(["rev-parse", "--verify", "HEAD"]).ok) {
    return { text: null, note: "no saved version yet, nothing to compare with" };
  }
  const inPipeline = Boolean(process.env.GITHUB_ACTIONS);
  const wanted = (process.env.BASELINE_REF || "").trim();
  const refs = [];
  if (wanted && !/^0+$/.test(wanted)) refs.push(wanted);
  refs.push(inPipeline ? "HEAD~1" : "HEAD");

  for (const ref of refs) {
    if (!tryGit(["rev-parse", "--verify", `${ref}^{commit}`]).ok) continue;
    const shown = tryGit(["show", `${ref}:${CASES}`]);
    if (!shown.ok) return { text: null, note: "the cases file is new, nothing to compare with" };
    return { text: shown.out, note: null };
  }
  const commits = Number(tryGit(["rev-list", "--count", "HEAD"]).out || "0");
  if (commits <= 1) return { text: null, note: "this is the first version, nothing to compare with" };
  return { text: null, note: null, cannotCompare: true };
}

export function goalposts() {
  const baseline = findBaseline();
  if (baseline.cannotCompare) {
    return { compared: false, note: "", problems: ["the earlier version of the cases could not be read, so changes to confirmed answers cannot be ruled out."] };
  }
  if (baseline.text === null) return { compared: false, note: baseline.note, problems: [] };

  const before = readCases(baseline.text).cases;
  if (!before) return { compared: false, note: "the earlier cases file was not readable, nothing to compare with", problems: [] };

  let nowText;
  try {
    nowText = readFileSync(join(root, CASES), "utf8");
  } catch {
    return { compared: true, note: "", problems: ["cases/cases.json is gone. The cases are the proof; they cannot be removed."] };
  }
  const now = readCases(nowText).cases;
  if (!now) return { compared: false, note: "the cases file is not readable (see the real cases check)", problems: [] };

  let retired = [];
  const retiredPath = join(root, "cases", "retired.json");
  if (existsSync(retiredPath)) {
    try {
      retired = JSON.parse(readFileSync(retiredPath, "utf8"));
    } catch (error) {
      return { compared: true, note: "", problems: [`cases/retired.json is not valid JSON: ${error.message}`] };
    }
    if (!Array.isArray(retired)) retired = [];
  }
  const retiredOk = new Set(
    retired.filter((r) => r && r.name && r.agreedBy && String(r.agreedBy).trim() !== "").map((r) => r.name),
  );

  const problems = [];
  const nowByName = new Map(now.filter((c) => c && c.name).map((c) => [c.name, c]));
  for (const old of before) {
    if (!old || !old.name) continue;
    const current = nowByName.get(old.name);
    if (!current) {
      if (!retiredOk.has(old.name)) {
        problems.push(
          `"${old.name}" was removed. A case may only go if the business agrees: list it in cases/retired.json with "name" and "agreedBy".`,
        );
      }
      continue;
    }
    const answerChanged =
      JSON.stringify(old.expected) !== JSON.stringify(current.expected) ||
      JSON.stringify(old.input) !== JSON.stringify(current.input);
    if (answerChanged && String(old.confirmedBy) === String(current.confirmedBy)) {
      problems.push(
        `"${old.name}": the input or the confirmed answer changed, but "confirmedBy" did not. If the business really changed it, say who confirmed the new answer. If not, fix the helper instead.`,
      );
    }
  }
  return { compared: true, note: "", problems };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const result = goalposts();
  console.log(
    result.problems.length > 0
      ? "Confirmed answers: CHANGED without a new confirmation"
      : result.compared
        ? "Confirmed answers: none changed without a new confirmation"
        : `Confirmed answers: not compared (${result.note})`,
  );
  for (const p of result.problems) console.log(`  MOVED  ${p}`);
  process.exit(result.problems.length === 0 ? 0 : 1);
}

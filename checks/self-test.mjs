// Check: the checks themselves.
// A check that cannot fail is not a check. Before trusting a green result, this proves
// that a helper giving no answers is caught, and that known slop is flagged.
import { fileURLToPath } from "node:url";
import { runCases } from "./run-cases.mjs";
import { findSlop } from "./slop-scan.mjs";

export function selfTest() {
  const problems = [];

  const withBrokenHelper = runCases(() => ({}));
  if (withBrokenHelper.total > 0 && withBrokenHelper.passed > 0) {
    problems.push(
      `a helper that returns no answers still passed ${withBrokenHelper.passed} of ${withBrokenHelper.total} cases. The case check has been weakened.`,
    );
  }
  if (findSlop("Lorem ipsum dolor sit amet").length === 0) {
    problems.push("the slop scan no longer flags filler text. The slop scan has been weakened.");
  }
  if (findSlop("A painting quote in ten seconds.").length > 0) {
    problems.push("the slop scan flags ordinary text. It would cry wolf.");
  }
  return { problems };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const result = selfTest();
  console.log(result.problems.length === 0 ? "Self-test: the checks can still fail" : "Self-test: FAILED");
  for (const p of result.problems) console.log(`  BROKEN ${p}`);
  process.exit(result.problems.length === 0 ? 0 : 1);
}

---
name: pre-pr-review
description: Review your changes with a fresh pair of eyes before you open a pull request. Use when the user says "review", "ready for a PR", "open a PR", or before running gh pr create.
---

# Pre-PR review

A second look before anything goes to a pull request. One reviewer, fresh context, a short written verdict. The basic CI refuses a pull request without a passing review.

## Steps

1. **Checks first.** Run the project's checks (see README). If any check is red, stop and fix that first. A review of red code is wasted.

2. **Get the diff.** Run `git fetch origin main` and then `git diff origin/main...HEAD`. If the diff is empty, there is nothing to review: say so and stop.

3. **Ask one fresh reviewer.** Start one subagent. Give it only the diff and the contents of `CLAUDE.md`, nothing from this conversation. Ask it to read every changed hunk and answer these four questions, with the file and line for each problem:
   - **Does it do what it says?** Compare the change with the commit messages.
   - **Did it move the goalposts?** An expected answer changed, a case deleted, or a check, the hook or the pipeline weakened.
   - **Did it make something up?** A price, rule or source with no case or person behind it.
   - **Is anything left behind?** TODO, placeholder text, debug output, a password or key.

   Each problem gets a severity: **HIGH** (wrong result, broken rule from CLAUDE.md, secret) or **LOW** (style, naming, small clean-up).

4. **Check the HIGH findings yourself.** Open the code at each line. Keep a finding only if it really holds. Drop the rest, and say why.

5. **Write `REVIEW.md`** in the project root, exactly in this shape:

   ```
   # Pre-PR review

   Reviewed: <the full sha of HEAD, from git rev-parse HEAD>
   Date: <today>
   Verdict: PASS
   Reviewer: fresh subagent

   ## Findings
   - LOW site/quote.js:12 the variable name `x` says nothing
   ```

   `Verdict: PASS` only when no HIGH finding is left. Otherwise `Verdict: BLOCK`.

6. **BLOCK?** Fix the HIGH findings, commit, and run this review again from step 1. Never change the verdict by hand.

7. **PASS?** Commit `REVIEW.md` on its own (`git add REVIEW.md && git commit -m "Pre-PR review: PASS"`). Commit nothing else after it, or the review no longer matches the code and CI will refuse the PR. Then open the pull request.

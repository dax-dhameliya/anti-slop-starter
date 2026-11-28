# Rules for working in this project

## 🏆 Hackathon Context — Nuremberg
This is a hackathon project solving real-life business problems with AI.
Owner: dax-dhameliya | Repo: github.com/dax-dhameliya/anti-slop-starter
Live site: dax-dhameliya.github.io/anti-slop-starter

## The one rule

Nothing is done until `node checks/all.mjs` says `RESULT: all checks passed`.
Run it yourself before you say you are finished. A hook runs it too.

## Stack & tools available
- **Runtime:** Node.js v24 (no framework needed, plain JS/HTML/CSS)
- **Deploy:** GitHub Pages via pipeline (auto-deploys on push to main)
- **MCP servers active:** filesystem, github-mcp, puppeteer
- **Push live:** `git add . && git commit -m "msg" && git push`

## How to build a new feature
1. Add a test case in `cases/cases.json` with the expected correct answer first
2. Run `node checks/all.mjs` — watch it fail (proves test is real)
3. Build the feature in `site/` until all checks pass
4. Commit and push — auto-deploys in ~30 seconds

## Site structure
- `site/index.html` — the UI (edit this for your project's frontend)
- `site/quote.js` — the business logic (replace with your own logic)
- `site/style.css` — the styles
- `site/app.js` — event wiring
- `cases/cases.json` — verified test cases
- `checks/all.mjs` — runs everything

## What you must not do
- Do not change an `expected` value or delete a case to make a check pass
- Do not leave filler text in `site/`: no "Lorem ipsum", no "TODO", no "coming soon"
- Do not weaken or remove checks, the hook or the pipeline
- Do not invent prices, rates, or business rules — ask the human first

## When adding AI features
- Keep API keys out of `site/` files (they are public on GitHub Pages)
- Call AI APIs from a backend if needed, or use client-side API calls with env vars
- Always add a test case that verifies the AI output is correct before shipping

## Quick commands
```bash
node checks/all.mjs          # run all checks
node checks/run-cases.mjs    # run only business logic tests
node checks/slop-scan.mjs    # scan for filler text
git add . && git commit -m "feat: your change" && git push  # deploy
```

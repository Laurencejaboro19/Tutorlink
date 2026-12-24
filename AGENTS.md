<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# TutorLink rules

Read `docs/SAFEGUARDS.md` before planning a change and `docs/CONVENTIONS.md` before writing code. In short:
inspect first, extend instead of replacing, show the owner a plan for large changes and for every
migration, make a restore point, and never remove or hide a working feature without the owner's clear
yes. All checks in `.github/workflows/checks.yml` must pass.

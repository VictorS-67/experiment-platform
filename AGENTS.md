# Working in experiment-platform

Config-driven experiment/survey platform for academic research. SvelteKit 5 + Supabase + Tailwind + Zod. One deployment serves unlimited experiments defined by JSON configs.

The rules live in the documents below; read each one when its condition holds.

- `README.md`: what the platform does, its quick start and its deployment. Read it before changing a setup or deployment step.
- `GLOSSARY.md`: the terms of the domain. Use them in code, docs, issues and pull requests.
- `docs/adr/`: the decisions and their reasons. Read those that touch the task before proposing a change that contradicts one.
- `docs/ARCHITECTURE.md`: how the app is built and where things are. Read "Architecture" and "Key files" at the start of a task, and "Phase types" before changing a review or timeline phase. Read "Pitfalls" before changing code or tests: each entry is a mistake that already cost a session.
- `CONTRIBUTING.md`: participant data, local setup, the checks, branches, commits, the pull request body, the review and the merge. Read it before the first commit on a branch, and before writing an issue or a review. Read "Local setup" before running anything that reaches Supabase.
- `docs/SCHEMA.md`: the experiment config schema and the widget types. Read it before writing a config or changing `src/lib/config/schema.ts`, which is the authoritative reference.

## Agent skills

### Issue tracker

GitHub issues on `VictorS-67/experiment-platform`, through the `gh` CLI. See `docs/agents/issue-tracker.md`.

### Triage labels

The five default labels: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: `GLOSSARY.md` at the repo root and `docs/adr/`. See `docs/agents/domain.md`.

### Review page

The part of the skill `review-page` is `scripts/review/`. Read `docs/agents/review-page.md` before making a review page for an open decision, and when `scripts/review/part.test.ts` fails.

### PR body

Load `mattpocock-skills:pr` before writing a PR body, for the forms of the Change outline's views and of before-and-after evidence. `CONTRIBUTING.md` holds the sections and their order.

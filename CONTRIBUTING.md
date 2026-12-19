# Contributing to experiment-platform

How a change reaches `main`: the participant data, the local setup, the checks, the branch, the commits, the pull request body, the review and the merge. It applies to the maintainer as much as to an agent.

## Participant data

What participants give an experiment (their registration data, their responses, their audio) is research data about people. It stays in the database and on the machine: none of it enters a commit, a pull request, an issue or a file attached to one.

- **The exports are gitignored**: `backup-*.json`, `*-responses-*.json`, `*.csv` and `configs/`, the exported experiment configs. Stage files by name (`git add <path>`), and read `git status` before each commit.
- **A test fixture is made up, never copied from a participant.** The config fixtures under `tests/e2e/fixtures/` are anonymized.
- **The E2E suite runs against a local Supabase only.** The `tests/e2e/fixtures.ts` safety guard refuses any non-local `PUBLIC_SUPABASE_URL` (override only with `E2E_ALLOW_REMOTE=yes-i-know-what-im-doing` for disposable test projects). Don't disable it.

## Local setup

- `.env` — online Supabase credentials (gitignored, used by default; `.env.example` lists the keys)
- `.env.local-db` — local Supabase overrides (gitignored, used by `dev:local`). Create it before the first `dev:local`, with `PUBLIC_SUPABASE_URL`, `PUBLIC_SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE_KEY` from `supabase status`: without it, `dev:local` reaches the online database.

`npm run dev` hits the online DB. `npm run dev:local` hits local Supabase at `http://127.0.0.1:54321`. Run `supabase start` before using the local mode. Both serve the app at `http://localhost:5173/`.

`node scripts/seed.js [config-file]` inserts experiment configs into Supabase; its header gives the usage. It refuses a URL that is not local without `--allow-remote`.

`node scripts/sync-remote-to-local.js [--storage]` copies all remote data to local Supabase and creates a local admin (`debug@local.dev` / `Debug1234!`). Run `supabase start` first. It first deletes every local row of `experiments`, `participants`, `responses`, `file_uploads`, `experiment_config_versions`, `pending_invites`, `experiment_collaborators` and `admin_users`. With `--storage`, it also copies the `experiments` storage bucket and sets the local one to private (`public: false`), to match production.

## Checks

The `CI` workflow (`.github/workflows/ci.yml`) runs on every pull request and on every push to `main`. Its job `check-and-test` runs `npm ci`, then `npm run check`, `npm run test`, `npm run check-configs:fixtures` and `npm run build`. Its job `e2e` runs after it: it starts a local Supabase, which applies every migration, and runs `npm run test:e2e`. Run the same checks by hand, from the root of the checkout, before each push:

```bash
npm run check
npm run test
npm run check-configs:fixtures
npm run build
```

Then the E2E suite, against a local Supabase:

```bash
supabase start                          # starts Postgres + GoTrue + Storage in Docker
npx playwright install --with-deps chromium   # once per machine: the browser the suite drives
eval "$(supabase status -o env)"        # exports API_URL, ANON_KEY, SERVICE_ROLE_KEY
# .env.local-db holds local overrides — update it if your local keys change
export PUBLIC_SUPABASE_URL=$API_URL PUBLIC_SUPABASE_ANON_KEY=$ANON_KEY SUPABASE_SERVICE_ROLE_KEY=$SERVICE_ROLE_KEY
npm run test:e2e                        # boots dev server via webServer + runs specs
supabase stop
```

Stop `npm run dev` before the suite: outside CI, Playwright reuses a server already on port 5173, and that one reaches the online database. Run these commands in a shell of their own: the exports stay set, `dotenv` keeps a variable already set, and `npm run check-configs` would then read the local database.

### Testing principles

When writing E2E specs OR briefing an agent to write them:

1. **Test like a real admin or participant.** Click visible nav links, don't `page.goto('/admin/…')`. Fill fields by their on-screen label, not testids. If the real user would land on the list and click through, the spec does the same.
2. **Verify through the UI, not the DB.** Setup + teardown can use the service-role client (faster, deterministic). But assertions that a feature works must read what a user would see — the list page, the toast, the rendered value. DB checks are supporting evidence on top, not a substitute.
3. **Cover what a real user could actually do.** Beyond the happy path: rename, hit Cancel halfway, reload mid-edit, paste malformed JSON, invite yourself, open in two tabs.
4. **Run headed when iterating.** Three options, in order of usefulness:
   - **Interactive UI** (best for stepping through): `npx playwright test --ui tests/e2e/...` — Playwright's official interactive runner with built-in step/replay/speed controls.
   - **Continuous run at watchable speed**: `./scripts/pw.js --headed --slowmo=200 tests/e2e/...` (or `npm run pw -- --headed --slowmo=200 tests/e2e/...`). The `pw` wrapper translates `--slowmo=N` (which Playwright doesn't expose at the CLI) into the `launchOptions.slowMo` config option via the `PW_SLOWMO` env var.
   - **Plain headed**: `npx playwright test --headed tests/e2e/...` — full speed, just visible.

   CI runs headless. If a page renders weirdly, you need to actually see it.
5. **Run `npm run check` and `npm run test` before claiming done.** Specs that pass at runtime can still ship TS errors that block CI.

### Schema migration runbook

Before merging any change to [src/lib/config/schema.ts](src/lib/config/schema.ts) that could invalidate stored configs (renaming a field, adding a required field without a default, tightening an enum, etc.), run the three-layer verification:

1. **Layer 1 — local check against prod data**:
   ```
   npm run check-configs
   ```
   Reads every row in `experiments` (via `.env` Supabase creds), applies migration rules from [scripts/migrate-configs-rules.ts](scripts/migrate-configs-rules.ts), re-validates against the current Zod schema. Exit code 0 = clean; exit code 1 = at least one config can't be auto-migrated.

2. **Layer 2 — CI fixture check** (always runs in CI):
   ```
   npm run check-configs:fixtures
   ```
   Same logic against every experiment config fixture under `tests/e2e/fixtures/`, the shapes the E2E suite exercises. Catches regressions against KNOWN config shapes without needing prod creds in CI.

3. **Layer 3 — pre-deploy gate** (not built): would require Supabase service-role key in deploy-env secrets.

If `check-configs` exits 1, triage:
- **Option A**: add a migration rule in `scripts/migrate-configs-rules.ts` so the failing shape transforms into the new schema. Test the rule via `migrate-configs.test.ts`. Re-run `check-configs`. If clean, run `npm run migrate-configs:write` to apply.
- **Option B**: write a one-shot SQL UPDATE migration for the affected experiment(s) in `supabase/migrations/`. Document in the migration's commit message which experiment(s) were touched and why.
- **Option C**: reject the schema change. If too many configs would need manual fixes, the schema change is wrong (or premature).

When prod gains a genuinely novel config shape (rare — quarterly), add an anonymized fixture of it under `tests/e2e/fixtures/` so Layer 2 keeps catching regressions. No script dumps one from prod yet.

### The code

**Root-cause fixes, not band-aids.** When a bug surfaces, find the underlying cause and fix it there, even if the fix touches more files than the symptom. Avoid quick patches — special-case branches, suppressed warnings, `if this weird input then ...` guards — that mask the real problem and accumulate as scar tissue. If the proper fix is genuinely too large for the current change, document the trade-off explicitly in the commit message or a `# TODO:` rather than papering over it silently.

**Every table has row-level security enabled.** The server works with the service-role key, which bypasses it; the anon key, which the browser holds, reaches only what a policy allows. A migration that creates a table enables row-level security on it in the same file.

## Branches and pull requests

Every change reaches `main` through a pull request, and nothing is pushed to `main` directly. No ruleset on GitHub holds this, so it holds by the rule.

- **One branch per change, from `main`**, named by intent: `feat/timeline-pair-phase`, `fix/ci-e2e`, `docs/contributing`.
- **Open the pull request as a draft on the first push.** Mark it ready when the list below is done.
- **Link the issue.** When the change has one, the body says `Closes #N`. GitHub acts on it only when the pull request merges into `main`: a stacked one closes its issue once it is retargeted to `main` and merged.
- **A change that builds on an open one may be stacked on its branch.** GitHub deletes a merged branch automatically (since 2026-12-18) and then retargets the next pull request to `main`.
- **Vercel deploys a preview of each pull request** and posts its link as a comment. Which database a preview reaches is set in the project's settings on Vercel, which the repository does not hold.

Before a pull request is marked ready:

- the `CI` workflow is green on the finished branch, a change to docs alone included;
- after a `git fetch`, `git diff origin/main...HEAD --stat` names no export or other file of "Participant data";
- a change to `src/lib/config/schema.ts` that could invalidate stored configs went through the schema migration runbook, and the body says what `npm run check-configs` reported;
- `README.md`, `docs/SCHEMA.md` and `docs/ARCHITECTURE.md` describe what the branch changes as the branch leaves it, and a bug that cost a session has its entry in "Pitfalls";
- the branch is rebased on the branch it targets;
- the review below has ended, and its fixes are in.

## Commits

Each commit is one logical step that leaves the tests passing. A fix and its test are one commit.

The subject is `type(scope): subject`, the scope optional, at most 72 characters, as in the maintainer's other repositories:

```
feat(timeline): run pair trials with jsPsych
fix(admin): count every chunk past the 1000-row cap
docs(contributing): name the checks CI runs
```

The types are `feat`, `fix`, `refactor`, `test`, `docs`, `chore` and `ci`. The scope is the area changed: a route group (`admin`, `participant`), a folder of `src/lib/` (`timeline`, `server`, `config`), `e2e`, `db` for a migration, or a document. Subjects take this form since 2026-12-19; the commits before that date have plain sentences.

The body, when there is one, gives the reason: the bug's mechanism, the constraint, the alternative that was rejected. The diff already says what. A blank line separates it from the subject, and each of its paragraphs is one line. A commit carries no trailer such as `Co-Authored-By:`.

## The pull request body

The body is written to Victor, who decides from its first lines how much attention the pull request needs. It shows the shape of the change, since the diff already holds its detail. It has four sections, in this order:

- **Needs your eyes on**: first, one item on what the change reaches (participants, the admin dashboard, the stored configs, the database) and what Victor still does for it to take effect, such as applying a migration to the online database or running `npm run migrate-configs:write`. Then the decisions taken while building, the risks, and what was not checked. Each item opens with one bold sentence. "None." when there is nothing.
- **Why**: the reason for the change, in one or two sentences.
- **Change outline**: the shape of the change as the smallest views that show it, each next to one short sentence: a diff-sketch, a config shape, a component tree, a call tree, pseudocode, a shallow file tree. A list of files covers only what the views leave out.
- **Evidence**: before and after. For a fix, the test that failed and now passes. For a visible change, a screenshot of the page, with the experiment config and the viewport. Then the commands run and what they showed, and what was not run.

## The review before ready

Every pull request is reviewed before it is marked ready, by someone who did not write it: a person, or an agent of another model than the author's, in a fresh session that holds none of the author's notes. The reviewer reads the diff against `main` (`git diff origin/main...HEAD`), or, for a pull request stacked on an open one, against the branch it is stacked on, with the issue and the pull request body, which says what the change must do when there is no issue, and checks that:

- the change does what the issue asks, or the body when there is no issue, and the tests show it;
- the diff holds nothing of "Participant data": no export, no credential, and no participant's data pasted into a test, a fixture, a doc or the body;
- it brings back no pitfall of `docs/ARCHITECTURE.md`, "Pitfalls";
- the browser still writes to no table or bucket of Supabase, every admin route that touches one experiment still guards it with `requireExperimentAccess`, and `/admin/backup`, which touches all of them, still checks the platform role `admin` instead (`docs/ARCHITECTURE.md`, "Architecture");
- a migration that creates a table enables row-level security on it ("The code");
- a change to the config schema that could invalidate stored configs went through the schema migration runbook ("Checks");
- the docs describe what the branch changes as the branch leaves it;
- each claim in the Evidence names the command or the test that shows it.

Round 1 is two reviews of the same diff, in parallel, each in a fresh session of its own, and the two are one round. A pull request that changes only prose, and no rule text (text that states a rule that a contributor or a check follows, wherever it is), gets one. A fault that both reviews raise is one finding, fixed once if it gets a fix, and it blocks if either triage blocks.

Each finding is triaged by how realistic it is: a **regression** breaks something that worked, a **likely** defect is one that realistic use will hit, a **theoretical** one needs a contrived input, and a **judgement** call is a choice, not a defect. A regression or a likely defect blocks. A finding whose place is the record around the change, such as the pull request body or a commit message, never blocks, whatever its triage: the author corrects the record where it is, rewriting a commit message rather than adding a commit, and no round checks it.

The reviewer reports, and the author commits the fixes. Each regression and each likely defect not on the record is fixed by a commit on top of the branch, whose message says which finding it answers. The fix answers the fault the finding names, in every case it covers and in every place that states it, with the fewest words. It names under "Needs your eyes on" any choice it makes, and it makes no other change. A theoretical finding gets no fix: it becomes a note on the issue, or under "Needs your eyes on" when the pull request has no issue, since a fix is a change and a change calls for a new round. A judgement call goes to "Needs your eyes on". An author who disagrees with a finding does not fix it, and says why there.

The rounds after round 1 are fix-checks, each in a fresh session. In place of the branch's diff, a fix-check reads the findings of the round before but those on the record, the author's account of each and the diff of the fix commits, and answers per finding `answered`, `unanswered`, `broke` or `not fixed`, with a `broke:` line for each break that the fix commits made and no finding names. `not fixed` answers a finding that got no fix by the rules above (a theoretical one, a judgement call, or one the author declined with the reason under "Needs your eyes on"), and does not block; a blocking finding that the fixes leave standing otherwise is `unanswered`. An `unanswered` or `broke` answer blocks, and so does a `broke:` line; after the first fix-check, the author fixes each as above. A second fix-check's findings are the first's `unanswered` and `broke` answers and its `broke:` lines, each written as a finding with the author's account. The review ends at the first round that leaves nothing that blocks. A fix to prose that does exactly what its finding asks, and changes no code, no test and no rule text, needs no new round: when every fix of a round is of that kind, the review ends with them.

The cap is round 1 and two fix-checks, for every pull request, rule text included. After the second fix-check, the review ends, and what it leaves open gets no fix: the author says under "Needs your eyes on" what the rounds found and what is still open, and asks Victor what comes next, and the pull request is marked ready once the list before ready is done. Each further round needs Victor's word.

## Merging

Victor merges, and chooses the method for each pull request. An agent stops at ready. GitHub deletes the branch after the merge; the author removes the worktree and the local branch.

## Issues

Planned work is tracked as GitHub issues, one per change. The repository is public: an issue holds nothing of "Participant data", and a security weakness goes to Victor privately, not to an issue. `docs/agents/issue-tracker.md` says how the agent skills use the tracker.

## Prose

Markdown prose is never hard-wrapped: each paragraph and each list item is one line, and the editor wraps it. The same holds for a commit body and a pull request body.

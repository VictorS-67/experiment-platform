# Architecture

Config-driven experiment/survey platform for academic research. SvelteKit 5 + Supabase + Tailwind + Zod. One deployment serves unlimited experiments defined by JSON configs.

## Architecture

- **Config-driven**: Experiment config (JSON → Zod → JSONB in Postgres) defines everything — registration, phases, stimuli, widgets, tutorials, completion
- **Two auth systems**: Participants use custom session tokens (httpOnly cookies); admins use Supabase Auth verified against `admin_users` table
- **Per-experiment collaborator roles**: Admins are not granted access to all experiments. Each experiment has rows in `experiment_collaborators(experiment_id, user_id, role)` where role ∈ {owner, editor, viewer}. Every admin route guards its experiment via `requireExperimentAccess(locals.adminUser, experimentId, minRole)` from `$lib/server/collaborators`; `/admin/backup`, which exports every experiment, checks the platform role `admin` instead. Owners can invite by email through `pending_invites` (claimed at next login)
- **Server-only mutations**: Browser never writes to a Supabase table or bucket directly; the reset-password page calls Supabase Auth alone. The app uses the anon key only to read active experiment configs and for Supabase Auth; service role key handles all CRUD. Row-level security gives the anon key, signed in or not, no more: the one policy in `supabase/migrations/` lets it read active experiments, and none lets it write
- **Svelte 5 runes**: `$state` class stores in `.svelte.ts`, `$props()`, `$derived`/`$derived.by`, `$effect`, `$bindable`
- **Co-located tests**: `*.test.ts` files next to source (Vitest); E2E specs under `tests/e2e/` (Playwright, requires local Supabase)
- **Migrations**: Sequential, numbered files in `supabase/migrations/`
- **Audit + error logs**: Mutating admin actions write to `admin_audit_log`; unhandled 500s write to `error_log` via `reportError()` from `$lib/server/errors`
- **Platform backup**: `/admin/backup` streams the experiments, participants and responses of the whole platform batch by batch (`paginate()` from `$lib/server/pagination`), so memory stays bounded. It leaves out the participants' `session_token`, so a leaked backup cannot take over a live session, and each call writes a `backup.export_all` row to `admin_audit_log`. A researcher exports one experiment from `/admin/experiments/[id]/data/export`
- **Postgres-backed rate limiter**: `checkRateLimit(ip, endpoint, ...)` in `$lib/server/rate-limit` calls the `rate_limit_check` RPC — survives serverless cold starts
- **Optimistic locking**: Config saves and rollbacks pass `expected_updated_at` through the `upsert_config_with_version` RPC; conflicts surface as `P0004` and become a 409 with the "modified by another admin" toast
- **CSP via SvelteKit nonces**: `kit.csp` mode `'auto'` — `script-src` is nonce-bound, no `unsafe-inline` in script-src

## Phase types

A phase is `stimulus-response`, `review` or `timeline`. The review and timeline phases work as below; the stimulus-response phase is the default path of the phase page, and its pitfalls are under "Pitfalls".

### Review phases

A review phase (`type: 'review'`) references another phase via `reviewConfig.sourcePhase`:

1. Server loads the source phase's responses AND the review phase's own responses
2. Client filters source responses (removes empty ones if `reviewConfig.filterEmpty: true`)
3. Each source response is displayed with:
   - The original stimulus (video/image/etc.) via `StimulusRenderer`
   - The original response data (text values, formatted timestamps)
   - A **replay button** for timestamp pairs — seeks video to start time, auto-pauses at end time via `timeupdate` event listener (`reviewConfig.replayMode: 'segment'`, the default; `'full-highlight'` plays the whole stimulus and highlights the segment)
4. The participant fills in review-specific widgets from `reviewConfig.responseWidgets`
5. The review response is saved with the source response's UUID as the `stimulus_id`
6. Completion modal works the same as stimulus-response phases

### Timeline phases

A timeline phase (`type: 'timeline'`) runs its trials with jsPsych, on [TimelinePhase.svelte](../src/lib/components/participant/TimelinePhase.svelte). The phase route ([+page.svelte](../src/routes/e/[slug]/[phaseSlug]/+page.svelte)) sends it there; every other phase type goes to [StimulusPhasePage.svelte](../src/lib/components/participant/StimulusPhasePage.svelte). Its only trial type is `pair`:

1. [order.ts](../src/lib/timeline/order.ts) builds the participant's order from the seed `participantId|phaseId`: practice first, then the trials shuffled, sides at random (unless `randomizeSides: false`), each repeat after its original, at least `repeatMinDistance` trials later (at least 1), with the sides swapped. When the list is too short for that distance, the repeat goes last. Practice steps and main steps are numbered in their own orders (`position`).
2. The page skips the trials already saved, so a reload resumes at the first unanswered pair. When the participant changes the language, the texts on screen change and the trial goes on.
3. jsPsych and the [pair plugin](../src/lib/timeline/pair-plugin.ts) load in the browser only ("Pitfalls", "jsPsych loads in the browser only").
4. Each pair shows two [stick-figure players](../src/lib/timeline/motion-player.ts) on one clock. The participant answers with a button or ←/→. The response time, and the minimum viewing time before the buttons wake, leave out the time the tab was hidden. A held key, or an arrow key pressed in a select, an input or a text area, does not answer.
5. Each answer is saved before the next pair starts: one row per trial, `stimulus_id` = trial id, `response_data` = `{ left, right, chosen, side, rt, hidden_ms, position, role, kind, pred }`. A failed save shows an error and a retry button.
6. The save endpoint parses the stored timeline for its defaults, checks the answer's shape ([pair-answer.ts](../src/lib/timeline/pair-answer.ts)) and adds `role`, `kind` and `pred` from the config. A retried save of a trial already saved returns the first row: the first answer wins.

## Collaborator invites

An owner invites a collaborator by email; the invite never shows the owner a sign-in link (ADR 0004). The invitee gets in one of these ways:

- **Email-link path — fresh invitee** (Supabase `auth.users` row does NOT yet exist for this email): `inviteCollaboratorByEmail` calls `auth.admin.inviteUserByEmail`, which creates the auth row and emails an invite link. Clicking it → Supabase's hosted invite handler signs them in via OTP → bounces to `/admin/login?claim=...#access_token=...&type=invite` → login page short-circuits to `/admin/reset-password?claim=...#fragment` → they set a password → `/admin/login?claim=...&reset=success` → sign in → `claimInvitesForUser` runs and the collaborator row is created.
- **Email-link path — already-registered invitee** (auth row exists, e.g. from a prior unclaimed invite): `inviteUserByEmail` would reject with "already registered". `sendInviteOrRecoveryEmail` falls back to `auth.resetPasswordForEmail` with `redirectTo` pointing at `/admin/reset-password?claim=...`. Clicking the recovery email lands them DIRECTLY on the password-set page (Supabase puts `type=recovery` in the fragment, which the page already handles). Same end-state: `/admin/login?claim=...&reset=success` → sign in → invite claims.
- **Resend** uses the same branching: `resendPendingInvite` looks up the auth user and calls `sendInviteOrRecoveryEmail` with the right `isExistingUser` flag — so a resend sends the right kind of email, invite or recovery, whether or not the user has been created yet. When the mailer is down, it cannot send either.
- **Manual claim-URL path (rare)**: invitee was given just the claim URL (no email) — they land on `/admin/login?claim=...` with no fragment, see the "you've been invited" banner that points them at **Forgot password?**, request a reset email through the platform's own forgot-password endpoint, set a password through the same `/admin/reset-password` page, then sign in.
- **Admin-driven, from the Supabase dashboard**: an admin of the Supabase project sends the invite or recovery email by hand (`README.md`, "When email is down"). It goes through the same mailer, so it helps only when the fault is on the platform's side.

Revoking a pending invite also deletes the orphaned `auth.users` row when safe (no other pending invites for the email AND no `admin_users` row), so a re-invite for the same email starts cleanly.

## Key files

| What | Where |
|------|-------|
| Config schema + types | `src/lib/config/schema.ts` |
| Auth middleware + security | `src/hooks.server.ts` |
| Participant data layer | `src/lib/server/data.ts` |
| Admin data layer | `src/lib/server/admin.ts` |
| Collaborator access control | `src/lib/server/collaborators.ts` |
| Audit log helper | `src/lib/server/audit.ts` |
| Error reporting abstraction | `src/lib/server/errors.ts` |
| Postgres-backed rate limiter | `src/lib/server/rate-limit.ts` |
| Phase route (dispatches on `phase.type`) | `src/routes/e/[slug]/[phaseSlug]/+page.svelte` |
| Stimulus phase page (main survey UI: stimulus-response and review phases) | `src/lib/components/participant/StimulusPhasePage.svelte` |
| Timeline phase (jsPsych pair trials, order, answer check, stick-figure player) | `src/lib/components/participant/TimelinePhase.svelte`, `src/lib/timeline/` |
| Save endpoint | `src/routes/e/[slug]/[phaseSlug]/save/+server.ts` |
| Admin config editor | `src/lib/components/admin/ConfigEditor.svelte` |
| Response-save service (validation, audio upload, payload assembly) | `src/lib/services/response-save.ts` |
| Phase-page leaf components | `src/lib/components/participant/{GatekeeperPrompt,BreakModal,BlockProgress}.svelte` |
| Custom video scrubber (play/pause, slider, time, markers) | `src/lib/components/stimuli/MediaScrubber.svelte` |
| Replay controller (segment + full-highlight playback) | `src/lib/utils/replay.ts` |
| Tutorial popover side rules (extracted from TutorialOverlay for testability) | `src/lib/utils/tutorial-placement.ts` |
| Supabase result helper (`unwrap`, `unwrapVoid`) | `src/lib/server/db.ts` |
| Toast composable + component | `src/lib/utils/toast.svelte.ts`, `src/lib/components/admin/Toast.svelte` |
| `use:enhance` helpers (`preserveFields`, `withLoadingFlag`) | `src/lib/utils/enhance.ts` |
| Admin display helpers (`configTitle`, `localized`, `STATUS_COLORS`, `participantName`) | `src/lib/utils/admin-display.ts` |
| Admin date formatters (`formatDate`, `formatDateTime`) | `src/lib/utils/format-date.ts` |
| Reusable admin components (FormInput, ConfirmationModal, AddButton, RemoveButton) | `src/lib/components/admin/` |
| Storage script utility (`listAll`) | `scripts/storage-utils.js` |
| E2E fixtures + helpers | `tests/e2e/fixtures.ts`, `tests/e2e/seed.ts` |
| Measurement and pictures for a review page (`docs/agents/review-page.md`) | `scripts/review/` |

## Pitfalls

Each entry is a mistake that already cost a session, with the reason the code is the way it is.

### `$derived` vs `$derived.by`
- `$derived(expr)` — simple reactive expression: `let x = $derived(a + b)`
- `$derived.by(() => {...})` — computed block that returns a value
- `$derived(() => {...})` (with arrow returning object) returns a **function**, not the computed value. Always use `$derived.by` for blocks.

### `$derived` over `$state` + `$effect`
Prefer `$derived` for computed values. Using `$state` initialized by `$effect` causes one frame of stale data (render happens before effect runs).

### Tailwind arbitrary values
`h-[calc(...)]` can be unreliable in Tailwind 4. Prefer inline `style` attribute for dynamic sizing.

### `Math.random()` in reactivity
Never use `Math.random()` inside `$derived.by` — it re-executes on every reactive update, reshuffling items. Use `seededShuffle()` from `$lib/utils` with a stable seed.

### Review phases use response UUIDs
Review phase `stimulusId` is the source response UUID, not a stimulus item ID. The save endpoint skips stimulus existence validation for `phase.type === 'review'`.

### `update({ reset: false })` in `use:enhance`
SvelteKit's `update()` calls `form.reset()` by default. Always pass `{ reset: false }` to preserve field values.

### `$effect` + `form` timing
After `update({ reset: false })`, `form` updates before `data` refreshes. Don't read `data` in a `$effect` triggered by `form?.success`.

### `$state` proxy mutations
Pass `$state` objects as props — children mutate the same proxy directly. Never `structuredClone(prop)` + callback + reassign.

### `redirect()` throws
SvelteKit `redirect()` throws internally. In try/catch: `if (isRedirect(err)) throw err`.

### Buttons in forms
All `<button>` inside `<form>` need explicit `type="button"` or `type="submit"` (HTML defaults to submit).

### `{@const}` placement
Must be an immediate child of `{#each}`, `{#if}`, `{:else}` blocks — not inside HTML elements within those blocks.

### Audit log writes must precede the cascade
`admin_audit_log.experiment_id` is a FK with `ON DELETE SET NULL`. The set-null rule fires when the parent is **later** deleted; inserting a child row that references an already-deleted parent violates the FK at INSERT time. So in delete actions, call `audit(...)` BEFORE `deleteExperiment(...)`. The audit row survives the subsequent cascade with a null `experiment_id` but intact `admin_user_id` / `action`.

### Round-robin participant ranking
`getParticipantIndex` in `$lib/server/data` ranks by `registered_at` ASC (with id tie-break for same-`now()` bulk inserts), NOT by lexicographic UUID. Latin-square / round-robin distributions depend on this. If you need to add a new ranking-based feature, reuse this function rather than reading `id` order.

### Config dirty-state comparison
The Save Config indicator (`●`) compares against a canonical key-sorted JSON of `data.experiment.config`, not raw stringify. Postgres JSONB doesn't preserve key order on read AND Zod fills in defaults on parse — naive `JSON.stringify` comparison shows phantom dirty state forever. Re-sync `configJson` / `configState` from `data.experiment.config` inside the `enhance` callback after `await update({ reset: false })`.

### Gatekeeper `gateMode` state machine
The stimulus phase page derives `gateMode: 'engage' | 'continue'` from whether the current stimulus is done in the current chunk view (`chunkCompletion.has(currentItemId)`, see below). This drives two behaviors:
- **`gatePrompt`**: picks `phase.gatekeeperQuestion.subsequent` (if configured) when `gateMode === 'continue'`, otherwise `phase.gatekeeperQuestion.initial`. Resolves to `undefined` when the phase has no gatekeeper at all, or on a first encounter of a subsequent-only gate — that `undefined` is meaningful, and is what drives `resolveGateVisibility`.
- **`handleNo()`**: when `gateMode === 'continue'` → just advance to next stimulus, no DB write; when `gateMode === 'engage'` → write a skip row with JSON `null` per widget, then advance.

### `GatekeeperQuestion` schema shape
The gatekeeper uses a nested `{initial?, subsequent?}` shape — NOT the old flat `{text, yesLabel, noLabel}`. Flat configs must be migrated with `scripts/migrate-configs.ts` before deploying code that reads the new shape. The E2E fixture at `tests/e2e/fixtures/full-feature-config.json` and all prod configs must use the nested shape.

**Both prompts are optional, but at least one is required** (phase-level `superRefine`). Omitting `initial` gives a *subsequent-only* gate: no prompt on first encounter (widgets show immediately), gate after every save. That requires `allowMultipleResponses: true` — otherwise no re-prompt is ever reachable and the gate would silently never render, so the schema rejects it.

**Omitting `initial` means the phase writes no skip rows.** The initial gate's "No" is the only writer of the "shown but declined to engage" row, so "nothing to report" and "never reached" become indistinguishable in the exported data. That is an accepted, deliberate trade-off per phase — don't "fix" it by inventing a second skip affordance without an explicit ask.

**Branch on the resolved prompt, never on the object.** `resolveGateVisibility` in [gate-visibility.ts](../src/lib/utils/gate-visibility.ts) takes `hasGatePrompt` (did a prompt resolve for the *current* `gateMode`?) rather than "is a gatekeeper configured?". Those differ for a subsequent-only gate on a first encounter, and the markup guard uses `gatePrompt` too — branching on the object while the markup branches on the prompt renders a dead screen (gate shown, widgets hidden, nothing painted). The tutorial page has the same requirement and keys off `gatekeeperQuestion?.initial`, since it always demonstrates a first encounter.

`gatekeeperQuestion.skipToNext` was removed in 2026-07: never read at runtime since the initial commit, but exposed as a live admin checkbox. The migration rule strips it from stored configs.

### `select-or-other` field type — storage contract
The `select-or-other` registration field stores a **single string** in `registration_data[id]`: either a selected option's value string, or the participant's typed free-text when they chose "Other". The UI-only sentinel `__OTHER__` must NEVER be stored — it exists only in `SelectOrOtherField.svelte`'s local state to track which branch is active. When building analysis scripts, treat `registration_data[id]` as an opaque string; if the value matches no known option, it was typed free-text via the Other path.

### Skip rows write JSON null (not string)
Since the gatekeeper "No" handler fix, new skip rows store `null` (JSON null) per widget key — e.g. `{rating: null, comment: null}`. Legacy rows written before the fix may contain a string sentinel (e.g. `"null"`). Use `scripts/migrate-skip-rows.ts` to normalize legacy rows. When reading skip rows in analysis code, filter by `value IS NULL OR value = '<sentinel>'` until the normalization migration has run.

### Review phase widget lookup — branch on `phase.type`, not nullish coalescing
`phase.responseWidgets` is always `[]` (Zod default) even for review phases. Using `phase.responseWidgets ?? phase.reviewConfig?.responseWidgets` never reaches `reviewConfig.responseWidgets` because `[]` is not `null`/`undefined`. Always branch explicitly: `phase.type === 'review' ? phase.reviewConfig?.responseWidgets ?? [] : phase.responseWidgets ?? []`.

### `svelte.config.js` CSP and mode-specific env vars
`svelte.config.js` is evaluated as a Node.js module before Vite processes mode-specific env files. Using `process.env.PUBLIC_SUPABASE_URL` directly only sees the shell environment, not `.env.local-db`. The config uses `loadEnv(mode, cwd)` from `vite` to read the correct env for the active `--mode` flag. If you add new origins to the CSP that depend on env vars, use the same `env` object, not `process.env`.

### Gatekeeper click feedback requires `await tick()`
In `gateMode === 'continue'`, `handleNo()` is synchronous — setting and clearing `saving` in one pass. Svelte batches those updates and never flushes a DOM frame showing the intermediate state. Always `await tick()` after setting any visual-feedback state (e.g. `gatekeeperClicked`) before doing synchronous work that will immediately clear it.

### Sentinel `_`-prefix keys in `response_data` (Phase 8)
Beyond user-defined widget keys, the `response_data` JSONB blob holds system metadata under `_`-prefixed keys: `_chunk` (current chunk slug, injected by the client at every chunked save), `_timestamp` (legacy). Consumer convention: use the helpers in [`src/lib/utils/response-data.ts`](../src/lib/utils/response-data.ts) — `widgetEntries(rd)`, `widgetKeys(rd)`, `isAllNullResponse(rd)`. DO NOT hand-roll `Object.entries(rd).filter(...)` or `k !== '_timestamp'` — those are historical patterns that drifted out of sync across 7 sites before being consolidated. The save endpoint also uses `widgetKeys` to validate against widget IDs.

### `chunkCompletion` is the canonical "is done in current chunk view?"
After Phase 8, the stimulus phase page derives `chunkCompletion: Map<id, 'completed' | 'skipped'>` once. It's the source of truth for: progress bar count, StimulusNav button colors, block-info count, `gateMode`, `resetForCurrentItem`, first-incomplete landing, autoSkip duplicate-check, `checkCompletion` allDone test. For an anchor stimulus, only counts as done if a response with `_chunk === chunkSlug` exists.

`responseStore.completedStimuli` retains a GLOBAL "any rating, any chunk" semantic — used only by callers that genuinely want global state (skip-rule evaluation, the `allowRevisit=false` revisit guard for non-anchor stimuli). DO NOT use `completedStimuli` for chunk-aware checks; reach for `chunkCompletion` instead.

**Server-side equivalents**: when computing chunk completion in server code (`getChunkProgress` in `lib/server/admin.ts`, `resolveParticipantNextChunk` in `lib/server/chunk-routing.ts`), use the shared `isStimulusDoneInChunk(item, chunkSlug, responses)` helper from `lib/utils/response-data.ts` — same semantic as the client-side `chunkCompletion`. Same helper services the test-retest blinding `currentResponses` filter via `inScopeForChunk(...)`. **Strict on legacy data**: untagged anchor responses don't credit any chunk; the launch policy is "reset participants and re-run."

### Per-participant chunk traversal — never `chunks[0]`
Every chunk-aware code path that needs "the next chunk for this participant" goes through `resolveChunkOrder` (`src/lib/utils/index.ts`) or `resolveParticipantNextChunk` (`src/lib/server/chunk-routing.ts`). The raw `config.stimuli.chunking.chunks` array is only safe for: array-order checklist displays (admin chips), Zod parsing, the auto-generator output shape. Anywhere else, `chunks[0]` / `chunks[idx + 1]` is a bug — it ignores latin-square / random-per-participant rotation. Tutorial→survey redirect, phase-completion `nextChunkUrl`, admin "next chunk URL" link, and `/complete` page all go through the resolver.

### `getNextResponseIndex(stimulusId)` for multi-chunk anchor saves
Anchors recur across chunks; each rating creates a new `responses` row with incremented `response_index`. Hardcoding `responseIndex: 0` violates the `(participant_id, phase_id, stimulus_id, response_index)` unique constraint when an anchor gets skipped twice. Always pass `getNextResponseIndex(stimulusId)` — it returns `byStimulus.get(stimulusId).length` so each save gets a fresh index.

### Anchor blinding in saved-responses card
For test-retest reliability, the saved-responses card filters `currentResponses` to current-chunk-only when the stimulus is an anchor. Without this, prior-chunk anchor ratings would leak to the rater and bias their fresh judgment. Don't broaden this filter — the blinding is intentional.

### Admin UI is English-only by design
All admin pages (login, experiment list, settings, config editor, data export, participants, etc.) intentionally use hardcoded English strings rather than going through `i18n.platform()`. Reasons: (a) admins are a tiny audience, (b) translating would also require a pre-login language toggle (the current toggle lives in `Header.svelte`, post-auth), (c) the bilingual surface that matters is the participant-facing experience. If a future admin needs JA, this is a deliberate scope decision to revisit, not an oversight to silently fix in passing. **Do not** wire `i18n.platform()` into admin pages without an explicit ask.

### `unwrap()` / `unwrapVoid()` from `$lib/server/db.ts` is opt-in
These helpers eliminate the `if (error) { console.error; throw }` boilerplate, but only for the canonical "must succeed and must return data" case. Sites that branch on `error.code` (e.g. `23505` unique-violation, `P0004` optimistic-lock conflict, `P0005` last-owner) MUST stay inline so they can map to user-facing messages or 409s. The `auth.admin.listUsers()` site also stays inline — its return type is a discriminated union that doesn't satisfy `unwrap`'s `T | null` contract. Best-effort callers (audit log, rate limiter) deliberately swallow errors and must NOT use `unwrap`.

### `<Toast>` is single-toast-at-a-time by design
The `ToastState` rune class in `$lib/utils/toast.svelte.ts` holds at most one active toast — a later `.show()` call replaces the previous one and resets the 3-second timer. Stacking, fixed positioning, and ARIA live regions are explicitly out of scope; adding any of them is a feature change, not a refactor. The 8 admin pages plus `CollaboratorsPanel` all share this single-toast contract.

### `ConfirmationModal` magic phrase stays in English
The phrase the user must type to confirm a destructive action ("delete experiment", "reset data", "delete user") is intentionally NOT localized. UX rationale: the obscurity is the safety mechanism — typing 削除 is too easy to do accidentally. If a future admin language is added, this phrase stays in English.

### `parseStoredConfig()` defense-in-depth on config reads
Its docstring asks every path that returns a stored config to downstream code to call `parseStoredConfig()` first. Today the paths of `$lib/server/admin.ts` that store a config (create, update, clone, save, version rollback) call it, and the participant layout validates the config it loads with the schema; `getExperiment`, which the admin pages read, returns the stored config unparsed. Where a config is parsed, schema drift on JSONB reads is caught — a config that was valid when saved but no longer parses under the current schema fails loudly rather than silently rendering broken UI. Don't try to "optimize" by skipping this.

### Custom video scrubber owns the controls — don't re-add native `controls`
The `<video>` in [VideoPlayer.svelte](../src/lib/components/stimuli/VideoPlayer.svelte) intentionally has NO `controls` attribute. Participant-facing playback UI is rendered by [MediaScrubber.svelte](../src/lib/components/stimuli/MediaScrubber.svelte): play/pause, custom range slider that calls `media.fastSeek(t)` (Chrome/Safari) or `media.currentTime = t` (Firefox) on every input event, time readout, and a marker overlay. Reasons not to revert: Chrome's native scrubber doesn't seek live during drag (the participant's selected frame doesn't follow the thumb until release — fatal for a moment-picking task), and the seek pipeline coalesces requests so fast scrubs don't queue up decoder work the device can't drain. Audio stimuli still use native `<audio controls>` — no scrubber there, audio has no frame-following requirement.

The scrubber accepts a `markers?: ScrubberMarker[]` prop for visual start/end indicators on the timeline. Phase page + tutorial page derive markers from any active timestamp-range widget value (reusing the `value.split(',')` parse convention). [ReviewItemDisplay](../src/lib/components/review/ReviewItemDisplay.svelte) derives them from `parsed.timestamps` so the saved range is visible on the slider during review. Don't introduce a second marker parser — keep the parsing inline at the call site to match TimestampRangeWidget's own convention.

### Tutorial popover for `#stimulus-player` has a runtime overlay workaround
`#stimulus-player` wraps both the (passive) video frame AND the (interactive) scrubber. On narrow viewports Driver.js can't fit the popover beside or below/above the player and falls back to a viewport-centred placement — which lands directly on the scrubber, blocking the participant from operating it. Three layers of mitigation in [TutorialOverlay.svelte](../src/lib/components/tutorial/TutorialOverlay.svelte):

1. **Build-time `pickSide` rule** (in [tutorial-placement.ts](../src/lib/utils/tutorial-placement.ts)) — converts `bottom` → `top` for `#stimulus-player` targets so we hand Driver.js a placement that doesn't directly conflict with the scrubber.
2. **Runtime overlay** (`maybeOverlayPopoverOnPlayerTop`, runs in `onHighlighted`) — sniffs Driver.js's `driver-popover-arrow-none` class as a "no clean side fits" signal. When detected, pins the popover to the top of the viewport so it overlays only the (passive) video frame, leaving the scrubber clear.
3. **CSS readiness gate** — a scoped `:global(.driver-popover:not([data-tutorial-ready='true'])) { opacity: 0 !important }` rule paired with `animate: false` in the driver config. Without these, Driver.js's CSS animation overrides our inline `opacity:0` and the participant briefly sees the popover at the wrong (initial) position before our reposition runs. `onPopoverRender` strips the readiness attribute (Driver.js reuses the popover element across steps); `onHighlighted` re-applies it after our reposition.

This is load-bearing on three Driver.js implementation details: the `arrow-none` class name, callback timing, and `animate: false`. If Driver.js renames any of these, the runtime overlay silently breaks. The defensive E2E spec at [tests/e2e/participant/tutorial-narrow-viewport.spec.ts](../tests/e2e/participant/tutorial-narrow-viewport.spec.ts) catches that — it asserts the popover ends up at `y ≤ 32 px` on a 1024×720 viewport with a player inflated to 60vh-equivalent. Don't disable it.

### Tutorial page-load streams `signedUrls` and `firstChunkUrl`
[+page.server.ts](../src/routes/e/[slug]/tutorial/+page.server.ts) returns these as un-awaited promises so the intro modal renders synchronously while signed URL minting + chunk routing settle in the background. On Slow 3G this dropped time-to-modal from ~35 s to ~3 s. The page-svelte resolves the streamed `signedUrls` promise into `$state` via a `$effect`; `handleTutorialComplete` `await`s the streamed `firstChunkUrl` so navigation waits for it if the participant clicks Finish before it resolves. Don't switch back to `await`-on-the-server — that re-introduces the 35 s blank screen.

`signStimuliUrls` accepts an `idFilter` so the tutorial signs only the sample stimulus, not every stimulus in the experiment. Keep this filter on tutorial code paths.

### jsPsych loads in the browser only
`jspsych` reads `window` when its module loads, so a top-level import breaks server rendering of any page that imports it. [TimelinePhase.svelte](../src/lib/components/participant/TimelinePhase.svelte) imports `jspsych` and `$lib/timeline/pair-plugin` with `await import()` inside `onMount`, and only types at the top; the event names it needs at the top live in `$lib/timeline/events.ts`, which imports nothing. Keep it that way, and keep `$lib/config/schema.ts` free of imports that reach jsPsych: the `tsx` config scripts and the server load it.

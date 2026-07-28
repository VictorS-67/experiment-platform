# Optional gatekeeper `initial` prompt

**Date:** 2026-07-28
**Status:** Approved, ready for implementation planning

## Problem

A phase can configure a gatekeeper question that is shown before the response
widgets, in two variants: `initial` (first encounter with a stimulus) and
`subsequent` (the re-prompt after at least one response has been saved, reachable
only when `allowMultipleResponses: true`).

Researchers want the *subsequent* behaviour — "do you want to add another
response?" after each save — without the *initial* gate. Today that is
impossible: `subsequent` is only reachable through a configured
`gatekeeperQuestion`, and `initial` is required, so a first-encounter gate always
appears.

Removing `gatekeeperQuestion` entirely is not a workaround. It yields a different
(also useful, and already working) behaviour: the widgets reappear blank after
each save and the participant advances via the nav strip, with no prompt at all.

### Why it isn't already possible

The two conditions that decide whether a gate renders are written separately and
can disagree:

- `resetForCurrentItem` branches on whether a `gatekeeperQuestion` **object**
  exists (`src/routes/e/[slug]/[phaseSlug]/+page.svelte:423`).
- The markup branches on whether a **prompt** resolved for the current `gateMode`
  (`gatePrompt`, same file, `:1221`).

With `initial` omitted these disagree on a first encounter: the object exists so
the first branch hides the widgets and shows the gate, but `gatePrompt` is
`undefined` so the gate renders nothing. The participant gets a dead screen —
video, nav strip, no way to respond.

## Design

### 1. Schema (`src/lib/config/schema.ts`)

`GatekeeperQuestion.initial` becomes `GatePromptText.optional()`.

Two rules are added to the phase-level `.superRefine` that already exists at
`:322`:

1. `gatekeeperQuestion` present with neither `initial` nor `subsequent` → error.
   An empty gate object is always a config mistake.
2. `initial` omitted while `allowMultipleResponses` is `false` → error. Without
   re-prompting there is no subsequent encounter, so the gate would never render
   at all. A config that silently does nothing is the failure mode this change
   set is cleaning up (see `skipToNext` below), not one to introduce.

Neither rule can invalidate a stored config: `initial` is currently required, so
no existing config omits it.

The doc comment above `GatekeeperQuestion` records the accepted trade-off:
**omitting `initial` means the phase produces no skip rows.** The initial gate's
"No" is the only writer of the "shown but declined to engage" row
(`+page.svelte:474-484`). Without it, "nothing to describe" and "never reached"
are indistinguishable in the data. This is a deliberate per-phase choice by the
researcher, not an oversight.

### 2. Phase page — `resetForCurrentItem`

`gatePrompt` needs no change. It already resolves `engage → initial` (now
legitimately `undefined`) and `continue → subsequent ?? initial`.

Replace the branch at `:414-435` with:

```js
if (isReviewPhase) {
    showGatekeeper = false;
    showWidgets = !hasExistingResponses;
} else if (hasExistingResponses && !phase?.allowMultipleResponses) {
    // Revisiting a completed stimulus, re-answering disabled → the
    // "already answered" note renders instead (markup ~:1214).
    showGatekeeper = false;
    showWidgets = false;
} else if (gatePrompt) {
    // A prompt exists for the CURRENT gateMode — gate before widgets.
    showGatekeeper = true;
    showWidgets = false;
} else {
    // No prompt for this gateMode: either no gatekeeper at all, or
    // subsequent-only on a first encounter → widgets directly.
    showGatekeeper = false;
    showWidgets = true;
}
```

This makes `gatePrompt` the single source of truth for both the branch and the
render guard, so they cannot disagree. It also lifts the "already answered" case
out of the gatekeeper branch, where it was duplicated against the no-gatekeeper
`else`.

Reading `gatePrompt` inside `resetForCurrentItem` introduces no new reactive
dependency: `gatePrompt` derives from `gateMode` → `chunkCompletion`, which the
effect already tracks.

#### Behaviour matrix

`hasExistingResponses` is `chunkCompletion.has(currentItemId)`, which is exactly
the condition distinguishing `gateMode` `engage` from `continue`.

| Case | `gatePrompt` | Result | Status |
|---|---|---|---|
| Review phase | — | widgets unless answered | unchanged |
| Revisit completed, `allowMultipleResponses: false` | any | both hidden, "already answered" note | unchanged |
| Engage, `initial` present | `initial` | gate | unchanged |
| Engage, `initial` omitted | `undefined` | widgets | **new** |
| Continue + multiple, gatekeeper present | `subsequent ?? initial` | gate | unchanged |
| Continue + multiple, no gatekeeper | `undefined` | blank widgets | unchanged |
| Engage, no gatekeeper | `undefined` | widgets | unchanged |

### 3. Cleanup in `handleSave`

Delete the `showGatekeeper = true; showWidgets = false` assignment at `:530-535`.
That empties the `if` branch, so the remaining condition inverts:

```js
if (isReviewPhase || !phase.allowMultipleResponses) {
    advanceToNext();
}
```

Those lines are already overridden in every path: `handleSave` appends to
`responseStore.list`, which rebuilds the `chunkCompletion` derived map, which
re-runs the effect at `:374` and therefore `resetForCurrentItem`. Removing them
leaves `resetForCurrentItem` as the sole authority over gate/widget visibility.

Expected to be behaviour-neutral. To be confirmed by the E2E run rather than
assumed.

### 4. Admin editor (`src/lib/components/admin/config/PhasesSection.svelte`)

Mirror the existing "Subsequent encounter" pattern (`:255-277`) onto "First
encounter": its own Add/Remove control, fields rendered only when the sub-object
is present. The top-level `AddButton` at `:233` keeps seeding `initial`, so
creating a gatekeeper from scratch is unchanged.

### 5. Remove the no-op `skipToNext`

`GatekeeperQuestion.skipToNext` has existed since the initial commit and is never
read at runtime. Its intended meaning (per `docs/E2E_TESTING_PLAYBOOK.md:160`)
was that `false` would write the skip row without advancing; `handleNo` always
calls `advanceToNext()`. Its sibling `noResponseValue` was dropped during the
nest-gatekeeper migration, but `skipToNext` was carried forward
(`scripts/migrate-configs-rules.ts:239`).

It is removed rather than left alone because the admin editor exposes it as a
live checkbox (`PhasesSection.svelte:279`) — a researcher can toggle it and
expect a behaviour change that never comes. Its promised semantics ("stay on the
stimulus after declining") also conflict with the subsequent gate's "No", which
means "done, move on".

Sites to update:

- `src/lib/config/schema.ts:264` — field definition
- `src/lib/components/admin/config/PhasesSection.svelte:240` (seed) and `:279` (checkbox)
- `scripts/migrate-configs-rules.ts` — stop carrying it forward at `:239`, and
  extend the already-nested early-return at `:204-214` to drop it alongside
  `noResponseValue`. Without the second part, configs already migrated to the
  nested shape keep the stale key.
- `docs/SCHEMA.md:49`, `SUMMARY.md:196`, `docs/E2E_TESTING_PLAYBOOK.md:160`
- `tests/e2e/fixtures/tutorial-config.json:60`, `tests/e2e/fixtures/full-feature-config.json:60`
- `tests/e2e/participant/flows.spec.ts:172`, `tests/e2e/participant/phase-traversal.spec.ts:8`
- `scripts/migrate-configs.test.ts` — expectations at `:27, :41, :56, :77, :226`

No SQL migration is required. The schema uses no `.strict()`, so Zod strips the
unknown key on read; stored configs keep parsing and shed the key on next save.

## Testing

**Unit — `src/lib/config/schema.test.ts`**

- subsequent-only (`initial` omitted, `subsequent` present, `allowMultipleResponses: true`) parses clean
- `gatekeeperQuestion` with neither prompt → error
- `initial` omitted with `allowMultipleResponses: false` → error
- both prompts present → still parses (regression)

**Unit — `scripts/migrate-configs.test.ts`**

- `skipToNext` dropped from a legacy flat gatekeeper
- `skipToNext` dropped from an already-nested gatekeeper

**E2E — `tests/e2e/participant/phase-traversal.spec.ts`**

- subsequent-only config: first encounter shows widgets with no gate → save →
  subsequent gate appears → "Yes" returns blank widgets → "No" advances
- regression: a config with both prompts behaves exactly as before

**Before claiming done:** `npm run check`, `npm run test`, `npm run test:e2e`,
and `npm run check-configs` (Layer 1 of the schema migration runbook — this
change touches `schema.ts`).

## Out of scope

- Any replacement for the skip row lost when `initial` is omitted. Explicitly
  accepted: researchers who omit `initial` are declaring they do not need that
  signal.
- Renaming `subsequent`. Its meaning is unchanged and a rename would need a
  config migration for no benefit.

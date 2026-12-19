# A gatekeeper may omit its initial prompt

Researchers wanted the re-prompt after each save ("do you want to add another response?") without a gate on the first encounter. So `gatekeeperQuestion.initial` is optional (2026-07-28): a gatekeeper with a `subsequent` prompt alone shows the response widgets at once, and asks after each save. The schema refuses a gatekeeper with neither prompt, and one without `initial` in a phase without `allowMultipleResponses`, where no prompt would ever show (`src/lib/config/schema.ts`).

## Considered options

- **Remove the gatekeeper.** That gives another behaviour, which already works: the widgets come back blank after each save, and the participant moves on through the navigation, with no prompt.

## Consequences

- A phase without an initial prompt writes no skip rows: the initial prompt's "No" is their only writer. In its data, "nothing to report" and "never reached" look the same.

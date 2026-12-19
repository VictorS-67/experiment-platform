# A participant signs in with their email alone

Participants do not use Supabase Auth: a participant registers in an experiment with an email address, and comes back by entering the same address, with no password and no emailed link. The server then sets a fresh `session_token` in an httpOnly cookie, and replaces it at the first page load under `/e/` once it is 24 hours old (`src/routes/e/[slug]/auth/+server.ts`, `src/hooks.server.ts`). Participants are invited to each study and know whether they should register, and an emailed verification at every sign-in would be a much heavier step for them.

## Consequences

- Whoever knows a participant's email can resume that participant's session in that experiment.
- The sign-in answers whether an email is registered in the experiment: an email can be enumerated.
- Both are accepted for invited participants only. If the platform opens to participants who are not invited, this decision is reopened, for a sign-in by token.

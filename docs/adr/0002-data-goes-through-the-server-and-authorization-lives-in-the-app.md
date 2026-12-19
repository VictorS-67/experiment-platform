# Data goes through the server, and authorization lives in the app

The browser queries no table of Supabase and writes no table or bucket; it loads files from Supabase Storage only through signed URLs that the server makes. The server queries and writes the tables with the service-role key, which bypasses row-level security. The anon key reaches the database in one place, to read an active experiment's config in `src/routes/e/[slug]/+layout.server.ts`, and otherwise only calls Supabase Auth, for the admins.

So row-level security does not hold which admin may see which experiment: `requireExperimentAccess()` in `src/lib/server/collaborators.ts` does, and every admin route that touches one experiment calls it. The platform-wide backup (`/admin/backup`) touches every experiment, and checks instead that the admin has the platform role `admin`.

Row-level security stays enabled on every table, and gives the anon key, which every browser holds, no more than the app's own use: the one policy in `supabase/migrations/` lets any role read an active experiment, and none lets the anon key, signed in or not, write a table.

An admin who is not a collaborator on an experiment gets a 404, not a 403: the platform does not say that the experiment exists. A collaborator whose role is too low gets a 403.

## Consequences

- An admin route that forgets `requireExperimentAccess()` exposes the experiment to every admin: no database rule stops it.
- A migration that creates a table enables row-level security on it (`CONTRIBUTING.md`, "The code").

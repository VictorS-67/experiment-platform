# Security policy

## Report a vulnerability

Report a vulnerability privately, through GitHub: open the **Security** tab of this repository and choose **Report a vulnerability**. Do not report it in a public issue, a discussion or a pull request.

In the report, give:

- the route, the file or the migration where the weakness is;
- the steps that show it;
- what an attacker gets from it.

The maintainer answers in the advisory that the report opens.

## Supported versions

The platform has no releases. Fixes go to `main` only.

## Scope

In scope: the code of this repository and the migrations under `supabase/migrations/`.

Out of scope: the Supabase and Vercel settings of a deployment. The operator of each deployment holds them; "Deployment" in `README.md` lists the settings that the platform needs.

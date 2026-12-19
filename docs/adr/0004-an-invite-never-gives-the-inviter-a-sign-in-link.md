# An invite never gives the inviter a sign-in link

When an owner invites an email address that is not yet an admin's, the platform emails the invitee, through Supabase Auth, and shows the owner a claim URL, which carries no power to sign in. It never shows the owner a password-recovery or magic link, even when the email fails to send (`inviteCollaboratorByEmail` in `src/lib/server/collaborators.ts`). An address that is already an admin's becomes a collaborator at once, with no email and no URL.

An earlier version did show a recovery link when the mailer was rate-limited. With it, any owner could take over the account of any email that was not yet an admin, then reach other owners' experiments through it:

1. Owner-attacker invites `victim@example.com` to their own experiment.
2. Owner-attacker spams a few invites to burn the free-tier email rate limit (3-4/hour).
3. Subsequent invites return `recoveryUrl` (no email needed).
4. Owner-attacker uses the recovery URL to set a new password on victim's `auth.users` row — created by `inviteUserByEmail` even when email-send fails.
5. Owner-attacker logs in as victim. Their `claimInvitesForUser` runs and grants victim an `admin_users` row.
6. Any later invite of victim's email by another owner falls into the "added directly" branch (existing-admin shortcut) — granting owner-attacker access to that other experiment via victim's identity.

The hole affected only emails not yet in `admin_users`: existing admins were protected by the `if (existingUser && adminRow) return { kind: 'added' }` short-circuit. The ways an invitee still gets in are in `docs/ARCHITECTURE.md`, "Collaborator invites".

## Consequences

- A URL that the invite flow shows an admin is bound to the platform's `claim_token`, or reaches the invitee only by email.
- When email is down, an invitee waits for it, or an admin uses the Supabase dashboard by hand (`README.md`, "When email is down"). The platform's UI never offers that step: the dashboard's recovery email is the same primitive as the attack, and only the admins of the Supabase project, fewer and more trusted than the owners of experiments, can use it.
- A change to `inviteCollaboratorByEmail` or `resendPendingInvite` brings back no recovery or magic link that the inviting admin sees.

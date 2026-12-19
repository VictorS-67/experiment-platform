# An invite never gives the inviter a sign-in link

When an owner invites an email address that is not yet an admin's, the platform emails the invitee, through Supabase Auth, and shows the owner a claim URL, which carries no power to sign in. It never shows the owner a password-recovery or magic link, even when the email fails to send (`inviteCollaboratorByEmail` in `src/lib/server/collaborators.ts`). An address that is already an admin's becomes a collaborator at once, with no email and no URL.

An earlier version did show a recovery link when the mailer was rate-limited. With it, any owner could take over the account of any email that was not yet an admin, then reach other owners' experiments through it. `docs/SECURITY.md`, "Invite-flow privilege boundary", gives the attack and the ways an invitee still gets in when email fails.

## Consequences

- A URL that the invite flow shows an admin is bound to the platform's `claim_token`, or reaches the invitee only by email.
- When email is down, an invitee waits for it, or an admin uses the Supabase dashboard by hand (`docs/SECURITY.md`, "Recovering when email is unavailable").

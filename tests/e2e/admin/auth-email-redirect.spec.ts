import { test, expect } from '../fixtures';

/**
 * The local Supabase's Auth URLs (`[auth]` in supabase/config.toml) must let
 * an email link return to the dev server. GoTrue replaces a `redirectTo` that
 * its allow list does not match with the site URL, silently, so the check
 * reads the link out of the email in Mailpit (`[local_smtp]`).
 */

const MAILPIT_URL = process.env.MAILPIT_URL ?? 'http://127.0.0.1:54324';

async function verifyLinkSentTo(email: string): Promise<URL> {
	for (let attempt = 0; attempt < 20; attempt++) {
		const query = encodeURIComponent(`to:"${email}"`);
		const search = await fetch(`${MAILPIT_URL}/api/v1/search?query=${query}`);
		const { messages } = (await search.json()) as { messages: { ID: string }[] };
		if (messages.length > 0) {
			const message = await fetch(`${MAILPIT_URL}/api/v1/message/${messages[0].ID}`);
			const { HTML } = (await message.json()) as { HTML: string };
			const href = /href="([^"]*\/auth\/v1\/verify[^"]*)"/.exec(HTML)?.[1];
			if (href) return new URL(href.replaceAll('&amp;', '&'));
		}
		await new Promise((resolve) => setTimeout(resolve, 500));
	}
	throw new Error(`Mailpit holds no email with a verify link for ${email}`);
}

test.describe('Auth email redirects', () => {
	test('a password-reset email returns to the dev server', async ({ page, ctx }) => {
		const email = `reset-redirect-${Date.now()}@example.com`;
		const { data, error } = await ctx.supabase.auth.admin.createUser({
			email,
			password: `pw-${Date.now()}`,
			email_confirm: true
		});
		expect(error).toBeNull();

		try {
			const res = await page.request.post('/admin/forgot-password', {
				form: { email },
				headers: { Origin: 'http://localhost:5173' }
			});
			expect(res.status()).toBeLessThan(400);

			const link = await verifyLinkSentTo(email);
			expect(link.searchParams.get('redirect_to')).toBe(
				'http://localhost:5173/admin/reset-password'
			);
		} finally {
			await ctx.supabase.auth.admin.deleteUser(data.user!.id);
		}
	});
});

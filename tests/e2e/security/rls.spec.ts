import { createClient } from '@supabase/supabase-js';
import { test, expect } from '../fixtures';
import { seedExperiment, makeFullFeatureConfig } from '../seed';

/**
 * Row-level security: the anon key ships to every browser, so a table without
 * RLS is readable by anyone who opens the app. The active experiment is the
 * control: the anon client reaches it through its public policy, so an empty
 * result on admin_users comes from RLS, not from a broken client.
 */

test.describe('Row-level security', () => {
	test('the anon key cannot read admin_users', async ({ ctx }) => {
		const anon = createClient(process.env.PUBLIC_SUPABASE_URL!, process.env.PUBLIC_SUPABASE_ANON_KEY!, {
			auth: { autoRefreshToken: false, persistSession: false }
		});
		const seeded = await seedExperiment(makeFullFeatureConfig(`rls-${Date.now()}`), {
			supabase: ctx.supabase,
			status: 'active'
		});
		try {
			const experiment = await anon.from('experiments').select('id').eq('id', seeded.id);
			expect(experiment.error).toBeNull();
			expect(experiment.data).toEqual([{ id: seeded.id }]);

			const asService = await ctx.supabase.from('admin_users').select('user_id').eq('user_id', ctx.adminUserId);
			expect(asService.data).toEqual([{ user_id: ctx.adminUserId }]);

			const asAnon = await anon.from('admin_users').select('user_id').eq('user_id', ctx.adminUserId);
			expect(asAnon.error).toBeNull();
			expect(asAnon.data).toEqual([]);
		} finally {
			await ctx.supabase.from('experiments').delete().eq('id', seeded.id);
		}
	});

	test('a signed-in user who is not an admin cannot read admin_users or add themselves', async ({ ctx }) => {
		const email = `rls-user-${Date.now()}@example.com`;
		const password = `Rls-password-${Date.now()}`;
		const created = await ctx.supabase.auth.admin.createUser({ email, password, email_confirm: true });
		expect(created.error).toBeNull();
		const userId = created.data.user!.id;
		try {
			const user = createClient(process.env.PUBLIC_SUPABASE_URL!, process.env.PUBLIC_SUPABASE_ANON_KEY!, {
				auth: { autoRefreshToken: false, persistSession: false }
			});
			const signIn = await user.auth.signInWithPassword({ email, password });
			expect(signIn.error).toBeNull();

			const read = await user.from('admin_users').select('user_id').eq('user_id', ctx.adminUserId);
			expect(read.error).toBeNull();
			expect(read.data).toEqual([]);

			const insert = await user.from('admin_users').insert({ user_id: userId, role: 'admin' });
			expect(insert.error).not.toBeNull();
			const asService = await ctx.supabase.from('admin_users').select('user_id').eq('user_id', userId);
			expect(asService.data).toEqual([]);
		} finally {
			await ctx.supabase.from('admin_users').delete().eq('user_id', userId);
			await ctx.supabase.auth.admin.deleteUser(userId);
		}
	});
});

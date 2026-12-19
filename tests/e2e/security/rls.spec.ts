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
});

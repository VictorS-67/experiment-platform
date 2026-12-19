import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { test, expect } from '../fixtures';
import { seedExperiment, makeFullFeatureConfig } from '../seed';

/**
 * Row-level security: the anon key ships to every browser, so a table without
 * RLS is readable by anyone who opens the app. The active experiment is the
 * control: the anon client reaches it through its public policy, so an empty
 * result on admin_users comes from RLS, not from a broken client.
 *
 * Participants, responses and file uploads are written and read only through
 * the service-role client, so the anon key gets no row of them and adds none.
 * An insert that RLS refuses fails with 42501; any other error would mean the
 * probe row itself was invalid.
 */

function anonClient(): SupabaseClient {
	return createClient(process.env.PUBLIC_SUPABASE_URL!, process.env.PUBLIC_SUPABASE_ANON_KEY!, {
		auth: { autoRefreshToken: false, persistSession: false }
	});
}

async function seedParticipant(supabase: SupabaseClient, experimentId: string): Promise<string> {
	const { data, error } = await supabase
		.from('participants')
		.insert({ experiment_id: experimentId, email: `rls-participant-${Date.now()}@example.com` })
		.select('id')
		.single();
	expect(error).toBeNull();
	return data!.id as string;
}

test.describe('Row-level security', () => {
	test('the anon key cannot read admin_users', async ({ ctx }) => {
		const anon = anonClient();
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
			const user = anonClient();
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

	test('the anon key cannot add or read participants', async ({ ctx }) => {
		const anon = anonClient();
		const seeded = await seedExperiment(makeFullFeatureConfig(`rls-p-${Date.now()}`), {
			supabase: ctx.supabase,
			status: 'active'
		});
		try {
			const participantId = await seedParticipant(ctx.supabase, seeded.id);

			const read = await anon.from('participants').select('id').eq('id', participantId);
			expect(read.error).toBeNull();
			expect(read.data).toEqual([]);

			const email = `rls-anon-${Date.now()}@example.com`;
			const insert = await anon.from('participants').insert({ experiment_id: seeded.id, email });
			expect(insert.error?.code).toBe('42501');
			const asService = await ctx.supabase.from('participants').select('id').eq('email', email);
			expect(asService.data).toEqual([]);
		} finally {
			await ctx.supabase.from('experiments').delete().eq('id', seeded.id);
		}
	});

	test('the anon key cannot add, read or change responses', async ({ ctx }) => {
		const anon = anonClient();
		const seeded = await seedExperiment(makeFullFeatureConfig(`rls-r-${Date.now()}`), {
			supabase: ctx.supabase,
			status: 'active'
		});
		try {
			const participantId = await seedParticipant(ctx.supabase, seeded.id);
			const seededResponse = await ctx.supabase
				.from('responses')
				.insert({
					experiment_id: seeded.id,
					participant_id: participantId,
					phase_id: 'rls-phase',
					stimulus_id: 'rls-seeded',
					response_data: { answer: 'seeded' }
				})
				.select('id')
				.single();
			expect(seededResponse.error).toBeNull();
			const responseId = seededResponse.data!.id as string;

			const read = await anon.from('responses').select('id').eq('id', responseId);
			expect(read.error).toBeNull();
			expect(read.data).toEqual([]);

			await anon.from('responses').update({ response_data: { answer: 'changed' } }).eq('id', responseId);
			const afterUpdate = await ctx.supabase.from('responses').select('response_data').eq('id', responseId).single();
			expect(afterUpdate.data!.response_data).toEqual({ answer: 'seeded' });

			const insert = await anon.from('responses').insert({
				experiment_id: seeded.id,
				participant_id: participantId,
				phase_id: 'rls-phase',
				stimulus_id: 'rls-anon'
			});
			expect(insert.error?.code).toBe('42501');
			const asService = await ctx.supabase
				.from('responses')
				.select('id')
				.eq('participant_id', participantId)
				.eq('stimulus_id', 'rls-anon');
			expect(asService.data).toEqual([]);
		} finally {
			await ctx.supabase.from('experiments').delete().eq('id', seeded.id);
		}
	});

	test('the anon key cannot add or read file uploads', async ({ ctx }) => {
		const anon = anonClient();
		const seeded = await seedExperiment(makeFullFeatureConfig(`rls-f-${Date.now()}`), {
			supabase: ctx.supabase,
			status: 'active'
		});
		try {
			const participantId = await seedParticipant(ctx.supabase, seeded.id);
			const upload = {
				experiment_id: seeded.id,
				participant_id: participantId,
				widget_id: 'rls-widget',
				file_type: 'audio/webm'
			};
			const seededUpload = await ctx.supabase
				.from('file_uploads')
				.insert({ ...upload, storage_path: 'rls/seeded.webm' })
				.select('id')
				.single();
			expect(seededUpload.error).toBeNull();

			const read = await anon.from('file_uploads').select('id').eq('id', seededUpload.data!.id);
			expect(read.error).toBeNull();
			expect(read.data).toEqual([]);

			const insert = await anon.from('file_uploads').insert({ ...upload, storage_path: 'rls/anon.webm' });
			expect(insert.error?.code).toBe('42501');
			const asService = await ctx.supabase
				.from('file_uploads')
				.select('id')
				.eq('storage_path', 'rls/anon.webm');
			expect(asService.data).toEqual([]);
		} finally {
			await ctx.supabase.from('experiments').delete().eq('id', seeded.id);
		}
	});
});

import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { test, expect } from '../fixtures';
import { seedExperiment, makeFullFeatureConfig } from '../seed';

/**
 * Row-level security: the anon key ships to every browser, so a table without
 * RLS is readable by anyone who opens the app. In the first test the active
 * experiment is the control: the anon client reaches it through its public
 * policy, so an empty result on admin_users comes from RLS, not from a broken
 * client.
 *
 * Participants, responses and file uploads are written and read only through
 * the service-role client, so the anon key, signed in or not, gets no row of
 * them and adds none.
 * An insert that RLS refuses fails with 42501; any other error would mean the
 * probe row itself was invalid.
 */

function anonClient(): SupabaseClient {
	return createClient(process.env.PUBLIC_SUPABASE_URL!, process.env.PUBLIC_SUPABASE_ANON_KEY!, {
		auth: { autoRefreshToken: false, persistSession: false }
	});
}

async function seedRow(service: SupabaseClient, table: string, row: Record<string, unknown>): Promise<string> {
	const { data, error } = await service.from(table).insert(row).select('id').single();
	expect(error).toBeNull();
	return data!.id as string;
}

function seedParticipant(service: SupabaseClient, experimentId: string): Promise<string> {
	return seedRow(service, 'participants', {
		experiment_id: experimentId,
		email: `rls-participant-${Date.now()}@example.com`
	});
}

/** Seeds an active experiment, runs `fn` on it, and deletes it, with every row that cascades from it. */
async function withActiveExperiment(
	service: SupabaseClient,
	label: string,
	fn: (experimentId: string) => Promise<void>
): Promise<void> {
	const seeded = await seedExperiment(makeFullFeatureConfig(`rls-${label}-${Date.now()}`), {
		supabase: service,
		status: 'active'
	});
	try {
		await fn(seeded.id);
	} finally {
		await service.from('experiments').delete().eq('id', seeded.id);
	}
}

/**
 * Creates a user who is not an admin, signs them in with the anon key, runs `fn`
 * with that client, and deletes the user.
 */
async function withSignedInUser(
	service: SupabaseClient,
	fn: (user: SupabaseClient, userId: string) => Promise<void>
): Promise<void> {
	const email = `rls-user-${Date.now()}@example.com`;
	const password = `Rls-password-${Date.now()}`;
	const created = await service.auth.admin.createUser({ email, password, email_confirm: true });
	expect(created.error).toBeNull();
	const userId = created.data.user!.id;
	try {
		const user = anonClient();
		const signIn = await user.auth.signInWithPassword({ email, password });
		expect(signIn.error).toBeNull();
		await fn(user, userId);
	} finally {
		await service.from('admin_users').delete().eq('user_id', userId);
		await service.auth.admin.deleteUser(userId);
	}
}

/** A row the client cannot see comes back as no row, not as an error. */
async function expectReadsNothing(client: SupabaseClient, table: string, id: string): Promise<void> {
	const read = await client.from(table).select('id').eq('id', id);
	expect(read.error).toBeNull();
	expect(read.data).toEqual([]);
}

/** The insert fails with 42501, the code of a refusal by RLS, and the service role finds no such row. */
async function expectInsertRefused(
	client: SupabaseClient,
	service: SupabaseClient,
	table: string,
	row: Record<string, unknown>
): Promise<void> {
	const insert = await client.from(table).insert(row);
	expect(insert.error?.code).toBe('42501');
	let query = service.from(table).select('id');
	for (const [column, value] of Object.entries(row)) query = query.eq(column, value);
	const asService = await query;
	expect(asService.data).toEqual([]);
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
		await withSignedInUser(ctx.supabase, async (user, userId) => {
			const read = await user.from('admin_users').select('user_id').eq('user_id', ctx.adminUserId);
			expect(read.error).toBeNull();
			expect(read.data).toEqual([]);

			const insert = await user.from('admin_users').insert({ user_id: userId, role: 'admin' });
			expect(insert.error).not.toBeNull();
			const asService = await ctx.supabase.from('admin_users').select('user_id').eq('user_id', userId);
			expect(asService.data).toEqual([]);
		});
	});

	test('the anon key, signed in or not, cannot add or read participants', async ({ ctx }) => {
		await withSignedInUser(ctx.supabase, async (user) => {
			await withActiveExperiment(ctx.supabase, 'p', async (experimentId) => {
				const participantId = await seedParticipant(ctx.supabase, experimentId);
				for (const client of [anonClient(), user]) {
					await expectReadsNothing(client, 'participants', participantId);
					await expectInsertRefused(client, ctx.supabase, 'participants', {
						experiment_id: experimentId,
						email: `rls-probe-${Date.now()}@example.com`
					});
				}
			});
		});
	});

	test('the anon key, signed in or not, cannot add or read responses', async ({ ctx }) => {
		await withSignedInUser(ctx.supabase, async (user) => {
			await withActiveExperiment(ctx.supabase, 'r', async (experimentId) => {
				const participantId = await seedParticipant(ctx.supabase, experimentId);
				const response = { experiment_id: experimentId, participant_id: participantId, phase_id: 'rls-phase' };
				const responseId = await seedRow(ctx.supabase, 'responses', { ...response, stimulus_id: 'rls-seeded' });
				for (const client of [anonClient(), user]) {
					await expectReadsNothing(client, 'responses', responseId);
					await expectInsertRefused(client, ctx.supabase, 'responses', { ...response, stimulus_id: 'rls-probe' });
				}
			});
		});
	});

	test('the anon key, signed in or not, cannot add or read file uploads', async ({ ctx }) => {
		await withSignedInUser(ctx.supabase, async (user) => {
			await withActiveExperiment(ctx.supabase, 'f', async (experimentId) => {
				const participantId = await seedParticipant(ctx.supabase, experimentId);
				const upload = {
					experiment_id: experimentId,
					participant_id: participantId,
					widget_id: 'rls-widget',
					file_type: 'audio/webm'
				};
				const uploadId = await seedRow(ctx.supabase, 'file_uploads', { ...upload, storage_path: 'rls/seeded.webm' });
				for (const client of [anonClient(), user]) {
					await expectReadsNothing(client, 'file_uploads', uploadId);
					await expectInsertRefused(client, ctx.supabase, 'file_uploads', { ...upload, storage_path: 'rls/probe.webm' });
				}
			});
		});
	});
});

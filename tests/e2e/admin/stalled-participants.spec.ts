import { test, expect, loginAsAdmin } from '../fixtures';
import { seedExperiment, makeFullFeatureConfig } from '../seed';

/**
 * A7 — "stalled participants" panel on the admin data page.
 *
 * The point of the panel is to surface people who started and went quiet. The
 * regression it guards: completion must be measured by DISTINCT STIMULI
 * COVERED, not by response count. With allowMultipleResponses a participant can
 * produce more responses than there are stimuli while leaving most of the set
 * untouched — counting rows would mark them finished and hide them, which is
 * the exact opposite of what the panel is for.
 *
 * Also asserts the stimulus-coverage chart renders, since it shares the panel.
 */

const DAY = 86400 * 1000;

test.describe('A7 stalled participants', () => {
	test('flags heavy-but-incomplete responders and clears genuine finishers', async ({
		page,
		ctx
	}) => {
		await loginAsAdmin(page, ctx);

		// Single stimulus-response phase over 3 stimuli, multi-response enabled.
		const cfg = makeFullFeatureConfig(`a7-${Date.now()}`);
		cfg.phases = [cfg.phases[0]];
		cfg.phases[0].allowMultipleResponses = true;
		delete cfg.phases[0].skipRules;
		const stimulusIds = cfg.stimuli!.items.map((s) => s.id);
		expect(stimulusIds.length).toBe(3);

		const seeded = await seedExperiment(cfg, { supabase: ctx.supabase, status: 'active' });
		await ctx.supabase.from('experiment_collaborators').insert({
			experiment_id: seeded.id,
			user_id: ctx.adminUserId,
			role: 'owner'
		});

		const longAgo = new Date(Date.now() - 30 * DAY).toISOString();
		const mkParticipant = async (email: string) => {
			const { data, error } = await ctx.supabase
				.from('participants')
				.insert({ experiment_id: seeded.id, email, registration_data: {} })
				.select('id')
				.single();
			if (error) throw error;
			return data.id as string;
		};
		const addResponses = async (
			participantId: string,
			rows: Array<{ stimulusId: string; index: number }>
		) => {
			const { error } = await ctx.supabase.from('responses').insert(
				rows.map((r) => ({
					experiment_id: seeded.id,
					participant_id: participantId,
					phase_id: cfg.phases[0].id,
					stimulus_id: r.stimulusId,
					response_index: r.index,
					response_data: { rating: '3' },
					created_at: longAgo
				}))
			);
			if (error) throw error;
		};

		// (a) Heavy responder, thin coverage: 5 responses, but all on ONE
		//     stimulus out of 3. Response count (5) exceeds the stimulus count
		//     (3) — the old row-count heuristic would call this finished.
		const heavy = await mkParticipant(`a7-heavy-${Date.now()}@example.com`);
		await addResponses(
			heavy,
			[0, 1, 2, 3, 4].map((i) => ({ stimulusId: stimulusIds[0], index: i }))
		);

		// (b) Genuine finisher: exactly one response per stimulus.
		const done = await mkParticipant(`a7-done-${Date.now()}@example.com`);
		await addResponses(
			done,
			stimulusIds.map((id, i) => ({ stimulusId: id, index: i }))
		);

		// (c) Registered but never responded — not stalled, just not started.
		await mkParticipant(`a7-never-${Date.now()}@example.com`);

		// Navigate the way an admin does: list → experiment → Data.
        await page.goto('/admin/experiments');
		await page
			.getByRole('row', { name: new RegExp(seeded.slug, 'i') })
			.getByRole('link', { name: /^edit$/i })
			.click();
		await page.waitForURL(/\/admin\/experiments\/[0-9a-f-]+/);
		await page.getByRole('link', { name: /^data$/i }).first().click();
		await page.waitForURL(/\/data$/);

		// Exactly one stalled participant: the heavy-but-incomplete one.
		await expect(page.getByText(/stalled \(7\+ days inactive\)/i)).toBeVisible();
		await page.getByText(/show stalled participants/i).click();

		const stalledTable = page.locator('details table');
		await expect(stalledTable.getByRole('row')).toHaveCount(2); // header + 1
		await expect(stalledTable).toContainText('a7-heavy-');
		await expect(stalledTable).not.toContainText('a7-done-');
		await expect(stalledTable).not.toContainText('a7-never-');

		// The stimulus-coverage chart shares this panel and must still render.
		await expect(page.getByText(/stimulus response counts \(fewest first\)/i)).toBeVisible();
		// Its bars are keyed by stimulus id; the two untouched stimuli sort first.
		await expect(page.getByText(stimulusIds[1], { exact: true })).toBeVisible();
	});
});

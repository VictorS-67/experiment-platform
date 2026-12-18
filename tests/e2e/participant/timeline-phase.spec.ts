import { test, expect, loginAsAdmin } from '../fixtures';
import { seedExperiment, makeFullFeatureConfig } from '../seed';
import type { SupabaseClient } from '@supabase/supabase-js';

/**
 * P-TL — Timeline phase (jsPsych) with pair trials.
 *
 * A participant answers a practice pair, then the pairs; reloads halfway and
 * lands on the next unanswered pair; finishes and sees the phase's completion
 * text. The admin then exports the data and finds one row per pair, with the
 * chosen stimulus and the trial's role.
 */

const STORAGE_DIR = `e2e-timeline-${Date.now()}`;

/** A tiny stick figure in the player's format: the right hand moves forward. */
function tinyAnim(reach: number) {
	const joints = ['Hips', 'Spine3', 'Neck', 'Head', 'RightArm', 'RightHand', 'LeftUpLeg', 'LeftFoot', 'RightUpLeg', 'RightFoot'];
	const side = ['C', 'C', 'C', 'C', 'R', 'R', 'L', 'L', 'R', 'R'];
	const bones = [[0, 1], [1, 2], [2, 3], [1, 4], [4, 5], [0, 6], [6, 7], [0, 8], [8, 9]];
	const pose = (hand: number) => [
		[0, 0, 2.6], [0, 0, 3.6], [0, 0, 4.0], [0, 0, 4.3], [0, -0.5, 3.6], [hand, -0.5, 3.0],
		[0, 0.3, 2.5], [0, 0.3, 0], [0, -0.3, 2.5], [0, -0.3, 0]
	];
	const frames = [0, 1, 2, 3].map((i) => pose((reach * i) / 3)).flat(2).map((v) => Math.round(v * 1000));
	return { fps: 30, n_frames: 4, duration_s: 0.1, scale: 1000, joints, side, bones, frames };
}

let experimentId: string;
let slug: string;

async function ensureBucket(supabase: SupabaseClient) {
	const { data: buckets } = await supabase.storage.listBuckets();
	if (buckets?.some((b) => b.name === 'experiments')) return;
	const { error } = await supabase.storage.createBucket('experiments', { public: false });
	if (error && !/already exists/i.test(error.message)) throw error;
}

test.beforeEach(async ({ ctx }) => {
	const supabase = ctx.supabase;
	await supabase.from('rate_limits').delete().eq('endpoint', '/auth');
	await ensureBucket(supabase);
	for (const [id, reach] of [['m1', 0.5], ['m2', 1.0], ['m3', 1.5]] as const) {
		const body = new Blob([JSON.stringify(tinyAnim(reach))], { type: 'application/json' });
		const { error } = await supabase.storage.from('experiments').upload(`${STORAGE_DIR}/${id}.json`, body, { upsert: true });
		if (error) throw error;
	}
	const cfg = makeFullFeatureConfig(`tl-${Date.now()}`) as unknown as Record<string, unknown>;
	cfg.tutorial = null;
	cfg.stimuli = {
		type: 'motion',
		source: 'supabase-storage',
		storagePath: `experiments/${STORAGE_DIR}/`,
		items: ['m1', 'm2', 'm3'].map((id) => ({ id, type: 'motion', filename: `${id}.json` }))
	};
	cfg.phases = [
		{
			id: 'pairs',
			slug: 'pairs',
			type: 'timeline',
			title: { en: 'Pairs', ja: 'ペア' },
			completion: { title: { en: 'Pairs done', ja: '完了' }, body: { en: 'Thank you.', ja: 'ありがとう。' } },
			timeline: {
				trialType: 'pair',
				question: { en: 'Which one is more Sudden?', ja: 'どちらがより突然ですか？' },
				choiceLabels: { left: { en: 'Left', ja: '左' }, right: { en: 'Right', ja: '右' } },
				minViewSeconds: 0,
				view: { yaw: 90, height: 200 },
				repeatMinDistance: 0,
				practice: [{ id: 'pr1', a: 'm1', b: 'm3' }],
				trials: [
					{ id: 't1', a: 'm1', b: 'm2', kind: 'k1', pred: 'm2' },
					{ id: 't2', a: 'm2', b: 'm3', kind: 'k1', pred: 'm3' },
					{ id: 't3', a: 'm1', b: 'm3', kind: 'catch', role: 'catch', pred: 'm3' },
					{ id: 't1r', a: 'm1', b: 'm2', kind: 'k1', role: 'repeat', of: 't1', pred: 'm2' }
				]
			}
		}
	];
	const seeded = await seedExperiment(cfg, { supabase });
	experimentId = seeded.id;
	slug = seeded.slug;
	await supabase.from('experiment_collaborators').insert({ experiment_id: experimentId, user_id: ctx.adminUserId, role: 'owner' });
});

test.afterEach(async ({ ctx }) => {
	if (experimentId) await ctx.supabase.from('experiments').delete().eq('id', experimentId);
	await ctx.supabase.storage.from('experiments').remove(['m1', 'm2', 'm3'].map((id) => `${STORAGE_DIR}/${id}.json`));
});

test('P-TL.1: a participant answers the pairs, retries a failed save, resumes after a reload, and the admin export holds one row per pair', async ({ page, ctx }) => {
	// --- Register ---
	await page.goto(`/e/${slug}`);
	await page.getByLabel(/email/i).fill(`tl-${Date.now()}@example.com`);
	await page.getByRole('button', { name: /continue|submit|next/i }).first().click();
	await page.getByLabel(/age/i).fill('30');
	await page.getByLabel(/country/i).selectOption('jp');
	await page.getByRole('button', { name: /register/i }).click();
	await page.waitForURL(/\/e\/.+\/pairs/);

	// --- Practice: one pair, then the end-of-practice message ---
	await expect(page.getByText('Practice 1 of 1')).toBeVisible();
	await expect(page.getByText('Which one is more Sudden?')).toBeVisible();
	await expect(page.locator('canvas')).toHaveCount(2);
	await page.getByRole('button', { name: 'Left' }).click();
	await page.getByRole('button', { name: 'Start' }).click();

	// --- First pair by button; its first save fails, the retry saves it ---
	await expect(page.getByText('Pair 1 of 4')).toBeVisible();
	await page.route('**/pairs/save', (route) => route.fulfill({ status: 500, body: '{}' }), { times: 1 });
	await page.getByRole('button', { name: 'Right' }).click();
	await expect(page.getByText('Failed to save. Please try again.')).toBeVisible();
	await expect(page.getByText('Pair 1 of 4')).toBeVisible();
	await page.getByRole('button', { name: 'Try again' }).click();

	// --- Second pair by the arrow key ---
	await expect(page.getByText('Pair 2 of 4')).toBeVisible();
	await page.keyboard.press('ArrowLeft');
	await expect(page.getByText('Pair 3 of 4')).toBeVisible();

	// --- Reload: resume at the first unanswered pair, no practice again ---
	await page.reload();
	await expect(page.getByText('Pair 3 of 4')).toBeVisible();
	await expect(page.getByText(/Practice/)).toHaveCount(0);
	await page.getByRole('button', { name: 'Left' }).click();
	await expect(page.getByText('Pair 4 of 4')).toBeVisible();
	await page.getByRole('button', { name: 'Right' }).click();

	// --- Completion text of the phase ---
	await expect(page.getByRole('heading', { name: 'Pairs done' })).toBeVisible();

	// --- Admin: Data page → export, one row per pair ---
	await page.context().clearCookies();
	await loginAsAdmin(page, ctx);
	await page.getByRole('row', { name: new RegExp(slug, 'i') }).getByRole('link', { name: /^data$/i }).click();
	await page.waitForURL(/\/data$/);
	await page.getByRole('button', { name: /export/i }).click();
	const href = await page.getByRole('link', { name: /download csv/i }).getAttribute('href');
	expect(href).toBeTruthy();
	const res = await page.request.get(href!);
	expect(res.ok()).toBe(true);
	const csv = await res.text();
	const [header, ...rows] = csv.trim().split('\n');
	expect(header).toContain('chosen');
	expect(header).toContain('role');
	expect(rows).toHaveLength(5);
	for (const id of ['pr1', 't1', 't2', 't3', 't1r']) expect(csv).toContain(id);
	expect(csv).toContain('practice');
	expect(csv).toContain('catch');
	expect(csv).toContain('repeat');
});

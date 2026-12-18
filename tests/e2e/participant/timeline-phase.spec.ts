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
let seededConfig: Record<string, unknown>;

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
	seededConfig = cfg;
	const seeded = await seedExperiment(cfg, { supabase });
	experimentId = seeded.id;
	slug = seeded.slug;
	await supabase.from('experiment_collaborators').insert({ experiment_id: experimentId, user_id: ctx.adminUserId, role: 'owner' });
});

test.afterEach(async ({ ctx }) => {
	if (experimentId) await ctx.supabase.from('experiments').delete().eq('id', experimentId);
	await ctx.supabase.storage.from('experiments').remove(['m1', 'm2', 'm3'].map((id) => `${STORAGE_DIR}/${id}.json`));
});

/** Rows of a CSV text as objects keyed by the header; quoted fields may hold commas and quotes. */
function parseCsv(text: string): Record<string, string>[] {
	const records: string[][] = [];
	let field = '', row: string[] = [], quoted = false;
	for (let i = 0; i < text.length; i++) {
		const c = text[i];
		if (quoted) {
			if (c === '"' && text[i + 1] === '"') { field += '"'; i++; }
			else if (c === '"') quoted = false;
			else field += c;
		} else if (c === '"') quoted = true;
		else if (c === ',') { row.push(field); field = ''; }
		else if (c === '\n') { row.push(field); records.push(row); row = []; field = ''; }
		else if (c !== '\r') field += c;
	}
	if (field || row.length) { row.push(field); records.push(row); }
	const [header, ...rest] = records;
	return rest.map((r) => Object.fromEntries(header.map((h, i) => [h, r[i] ?? ''])));
}

/** Pretend the tab is hidden or shown again, as the browser does on a tab switch. */
async function setHidden(page: import('@playwright/test').Page, hidden: boolean) {
	await page.evaluate((h) => {
		Object.defineProperty(document, 'hidden', { configurable: true, get: () => h });
		document.dispatchEvent(new Event('visibilitychange'));
	}, hidden);
}

test('P-TL.1: a participant answers the pairs, retries a failed save, resumes after a reload, and the admin export holds one row per pair', async ({ page, ctx }) => {
	// --- Register ---
	const email = `tl-${Date.now()}@example.com`;
	await page.goto(`/e/${slug}`);
	await page.getByLabel(/email/i).fill(email);
	await page.getByRole('button', { name: /continue|submit|next/i }).first().click();
	await page.getByLabel(/age/i).fill('30');
	await page.getByLabel(/country/i).selectOption('jp');
	await page.getByRole('button', { name: /register/i }).click();
	await page.waitForURL(/\/e\/.+\/pairs/);

	// --- Practice: one pair, both figures moving, then the end-of-practice message ---
	await expect(page.getByText('Practice 1 of 1')).toBeVisible();
	await expect(page.getByText('Which one is more Sudden?')).toBeVisible();
	const canvases = page.locator('canvas');
	await expect(canvases).toHaveCount(2);
	const snap = () => canvases.evaluateAll((cs) => cs.map((c) => (c as HTMLCanvasElement).toDataURL()));
	const before = await snap();
	await expect.poll(async () => (await snap()).every((url, i) => url !== before[i])).toBe(true);
	await page.getByRole('button', { name: 'Left' }).click();
	await expect(page.getByRole('button', { name: 'Start' })).toBeVisible();

	// --- A slow Japanese load that arrives after the switch back to English
	//     leaves the English texts in place ---
	const language = page.getByRole('combobox');
	let releaseJa = () => {};
	const jaHeld = new Promise<void>((resolve) => (releaseJa = resolve));
	await page.route('**/platform/ja.json*', async (route) => {
		await jaHeld;
		await route.continue();
	});
	await language.selectOption('ja');
	await language.selectOption('en');
	releaseJa();
	await page.waitForResponse('**/platform/ja.json*');
	await page.waitForTimeout(300);
	await expect(page.getByRole('button', { name: 'Start' })).toBeVisible();
	await page.unroute('**/platform/ja.json*');

	// --- The end-of-practice message follows a language change, and stays ---
	await language.selectOption('ja');
	await expect(page.getByText('練習は以上です。これから本番が始まります。')).toBeVisible();
	await language.selectOption('en');
	await page.getByRole('button', { name: 'Start' }).click();

	// --- First pair by button; its first save fails, the retry saves it ---
	await expect(page.getByText('Pair 1 of 4')).toBeVisible();
	await page.route('**/pairs/save', (route) => route.fulfill({ status: 500, body: '{}' }), { times: 1 });
	await page.getByRole('button', { name: 'Right' }).click();
	await expect(page.getByText('Failed to save. Please try again.')).toBeVisible();
	await expect(page.getByText('Pair 1 of 4')).toBeVisible();
	// A language change keeps the failed answer and its retry button.
	await language.selectOption('ja');
	await expect(page.getByRole('button', { name: 'もう一度試す' })).toBeVisible();
	await language.selectOption('en');
	await page.getByRole('button', { name: 'Try again' }).click();

	// --- Second pair: the tab is hidden for a while, then the arrow key answers.
	//     Held down, the key does not answer the third pair too. ---
	await expect(page.getByText('Pair 2 of 4')).toBeVisible();
	await setHidden(page, true);
	await page.waitForTimeout(600);
	await setHidden(page, false);
	await page.keyboard.down('ArrowLeft');
	await expect(page.getByText('Pair 3 of 4')).toBeVisible();
	await page.keyboard.down('ArrowLeft'); // a repeat event of the held key
	await page.keyboard.up('ArrowLeft');
	await page.waitForTimeout(300);
	await expect(page.getByText('Pair 3 of 4')).toBeVisible();

	// --- Language: the pair's texts and the progress line change to Japanese, then
	//     back to English; an arrow key pressed while the language select has the
	//     focus does not answer ---
	await language.selectOption('ja');
	await expect(page.getByText('どちらがより突然ですか？')).toBeVisible();
	await expect(page.getByText('4 組中 3 組目')).toBeVisible();
	await language.selectOption('en');
	await expect(page.getByText('Which one is more Sudden?')).toBeVisible();
	await language.focus();
	await page.keyboard.press('ArrowLeft');
	await page.waitForTimeout(300);
	await expect(page.getByText('Pair 3 of 4')).toBeVisible();

	// --- Reload: resume at the first unanswered pair, no practice again, the
	//     participant still shown in the header ---
	await page.reload();
	await expect(page.getByText('Pair 3 of 4')).toBeVisible();
	await expect(page.getByText(/Practice/)).toHaveCount(0);
	await expect(page.getByText(email)).toBeVisible();
	await expect(page.getByRole('button', { name: 'Logout' })).toBeVisible();
	await page.getByRole('button', { name: 'Left' }).click();
	await expect(page.getByText('Pair 4 of 4')).toBeVisible();
	await page.getByRole('button', { name: 'Right' }).click();

	// --- Completion text of the phase ---
	await expect(page.getByRole('heading', { name: 'Pairs done' })).toBeVisible();

	// --- Admin: the form editor shows the timeline phase read-only ---
	await page.context().clearCookies();
	await loginAsAdmin(page, ctx);
	await page.goto('/admin/experiments');
	await page.getByRole('row', { name: new RegExp(slug, 'i') }).getByRole('link', { name: /^edit$/i }).click();
	await page.waitForURL(/\/admin\/experiments\/[0-9a-f-]+/);
	await page.getByRole('link', { name: /^config\s*●?\s*$/i }).first().click();
	await page.waitForURL(/\/config$/);
	await page.getByRole('button', { name: 'Phases' }).first().click();
	await expect(page.getByText(/edit its timeline in JSON mode/)).toBeVisible();
	await expect(page.locator('p').filter({ hasText: /^timeline$/ })).toBeVisible();
	await expect(page.locator('select:has(option[value="stimulus-response"])')).toHaveCount(0);
	await expect(page.getByText(/^Response Widgets/)).toHaveCount(0);
	await expect(page.getByText(/^Branch Rules/)).toHaveCount(0);

	// --- Admin: Data page → export, one row per trial with its answer ---
	await page.goto('/admin/experiments');
	await page.getByRole('row', { name: new RegExp(slug, 'i') }).getByRole('link', { name: /^data$/i }).click();
	await page.waitForURL(/\/data$/);
	await page.getByRole('button', { name: /export/i }).click();
	const href = await page.getByRole('link', { name: /download csv/i }).getAttribute('href');
	expect(href).toBeTruthy();
	const res = await page.request.get(href!);
	expect(res.ok()).toBe(true);
	const rows = parseCsv((await res.text()).trim());
	expect(rows).toHaveLength(5);
	const byTrial = Object.fromEntries(rows.map((r) => [r.stimulus_id, r]));
	expect(Object.keys(byTrial).sort()).toEqual(['pr1', 't1', 't1r', 't2', 't3']);
	const roles = { pr1: 'practice', t1: 'main', t2: 'main', t3: 'catch', t1r: 'repeat' } as const;
	for (const [id, role] of Object.entries(roles)) {
		const r = byTrial[id];
		expect(r.role).toBe(role);
		expect(r.left).toBeTruthy();
		expect(r.right).toBeTruthy();
		expect(r.chosen).toBe(r.side === 'left' ? r.left : r.right);
		expect(Number(r.rt)).toBeGreaterThan(0);
	}
	// The sides the participant chose: Left on the practice pair, then Right,
	// ← , Left and Right on the four pairs, in their order.
	expect(byTrial.pr1.side).toBe('left');
	const main = rows.filter((r) => r.role !== 'practice').sort((x, y) => Number(x.position) - Number(y.position));
	expect(main.map((r) => r.position)).toEqual(['0', '1', '2', '3']);
	expect(main.map((r) => r.side)).toEqual(['right', 'left', 'left', 'right']);
	// The second pair carries the hidden time.
	expect(Number(main[1].hidden_ms)).toBeGreaterThanOrEqual(500);
	expect(Number(main[0].hidden_ms)).toBe(0);
});

test('P-TL.2: two timeline phases in a row: the second one starts after the first', async ({ page, ctx }) => {
	// Two short timeline phases, one pair each, no practice.
	const phases = seededConfig.phases as Array<Record<string, unknown>>;
	const first = phases[0];
	const timeline = first.timeline as Record<string, unknown>;
	const config = {
		...seededConfig,
		phases: [
			{ ...first, timeline: { ...timeline, practice: [], trials: [{ id: 't1', a: 'm1', b: 'm2' }] } },
			{
				...first,
				id: 'pairs2',
				slug: 'pairs2',
				title: { en: 'More pairs', ja: 'もっとペア' },
				completion: { title: { en: 'More pairs done', ja: '完了' }, body: { en: 'Thank you.', ja: 'ありがとう。' } },
				timeline: { ...timeline, question: { en: 'Which one moves more?', ja: 'どちらがよく動きますか？' }, practice: [], trials: [{ id: 'u1', a: 'm2', b: 'm3' }] }
			}
		]
	};
	const { error } = await ctx.supabase.from('experiments').update({ config }).eq('id', experimentId);
	if (error) throw error;

	await page.goto(`/e/${slug}`);
	await page.getByLabel(/email/i).fill(`tl2-${Date.now()}@example.com`);
	await page.getByRole('button', { name: /continue|submit|next/i }).first().click();
	await page.getByLabel(/age/i).fill('30');
	await page.getByLabel(/country/i).selectOption('jp');
	await page.getByRole('button', { name: /register/i }).click();
	await page.waitForURL(/\/e\/.+\/pairs$/);

	await expect(page.getByText('Pair 1 of 1')).toBeVisible();
	await page.getByRole('button', { name: 'Left' }).click();
	await expect(page.getByRole('heading', { name: 'Pairs done' })).toBeVisible();
	await page.getByRole('button', { name: 'Continue to Next Phase' }).click();

	await page.waitForURL(/\/e\/.+\/pairs2$/);
	await expect(page.getByRole('heading', { name: 'More pairs', exact: true })).toBeVisible();
	await expect(page.getByText('Which one moves more?')).toBeVisible();
	await expect(page.getByText('Pair 1 of 1')).toBeVisible();
	await page.getByRole('button', { name: 'Right' }).click();
	await expect(page.getByRole('heading', { name: 'More pairs done' })).toBeVisible();

	// One row per phase, each under its own phase.
	const { data: rows } = await ctx.supabase.from('responses').select('phase_id, stimulus_id').eq('experiment_id', experimentId);
	expect((rows ?? []).map((r) => `${r.phase_id}/${r.stimulus_id}`).sort()).toEqual(['pairs/t1', 'pairs2/u1']);
});

// The kinds of experiment that a review opens, made up from the fixtures of the end-to-end tests.
//   node scripts/review/examples.mjs FOLDER    writes them there, with examples.json
// `ratings` is the ordinary one. The others reach code that it does not: a page shows one of them only
// where its decision is about it.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = resolve(fileURLToPath(import.meta.url), '../../..');
const fixture = (name) => JSON.parse(readFileSync(join(REPO, 'tests/e2e/fixtures', `${name}-config.json`), 'utf8'));
const en = (text) => ({ en: text });

/** Two phases, rate then review, in English and Japanese. */
export function ratings() {
	const config = fixture('full-feature');
	config.slug = 'which-emotion';
	config.metadata.title = { en: 'Which emotion do you see?', ja: 'どの感情に見えますか？' };
	config.metadata.description = { en: 'Watch each clip and rate it.', ja: '各映像を見て評価してください。' };
	delete config.stimuli.messageTemplate;
	return config;
}

/** Stimuli in chunks and blocks, with a break, an anchor and a wait between two chunks. */
export function visits() {
	const config = fixture('chunking');
	config.slug = 'two-visits';
	config.metadata.title = en('Two visits');
	const { chunking, items } = config.stimuli;
	Object.assign(chunking, { chunkOrder: 'latin-square', minBreakMinutes: 30 });
	chunking.breakScreen = { title: en('Rest'), body: en('Look away for a moment.'), duration: 0 };
	items[0].isAnchor = true;
	const [last] = chunking.chunks[1].blocks;
	chunking.chunks[1].blocks.push({ ...last, id: 'b5', label: en('Block E'), stimulusIds: [last.stimulusIds.pop(), items[0].id] });
	return config;
}

/** A timeline phase: pairs of moving stick figures, as in tests/e2e/participant/timeline-phase.spec.ts. */
export function pairs() {
	const config = ratings();
	config.slug = 'pairs';
	config.metadata.title = { en: 'Pairs', ja: 'ペア' };
	config.stimuli = {
		type: 'motion',
		source: 'supabase-storage',
		storagePath: 'experiments/stimuli/pairs/',
		items: ['m1', 'm2', 'm3'].map((id) => ({ id, type: 'motion', filename: `${id}.json` }))
	};
	config.phases = [
		{
			id: 'pairs',
			slug: 'pairs',
			type: 'timeline',
			title: { en: 'Pairs', ja: 'ペア' },
			completion: { title: { en: 'Pairs done', ja: '完了' }, body: { en: 'Thank you.', ja: 'ありがとう。' } },
			timeline: {
				trialType: 'pair',
				question: { en: 'Which one is more sudden?', ja: 'どちらがより突然ですか？' },
				choiceLabels: { left: { en: 'Left', ja: '左' }, right: { en: 'Right', ja: '右' } },
				minViewSeconds: 0,
				view: { yaw: 90, height: 200 },
				repeatMinDistance: 1,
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
	return config;
}

export const KINDS = { ratings, visits, pairs };

if (process.argv[1] === fileURLToPath(import.meta.url)) {
	const folder = resolve(process.argv[2]);
	mkdirSync(folder, { recursive: true });
	const rows = Object.entries(KINDS).map(([id, make]) => {
		writeFileSync(join(folder, `${id}.json`), JSON.stringify(make(), null, 2));
		return { id, config: `${id}.json`, status: 'active' };
	});
	writeFileSync(join(folder, 'examples.json'), JSON.stringify(rows, null, 2));
}

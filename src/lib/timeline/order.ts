/**
 * The order in which one participant sees the trials of a timeline phase.
 *
 * Pure and seeded: the same (timeline, seed) always gives the same steps, so a
 * participant who reloads or comes back later resumes the same sequence (the
 * page skips the steps already saved). The seed is the participant id joined
 * with the phase id.
 */

import type { TimelineConfigType } from '$lib/config/schema';
import { seededShuffle } from '$lib/utils';

export type TimelineStep = {
	trialId: string;
	role: 'practice' | 'main' | 'catch' | 'repeat';
	a: string;
	b: string;
	left: string;
	right: string;
	kind?: string;
	pred?: string;
	/** Position among the non-practice steps (0-based); -1 for practice. */
	position: number;
};

/** mulberry32 seeded by a djb2 hash of `seed` (as in seededShuffle). */
function rng(seed: string): () => number {
	let state = 5381;
	for (let i = 0; i < seed.length; i++) state = ((state << 5) + state + seed.charCodeAt(i)) | 0;
	state >>>= 0;
	return () => {
		state |= 0;
		state = (state + 0x6d2b79f5) | 0;
		let t = Math.imul(state ^ (state >>> 15), 1 | state);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

export function buildTimelineOrder(timeline: TimelineConfigType, seed: string): TimelineStep[] {
	const side = rng(`${seed}|sides`);
	const flip = () => timeline.randomizeSides && side() < 0.5;

	const practice: TimelineStep[] = timeline.practice.map((t) => {
		const f = flip();
		return { trialId: t.id, role: 'practice', a: t.a, b: t.b, left: f ? t.b : t.a, right: f ? t.a : t.b, position: -1 };
	});

	const toStep = (t: TimelineConfigType['trials'][number], left: string, right: string): TimelineStep => ({
		trialId: t.id, role: t.role, a: t.a, b: t.b, left, right, kind: t.kind, pred: t.pred, position: 0
	});
	// The trials that have a repeat take random places early enough to leave
	// `repeatMinDistance` steps after them; the other trials fill the rest in
	// a shuffled order. When the timeline is too short for that, they come
	// first, so that their repeats (at the end) stand as far as possible.
	const firsts = timeline.trials.filter((t) => t.role !== 'repeat');
	const repeated = new Set(timeline.trials.filter((t) => t.role === 'repeat').map((t) => t.of));
	const origs = seededShuffle(firsts.filter((t) => repeated.has(t.id)), `${seed}|order-repeated`);
	const others = seededShuffle(firsts.filter((t) => !repeated.has(t.id)), `${seed}|order`);
	const room = firsts.length - timeline.repeatMinDistance + 1;
	const slots = room >= origs.length
		? seededShuffle([...Array(Math.max(room, 0)).keys()], `${seed}|slots`).slice(0, origs.length)
		: [...origs.keys()];
	const slotSet = new Set(slots);
	const ordered: typeof firsts = [];
	for (let i = 0, j = 0; i < firsts.length; i++) {
		ordered.push(slotSet.has(i) ? origs[slots.indexOf(i)] : others[j++]);
	}
	const main = ordered.map((t) => {
		const f = flip();
		return toStep(t, f ? t.b : t.a, f ? t.a : t.b);
	});

	// Insert each repeat after its first showing, at a random place at least
	// `repeatMinDistance` steps later; when the list is too short for that,
	// at the end (as far as it can be). An insertion never moves a repeat
	// closer to its own first showing, so earlier placements stay valid.
	const place = rng(`${seed}|repeats`);
	for (const t of timeline.trials.filter((t) => t.role === 'repeat')) {
		const o = main.findIndex((s) => s.trialId === t.of);
		const first = main[o];
		const lo = o + timeline.repeatMinDistance;
		const k = lo <= main.length ? lo + Math.floor(place() * (main.length - lo + 1)) : main.length;
		main.splice(k, 0, toStep(t, first.right, first.left));
	}
	main.forEach((s, i) => (s.position = i));
	return [...practice, ...main];
}

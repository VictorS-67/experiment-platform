import { describe, it, expect } from 'vitest';
import { buildTimelineOrder } from './order';

type Trial = { id: string; a: string; b: string; role?: 'main' | 'catch' | 'repeat'; of?: string };

// A timeline as the schema returns it (defaults filled in).
function timeline(trials: Trial[], opts: { practice?: Trial[]; randomizeSides?: boolean; repeatMinDistance?: number } = {}) {
	return {
		trialType: 'pair' as const,
		question: { en: 'Q' },
		choiceLabels: { left: { en: 'L' }, right: { en: 'R' } },
		minViewSeconds: 0,
		view: { yaw: 0, height: 260 },
		randomizeSides: opts.randomizeSides ?? true,
		repeatMinDistance: opts.repeatMinDistance ?? 10,
		practice: opts.practice ?? [],
		trials: trials.map((t) => ({ role: 'main' as const, ...t }))
	};
}

// 20 main trials t0..t19 over stimuli s0..s20.
const MAIN: Trial[] = Array.from({ length: 20 }, (_, i) => ({ id: `t${i}`, a: `s${i}`, b: `s${i + 1}` }));

describe('buildTimelineOrder', () => {
	it('puts the practice first, in config order, then every trial exactly once', () => {
		const tl = timeline(MAIN, { practice: [{ id: 'p1', a: 's0', b: 's5' }, { id: 'p2', a: 's1', b: 's6' }] });
		const steps = buildTimelineOrder(tl, 'participant-1');
		expect(steps.slice(0, 2).map((s) => s.trialId)).toEqual(['p1', 'p2']);
		expect(steps.slice(0, 2).every((s) => s.role === 'practice')).toBe(true);
		const rest = steps.slice(2).map((s) => s.trialId);
		expect([...rest].sort()).toEqual(MAIN.map((t) => t.id).sort());
	});

	it('numbers the practice steps in their own order, and the other steps in theirs', () => {
		const tl = timeline(MAIN, { practice: [{ id: 'p1', a: 's0', b: 's5' }, { id: 'p2', a: 's1', b: 's6' }] });
		const steps = buildTimelineOrder(tl, 'participant-1');
		expect(steps.slice(0, 2).map((s) => s.position)).toEqual([0, 1]);
		expect(steps.slice(2).map((s) => s.position)).toEqual(MAIN.map((_, i) => i));
	});

	it('with a distance of 0, still shows every trial once and each repeat after its first showing', () => {
		const tl = timeline([...MAIN.slice(0, 4), { id: 'r1', a: 's1', b: 's2', role: 'repeat', of: 't1' }, { id: 'r2', a: 's2', b: 's3', role: 'repeat', of: 't2' }], { repeatMinDistance: 0 });
		for (let k = 0; k < 200; k++) {
			const ids = buildTimelineOrder(tl, `p${k}`).map((s) => s.trialId);
			expect([...ids].sort()).toEqual(['r1', 'r2', 't0', 't1', 't2', 't3']);
			expect(ids.indexOf('r1')).toBeGreaterThan(ids.indexOf('t1'));
			expect(ids.indexOf('r2')).toBeGreaterThan(ids.indexOf('t2'));
		}
	});

	it('gives the same steps for the same seed, and another order for another seed', () => {
		const tl = timeline(MAIN);
		expect(buildTimelineOrder(tl, 'participant-1')).toEqual(buildTimelineOrder(tl, 'participant-1'));
		const ids = (seed: string) => buildTimelineOrder(tl, seed).map((s) => s.trialId).join();
		expect(ids('participant-1')).not.toEqual(ids('participant-2'));
	});

	it('shows a repeat at least the set distance after its first showing, with the sides swapped', () => {
		const tl = timeline([...MAIN, { id: 'r3', a: 's3', b: 's4', role: 'repeat', of: 't3' }, { id: 'r7', a: 's7', b: 's8', role: 'repeat', of: 't7' }], { repeatMinDistance: 10 });
		for (let k = 0; k < 50; k++) {
			const steps = buildTimelineOrder(tl, `p${k}`);
			for (const [rep, of] of [['r3', 't3'], ['r7', 't7']]) {
				const r = steps.find((s) => s.trialId === rep)!;
				const f = steps.find((s) => s.trialId === of)!;
				expect(r.position - f.position).toBeGreaterThanOrEqual(10);
				expect([r.left, r.right]).toEqual([f.right, f.left]);
			}
		}
	});

	it('puts a repeat as far as it can when the timeline is too short for the distance', () => {
		const tl = timeline([{ id: 't1', a: 's1', b: 's2' }, { id: 't2', a: 's2', b: 's3' }, { id: 'r1', a: 's1', b: 's2', role: 'repeat', of: 't1' }], { repeatMinDistance: 10 });
		for (let k = 0; k < 20; k++) {
			const ids = buildTimelineOrder(tl, `p${k}`).map((s) => s.trialId);
			expect(ids).toEqual(['t1', 't2', 'r1']);
		}
	});

	it('keeps a on the left when sides are not randomized, and swaps them on a repeat', () => {
		const tl = timeline([...MAIN, { id: 'r3', a: 's3', b: 's4', role: 'repeat', of: 't3' }], { randomizeSides: false, practice: [{ id: 'p1', a: 's0', b: 's5' }] });
		const steps = buildTimelineOrder(tl, 'participant-1');
		for (const s of steps) {
			expect([s.left, s.right]).toEqual(s.trialId === 'r3' ? [s.b, s.a] : [s.a, s.b]);
		}
	});

	it('randomizes the sides when asked, about half each way', () => {
		const many = Array.from({ length: 200 }, (_, i) => ({ id: `t${i}`, a: `s${i}`, b: `s${i + 1}` }));
		const steps = buildTimelineOrder(timeline(many), 'participant-1');
		const flipped = steps.filter((s) => s.left === s.b).length;
		expect(flipped).toBeGreaterThan(70);
		expect(flipped).toBeLessThan(130);
	});
});

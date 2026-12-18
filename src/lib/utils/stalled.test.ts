import { describe, it, expect } from 'vitest';
import { isStalled, gradedSet } from './stalled';

const DAY = 86400 * 1000;
const NOW = Date.UTC(2026, 6, 28); // fixed clock — no Date.now() in tests
const ago = (days: number) => new Date(NOW - days * DAY).toISOString();

const base = {
	nowMs: NOW,
	thresholdDays: 7,
	chunked: false,
	gradedPhaseId: 'survey',
	totalStimuli: 21
};

describe('isStalled', () => {
	it('is false for a participant who never responded', () => {
		expect(
			isStalled({ lastResponseAt: null, coverageByPhase: {}, chunksAllComplete: null }, base)
		).toBe(false);
	});

	it('is false while the participant is still active', () => {
		expect(
			isStalled(
				{ lastResponseAt: ago(2), coverageByPhase: { survey: 3 }, chunksAllComplete: null },
				base
			)
		).toBe(false);
	});

	it('treats the threshold boundary as still active', () => {
		expect(
			isStalled(
				{ lastResponseAt: ago(7), coverageByPhase: { survey: 3 }, chunksAllComplete: null },
				base
			)
		).toBe(false);
	});

	it('is true for an inactive participant with partial coverage', () => {
		expect(
			isStalled(
				{ lastResponseAt: ago(30), coverageByPhase: { survey: 9 }, chunksAllComplete: null },
				base
			)
		).toBe(true);
	});

	it('is false once the graded phase covers every stimulus', () => {
		expect(
			isStalled(
				{ lastResponseAt: ago(30), coverageByPhase: { survey: 21 }, chunksAllComplete: null },
				base
			)
		).toBe(false);
	});

	// The bug this replaces: with allowMultipleResponses a participant can rack
	// up more RESPONSES than there are stimuli while covering only a fraction of
	// them. Coverage is distinct stimuli, so response volume cannot mask a gap.
	it('stays stalled when many responses cover few stimuli', () => {
		expect(
			isStalled(
				{ lastResponseAt: ago(30), coverageByPhase: { survey: 9 }, chunksAllComplete: null },
				base
			)
		).toBe(true);
	});

	// Review phases key `stimulus_id` by source-response UUID, so their coverage
	// must never count toward the stimulus set.
	it('ignores coverage from other phases, including review', () => {
		expect(
			isStalled(
				{
					lastResponseAt: ago(30),
					coverageByPhase: { survey: 9, review: 12, _completion: 1 },
					chunksAllComplete: null
				},
				base
			)
		).toBe(true);
	});

	it('is stalled when the graded phase has no coverage row at all', () => {
		expect(
			isStalled(
				{ lastResponseAt: ago(30), coverageByPhase: { review: 5 }, chunksAllComplete: null },
				base
			)
		).toBe(true);
	});

	describe('chunked experiments', () => {
		const chunked = { ...base, chunked: true };

		it('is false when every chunk is complete', () => {
			expect(
				isStalled(
					{ lastResponseAt: ago(30), coverageByPhase: {}, chunksAllComplete: true },
					chunked
				)
			).toBe(false);
		});

		it('is true when chunks remain incomplete', () => {
			expect(
				isStalled(
					{ lastResponseAt: ago(30), coverageByPhase: {}, chunksAllComplete: false },
					chunked
				)
			).toBe(true);
		});

		it('is true when chunk progress is unknown', () => {
			expect(
				isStalled(
					{ lastResponseAt: ago(30), coverageByPhase: {}, chunksAllComplete: null },
					chunked
				)
			).toBe(true);
		});

		it('ignores stimulus coverage entirely', () => {
			// Coverage says "done", chunk progress says otherwise — chunks win.
			expect(
				isStalled(
					{ lastResponseAt: ago(30), coverageByPhase: { survey: 999 }, chunksAllComplete: false },
					chunked
				)
			).toBe(true);
		});
	});

	describe('degenerate config', () => {
		it('is stalled when the experiment declares no stimuli', () => {
			expect(
				isStalled(
					{ lastResponseAt: ago(30), coverageByPhase: { survey: 0 }, chunksAllComplete: null },
					{ ...base, totalStimuli: 0 }
				)
			).toBe(true);
		});

		it('is stalled when no graded phase can be identified', () => {
			expect(
				isStalled(
					{ lastResponseAt: ago(30), coverageByPhase: { survey: 21 }, chunksAllComplete: null },
					{ ...base, gradedPhaseId: null }
				)
			).toBe(true);
		});
	});
});

describe('gradedSet', () => {
	const items = [{ id: 'm1' }, { id: 'm2' }, { id: 'm3' }];
	const timeline = { practice: [{ id: 'pr1' }], trials: [{ id: 't1' }, { id: 't2' }, { id: 't3' }, { id: 't1r' }] };

	it('takes the first stimulus-response phase, against the stimulus list', () => {
		const phases = [{ id: 'rev', type: 'review' }, { id: 'pairs', type: 'timeline', timeline }, { id: 'survey', type: 'stimulus-response' }];
		expect(gradedSet(phases, items)).toEqual({ gradedPhaseId: 'survey', totalStimuli: 3 });
	});

	it('takes a timeline phase when there is no stimulus-response phase, against its practice and trials', () => {
		const phases = [{ id: 'pairs', type: 'timeline', timeline }];
		expect(gradedSet(phases, items)).toEqual({ gradedPhaseId: 'pairs', totalStimuli: 5 });
	});

	it('has no graded phase when there are only review phases', () => {
		expect(gradedSet([{ id: 'rev', type: 'review' }], items)).toEqual({ gradedPhaseId: null, totalStimuli: 3 });
	});
});

/**
 * "Stalled" = a participant who started responding, has gone quiet, and has not
 * finished. Extracted from the admin data page so the definition is explicit
 * and unit-testable rather than buried in a `$derived.by`.
 *
 * Completion is judged differently per experiment shape:
 *  - chunked      → the server-computed per-participant chunk progress
 *  - non-chunked  → distinct-stimulus coverage of the graded phase
 *
 * Coverage is DISTINCT STIMULI, never a response count. With
 * `allowMultipleResponses` a participant can produce several rows per stimulus,
 * so a row count reads as "finished" while large parts of the set are untouched
 * — which would hide exactly the people this flag exists to surface.
 */
export interface StalledInput {
	/** ISO timestamp of the participant's most recent response, null if none. */
	lastResponseAt: string | null;
	/** Distinct stimuli answered, keyed by phase id (see participant_phase_stimulus_coverage). */
	coverageByPhase: Record<string, number>;
	/** Chunked experiments: are all chunks complete? null when progress is unknown. */
	chunksAllComplete: boolean | null;
}

export interface StalledOptions {
	nowMs: number;
	thresholdDays: number;
	chunked: boolean;
	/**
	 * Phase whose coverage defines "worked through the stimulus set".
	 * Review phases are never valid here — they key `stimulus_id` by source
	 * response UUID, so their coverage is unrelated to the stimulus set.
	 */
	gradedPhaseId: string | null;
	totalStimuli: number;
}

export function isStalled(
	{ lastResponseAt, coverageByPhase, chunksAllComplete }: StalledInput,
	{ nowMs, thresholdDays, chunked, gradedPhaseId, totalStimuli }: StalledOptions
): boolean {
	// Never responded — not stalled, just not started.
	if (!lastResponseAt) return false;

	const quietMs = nowMs - new Date(lastResponseAt).getTime();
	if (quietMs <= thresholdDays * 86400 * 1000) return false;

	if (chunked) {
		// Unknown progress is treated as incomplete: better to surface someone
		// who turns out to be finished than to hide someone who is stuck.
		return chunksAllComplete !== true;
	}

	// Can't prove completion without a graded phase and a stimulus set.
	if (!gradedPhaseId || totalStimuli === 0) return true;

	return (coverageByPhase[gradedPhaseId] ?? 0) < totalStimuli;
}

interface GradedPhase {
	id: string;
	type: string;
	timeline?: { practice?: unknown[]; trials?: unknown[] };
}

/**
 * The phase whose coverage means "worked through the set", and the size of
 * that set. Review phases are never graded: they key `stimulus_id` by source
 * response UUID. The first stimulus-response phase is graded against the
 * stimulus list. With none, a timeline phase is graded against its practice
 * and trials, since it keys `stimulus_id` by trial id.
 */
export function gradedSet(
	phases: GradedPhase[],
	items: unknown[]
): { gradedPhaseId: string | null; totalStimuli: number } {
	const graded =
		phases.find((p) => p.type === 'stimulus-response') ?? phases.find((p) => p.type === 'timeline');
	const totalStimuli =
		graded?.type === 'timeline'
			? (graded.timeline?.practice?.length ?? 0) + (graded.timeline?.trials?.length ?? 0)
			: items.length;
	return { gradedPhaseId: graded?.id ?? null, totalStimuli };
}

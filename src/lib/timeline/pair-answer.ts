/**
 * Server-side check of one saved pair trial. The client sends only what it
 * observed; the trial's role, kind and prediction come from the config.
 */

export const PAIR_ANSWER_KEYS = ['left', 'right', 'chosen', 'side', 'rt', 'hidden_ms', 'position'] as const;

const isWhole = (v: unknown, min: number) => typeof v === 'number' && Number.isInteger(v) && v >= min;

/** The first problem with `data` as an answer to the pair (a, b), or null. */
export function pairAnswerProblem(pair: { a: string; b: string }, data: Record<string, unknown>): string | null {
	const keys = Object.keys(data);
	const extra = keys.find((k) => !(PAIR_ANSWER_KEYS as readonly string[]).includes(k));
	if (extra) return `Unknown field: ${extra}`;
	const missing = PAIR_ANSWER_KEYS.find((k) => data[k] === undefined);
	if (missing) return `Missing field: ${missing}`;
	const { left, right, chosen, side } = data;
	const shown = [left, right].sort().join('|');
	if (shown !== [pair.a, pair.b].sort().join('|')) return 'Shown stimuli do not match the trial';
	if (side !== 'left' && side !== 'right') return 'Invalid side';
	if (chosen !== (side === 'left' ? left : right)) return 'Choice does not match its side';
	if (!isWhole(data.rt, 0)) return 'Invalid rt';
	if (!isWhole(data.hidden_ms, 0)) return 'Invalid hidden_ms';
	if (!isWhole(data.position, -1)) return 'Invalid position';
	return null;
}

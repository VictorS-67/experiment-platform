import type { SupabaseClient } from '@supabase/supabase-js';

/**
 * Async iterator that pages through a Supabase query in fixed-size batches.
 * Used by export / backup endpoints so they don't pull the entire table into
 * memory (and don't blow past Vercel's response-size cap) for large
 * experiments.
 *
 * Usage:
 *   const supabase = getServerSupabase();
 *   for await (const batch of paginate(supabase.from('responses').select('*').eq('experiment_id', id))) {
 *     for (const row of batch) controller.enqueue(JSON.stringify(row));
 *   }
 *
 * NOTE: the query object passed in must be a fresh one per call — Supabase
 * query builders are mutable and calling .range() twice on the same instance
 * will layer the ranges.
 *
 * ORDERING: pass `orderBy` whenever rows may be inserted concurrently with the
 * paginate loop (e.g. participants still submitting responses while an admin
 * views the data page). Offset pagination without a stable ORDER BY can skip
 * or duplicate rows across page boundaries when the underlying scan order
 * shifts. Ordering by an append-only key first (e.g. `created_at`) plus a
 * unique tie-break (e.g. `id`) keeps already-read pages stable: new rows sort
 * to the end and don't perturb earlier offsets.
 */
export async function* paginate<T = Record<string, unknown>>(
	supabase: SupabaseClient,
	table: string,
	select: string,
	filters: Array<[string, unknown]> = [],
	batchSize = 500,
	orderBy: Array<{ column: string; ascending?: boolean }> = []
): AsyncGenerator<T[]> {
	let offset = 0;
	while (true) {
		let query = supabase.from(table).select(select);
		for (const [col, val] of filters) {
			query = query.eq(col, val);
		}
		for (const o of orderBy) {
			query = query.order(o.column, { ascending: o.ascending ?? true });
		}
		const { data, error } = await query.range(offset, offset + batchSize - 1);
		if (error) throw error;
		if (!data || data.length === 0) return;
		yield data as T[];
		if (data.length < batchSize) return;
		offset += batchSize;
	}
}

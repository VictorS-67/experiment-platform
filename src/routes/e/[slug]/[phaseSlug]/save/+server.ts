import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getParticipantByToken, saveResponse, findResponse } from '$lib/server/data';
import { pairAnswerProblem } from '$lib/timeline/pair-answer';
import { TimelineConfigSchema } from '$lib/config/schema';
import { getServerSupabase } from '$lib/server/supabase';
import { widgetKeys } from '$lib/utils/response-data';

export const POST: RequestHandler = async ({ request, locals, params }) => {
	if (!locals.sessionToken) {
		error(401, 'Not authenticated');
	}

	const participant = await getParticipantByToken(locals.sessionToken);
	if (!participant) {
		error(401, 'Invalid session');
	}

	const supabase = getServerSupabase();
	const { data: exp } = await supabase
		.from('experiments')
		.select('id, config')
		.eq('slug', params.slug)
		.eq('status', 'active')
		.single();

	if (!exp || participant.experiment_id !== exp.id) {
		error(403, 'Access denied');
	}

	const body = await request.json();
	const { phaseId, stimulusId, responseData, responseIndex } = body;

	if (!phaseId || !stimulusId || !responseData) {
		error(400, 'Missing required fields');
	}

	// Validate phaseId, stimulusId, and response keys against config
	const config = exp.config as {
		phases?: Array<{ id: string; type?: string; timeline?: unknown; responseWidgets?: Array<{ id: string }>; reviewConfig?: { responseWidgets?: Array<{ id: string }> } }>;
		stimuli?: { items?: Array<{ id: string }> };
	};
	const phase = config?.phases?.find((p) => p.id === phaseId);
	if (!phase) {
		error(400, 'Invalid phase');
	}
	// Timeline phases: the stimulusId is a trial id, the answer has a fixed
	// shape (checked here), and the trial's role, kind and prediction are
	// added from the config. A second save of the same trial (a retry after a
	// lost reply) returns the first saved answer unchanged. The stored timeline
	// is parsed for its defaults, such as a trial's role.
	if (phase.type === 'timeline') {
		const parsed = TimelineConfigSchema.safeParse(phase.timeline);
		if (!parsed.success) {
			error(500, 'Timeline configuration is invalid');
		}
		const tl = parsed.data;
		const practice = tl.practice.find((t) => t.id === stimulusId);
		const trial = tl.trials.find((t) => t.id === stimulusId);
		const found = trial ?? practice;
		if (!found) {
			error(400, 'Invalid trial');
		}
		const problem = pairAnswerProblem(found, responseData as Record<string, unknown>);
		if (problem) {
			error(400, problem);
		}
		const stored = trial
			? { ...responseData, role: trial.role, kind: trial.kind ?? null, pred: trial.pred ?? null }
			: { ...responseData, role: 'practice', kind: null, pred: null };
		try {
			return json(await saveResponse(exp.id, participant.id, phaseId, stimulusId, stored, 0));
		} catch (e) {
			const existing = await findResponse(participant.id, phaseId, stimulusId, 0);
			if (existing) return json(existing);
			throw e;
		}
	}

	// Review phases use the source-phase response UUID as stimulusId (see
	// docs/ARCHITECTURE.md "Review phases use response UUIDs"), so we skip the
	// stimulus-items existence check for them.
	if (phase.type !== 'review') {
		const stimulusExists = config?.stimuli?.items?.some((s) => s.id === stimulusId);
		if (!stimulusExists) {
			error(400, 'Invalid stimulus');
		}
	}
	const phaseWidgets =
		phase.type === 'review'
			? (phase.reviewConfig?.responseWidgets ?? [])
			: (phase.responseWidgets ?? []);
	const widgetIds = new Set(phaseWidgets.map((w) => w.id));
	for (const key of widgetKeys(responseData as Record<string, unknown>)) {
		if (!widgetIds.has(key)) {
			error(400, `Unknown widget: ${key}`);
		}
	}

	const saved = await saveResponse(
		exp.id,
		participant.id,
		phaseId,
		stimulusId,
		responseData,
		responseIndex ?? 0
	);

	return json(saved);
};

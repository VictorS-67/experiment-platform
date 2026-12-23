// What a script cannot find in the routes: what a person fills in, and in which order they do things.
// A form, a body or a parameter that is not here does not run: the measurement names it under `skipped`.

/** What stands in the place of a parameter of a route. */
export const params = (w) => {
	const chunks = w.config.stimuli.chunking?.chunks ?? [];
	return {
		id: [w.id],
		participantId: [w.ids.ana, w.ids.ben],
		slug: [w.slug],
		phaseSlug: w.config.phases.map((p) => p.slug),
		chunkSlug: chunks.length ? chunks.map((c) => c.slug) : ['c1']
	};
};

/** How the app reads a parameter after the `?`. */
export const ASKED = /\bsearch(?:Params)?\.get\(\s*['"](\w+)['"]/g;
/** The values of such a parameter, each tried on its own. */
export const QUERIES = {
	phase: (w) => [w.config.phases.at(-1).id],
	participant: (w) => [w.ids.ben],
	format: () => ['json'],
	style: () => ['research'],
	dateFormat: () => ['human'],
	includeRegistration: () => ['true'],
	path: (w) => [w.config.stimuli.storagePath ?? 'experiments/stimuli/none/'],
	all: () => ['true'],
	claim: () => ['made-up'],
	reset: () => ['success']
};
/** Parameters that a person sets together. */
export const TOGETHER = {
	'/admin/experiments/[id]/data/export': [
		{ style: 'research', includeRegistration: 'true' },
		{ style: 'research', includeRegistration: 'true', dateFormat: 'human' },
		{ includeRegistration: 'true', dateFormat: 'human' },
		{ format: 'json', includeRegistration: 'true' }
	],
	'/admin/experiments/[id]/storage-check': [{ path: 'experiments/stimuli/pairs/', all: 'true' }]
};

const E = '/admin/experiments/[id]';
const renamed = (w, title) => {
	const config = structuredClone(w.config);
	config.metadata.title.en = title;
	return JSON.stringify(config);
};
const updated = async (w) => (await w.env.db.from('experiments').select('updated_at').eq('id', w.id).single()).data?.updated_at ?? '';
const invite = async (w) => (await w.env.db.from('pending_invites').select('id').eq('experiment_id', w.id).limit(1)).data?.[0]?.id ?? '';
const version = async (w) => (await w.env.db.from('experiment_config_versions').select('id').eq('experiment_id', w.id).eq('version_number', 1).single()).data?.id ?? '';

/** The forms of the dashboard, in the order in which a person sends them: route, action, words, fields. */
export const FORMS = [
	['/admin/experiments/new', 'default', '', (w) => ({ slug: `new-${w.tag}`, title_en: 'A new one', title_ja: '新しい', description_en: 'Made here.', description_ja: '' })],
	['/admin/experiments/new', 'default', 'a slug that is taken', (w) => ({ slug: w.slug, title_en: 'Twice' })],
	['/admin/experiments', 'duplicate', '', (w) => ({ id: w.id })],
	[E, 'duplicate', '', () => ({})],
	[`${E}/config`, 'saveConfig', '', async (w) => ({ config: renamed(w, 'Another title'), expectedUpdatedAt: await updated(w) })],
	[`${E}/config`, 'saveConfig', 'while a colleague saved', (w) => ({ config: renamed(w, 'Too late'), expectedUpdatedAt: '2026-01-01T00:00:00+00:00' })],
	[`${E}/config`, 'saveConfig', 'with a fault in it', async (w) => ({ config: '{"slug": "Not A Slug"}', expectedUpdatedAt: await updated(w) })],
	[`${E}/versions`, 'rollback', '', async (w) => ({ versionId: await version(w), expectedUpdatedAt: await updated(w) })],
	[`${E}/settings`, 'updateStatus', 'to paused', () => ({ status: 'paused' })],
	[`${E}/settings`, 'updateStatus', 'to active', () => ({ status: 'active' })],
	[`${E}/settings`, 'invite', 'somebody new', (w) => ({ email: `new.${w.tag}@example.com`, role: 'viewer' })],
	[`${E}/settings`, 'invite', 'an admin', (w) => ({ email: w.email.colleague, role: 'editor' })],
	[`${E}/settings`, 'resendInvite', '', async (w) => ({ inviteId: await invite(w) })],
	[`${E}/settings`, 'setRole', 'of the viewer', (w) => ({ userId: w.ids.viewer, role: 'editor' })],
	[`${E}/settings`, 'setRole', 'of the last owner', (w) => ({ userId: w.ids.owner, role: 'viewer' })],
	[`${E}/settings`, 'remove', 'the admin', (w) => ({ userId: w.ids.colleague })],
	[`${E}/settings`, 'remove', 'the last owner', (w) => ({ userId: w.ids.owner })],
	[`${E}/settings`, 'revokeInvite', '', async (w) => ({ inviteId: await invite(w) })],
	[`${E}/participants/[participantId]`, 'reset', '', () => ({})],
	[`${E}/data`, 'bulkDelete', '', (w) => ({ participantIds: w.ids.cam })],
	[`${E}/participants/[participantId]`, 'delete', '', () => ({})],
	[`${E}/settings`, 'delete', '', () => ({})],
	['/admin/forgot-password', 'default', '', (w) => ({ email: w.email.colleague })],
	['/admin/login', 'login', '', (w) => ({ email: w.email.colleague, password: w.env.password })],
	['/admin/login', 'login', 'with a wrong password', (w) => ({ email: w.email.colleague, password: 'wrong' })],
	['/admin/login', 'logout', '', () => ({})]
];

const phases = (w) => w.config.phases;
const widgetsOf = (p) => (p.type === 'review' ? p.reviewConfig.responseWidgets : p.responseWidgets) ?? [];
/** A response to the first stimulus of a phase that has none of `who` yet, else to its first one. */
async function next(w, phase, who) {
	const { data } = await w.env.db.from('responses').select('id, phase_id, stimulus_id').eq('participant_id', w.ids[who] ?? w.ids.cam).order('created_at').order('id');
	const done = new Set(data.filter((r) => r.phase_id === phase.id).map((r) => r.stimulus_id));
	const all = phase.type === 'timeline' ? phase.timeline.trials.map((t) => t.id) : phase.type === 'review' ? data.filter((r) => r.phase_id === phase.reviewConfig.sourcePhase).map((r) => r.id) : w.config.stimuli.items.map((s) => s.id);
	const stimulusId = all.find((s) => !done.has(s)) ?? all[0] ?? 'none';
	const trial = phase.timeline?.trials.find((t) => t.id === stimulusId);
	const responseData = trial ? { left: trial.b, right: trial.a, chosen: trial.a, side: 'right', rt: 1234, hidden_ms: 5, position: 2 } : Object.fromEntries(widgetsOf(phase).map((x) => [x.id, '1']));
	return { phaseId: phase.id, stimulusId, responseData, responseIndex: 0 };
}
const P = '/e/[slug]/[phaseSlug]';
const sound = () => new File([new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0, 0, 0, 0, 1, 2, 3])], 'a.webm', { type: 'audio/webm;codecs=opus' });
const upload = (file) => {
	const form = new FormData();
	form.append('file', file);
	form.append('widgetId', 'voice');
	form.append('stimulusId', 's1');
	return form;
};

/** The requests that the participants' pages send: route, words, body, and the phase in the address. */
export const POSTS = [
	['/e/[slug]/auth', 'check', () => ({ action: 'check' })],
	['/e/[slug]/auth', 'sign in, known', (w) => ({ action: 'login', email: ` ${w.email.cam.toUpperCase()} ` })],
	['/e/[slug]/auth', 'sign in, unknown', (w) => ({ action: 'login', email: `dan.${w.tag}@example.com` })],
	['/e/[slug]/auth', 'register with a field left out', (w) => ({ action: 'register', email: `dan.${w.tag}@example.com`, registrationData: {} })],
	['/e/[slug]/auth', 'register', (w, who) => ({ action: 'register', email: `eve-${who}.${w.tag}@example.com`, registrationData: Object.fromEntries(w.config.registration.fields.map((f) => [f.id, f.options?.[0].value ?? '33'])) })],
	...[0, 1].flatMap((i) => [
		[`${P}/save`, `phase ${i + 1}`, (w, who) => phases(w)[i] && next(w, phases(w)[i], who), i],
		[`${P}/save`, `phase ${i + 1}, a field that is not there`, async (w, who) => phases(w)[i] && { ...(await next(w, phases(w)[i], who)), responseData: { other: '1' } }, i]
	]),
	[`${P}/save`, 'a stimulus that is not there', async (w, who) => ({ ...(await next(w, phases(w)[0], who)), stimulusId: 'none' }), 0],
	[`${P}/upload`, 'a recording', () => upload(sound()), 0],
	[`${P}/upload`, 'a file that is no sound', () => upload(new File(['hello'], 'a.webm', { type: 'audio/webm' })), 0],
	['/e/[slug]/complete/save', '', (w) => ({ responseData: Object.fromEntries((w.config.completion?.feedbackWidgets ?? []).map((x) => [x.id, '2'])) })],
	['/e/[slug]/complete/save', 'a second time', () => ({ responseData: {} })],
	['/e/[slug]/auth', 'sign in, halfway', (w) => ({ action: 'login', email: w.email.ben })],
	['/e/[slug]/auth', 'sign out', () => ({ action: 'logout' })]
];

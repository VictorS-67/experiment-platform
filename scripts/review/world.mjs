// A world of its own for a row of runs: an experiment made anew, its admins and its participants.
// Every date in it is old and fixed, so that a page shows the same words on each day.
import { createHash } from 'node:crypto';

export const PASSWORD = 'made-up-Password-1';
const BUCKET = 'experiments';
const DAY = 86_400_000;
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g;
const START = Date.UTC(2026, 2, 2, 9, 0, 0);
const at = (minutes) => new Date(START + minutes * 60_000).toISOString();
const must = ({ data, error }, what) => {
	if (error) throw new Error(`${what}: ${error.message}`);
	return data;
};

/** The admins: platform role, and role on the experiment. */
const ADMINS = {
	owner: ['admin', 'owner'],
	editor: ['admin', 'editor'],
	viewer: ['researcher', 'viewer'],
	stranger: ['admin', null]
};
/** The participants: the share of the experiment that each has done. */
const PARTICIPANTS = { ana: 1, ben: 0.5, cam: 0 };
export const VISITORS = [...Object.keys(ADMINS), 'ana', 'ben', 'nobody'];

/** Files for the stimuli in the storage, made here: a stick figure that moves. */
export async function storeStimuli(db) {
	const { error } = await db.storage.createBucket(BUCKET, { public: false });
	if (error && !/already exists/i.test(error.message)) throw error;
	const joints = ['Hips', 'Spine3', 'Neck', 'Head', 'RightArm', 'RightHand', 'LeftUpLeg', 'LeftFoot', 'RightUpLeg', 'RightFoot'];
	const pose = (hand) => [[0, 0, 2.6], [0, 0, 3.6], [0, 0, 4], [0, 0, 4.3], [0, -0.5, 3.6], [hand, -0.5, 3], [0, 0.3, 2.5], [0, 0.3, 0], [0, -0.3, 2.5], [0, -0.3, 0]];
	const figure = (reach) =>
		JSON.stringify({
			fps: 30, n_frames: 4, duration_s: 0.1, scale: 1000, joints,
			side: ['C', 'C', 'C', 'C', 'R', 'R', 'L', 'L', 'R', 'R'],
			bones: [[0, 1], [1, 2], [2, 3], [1, 4], [4, 5], [0, 6], [6, 7], [0, 8], [8, 9]],
			frames: [0, 1, 2, 3].map((i) => pose((reach * i) / 3)).flat(2).map((v) => Math.round(v * 1000))
		});
	for (const [name, reach] of [['m1', 0.5], ['m2', 1], ['m3', 1.5]])
		must(await db.storage.from(BUCKET).upload(`stimuli/pairs/${name}.json`, figure(reach), { contentType: 'application/json', upsert: true }), name);
}

/** A made-up value of a response widget: another one for each stimulus, the same in each run. */
function valueOf(widget, n) {
	const { min = 1, max = 5 } = widget.config ?? {};
	if (widget.type === 'likert') return String(min + (n % (max - min + 1)));
	return n % 3 === 2 ? `Words, with a comma and "quotes" ${n}` : `Some words ${n}`;
}

/** What the participant number `k`, who has done `share` of the experiment, has saved. */
function responsesOf(config, share, k) {
	const rows = [];
	const chunking = config.stimuli.chunking;
	const first = chunking?.chunkOrder === 'latin-square' ? k % chunking.chunks.length : 0; // the app starts each person on another chunk
	const chunks = chunking?.enabled ? [...chunking.chunks.slice(first), ...chunking.chunks.slice(0, first)] : null;
	for (const phase of config.phases) {
		const add = (stimulus_id, response_data, response_index = 0) => rows.push({ phase_id: phase.id, stimulus_id, response_data, response_index });
		if (phase.type === 'timeline') {
			(phase.timeline.practice ?? []).forEach((t, i) => add(t.id, { left: t.a, right: t.b, chosen: t.a, side: 'left', rt: 800 + 41 * i, hidden_ms: 0, position: i, role: 'practice', kind: null, pred: null }));
			phase.timeline.trials.forEach((t, i) => {
				const [left, right] = i % 2 ? [t.b, t.a] : [t.a, t.b];
				const side = i % 3 ? 'left' : 'right';
				add(t.id, { left, right, chosen: side === 'left' ? left : right, side, rt: 900 + 37 * i, hidden_ms: 0, position: i, role: t.role ?? 'main', kind: t.kind ?? null, pred: t.pred ?? null });
			});
		} else if (phase.type === 'review') {
			rows.filter((r) => r.phase_id === phase.reviewConfig.sourcePhase && Object.values(r.response_data).some((v) => v !== null)).forEach((source, i) =>
				add({ source }, Object.fromEntries(phase.reviewConfig.responseWidgets.map((w) => [w.id, valueOf(w, i)])))
			);
		} else {
			const visits = chunks ? chunks.flatMap((c) => c.blocks.flatMap((b) => b.stimulusIds).map((id) => [id, c.slug])) : config.stimuli.items.map((s) => [s.id, null]);
			const seen = {};
			visits.forEach(([id, chunk], i) => {
				const skipped = phase.gatekeeperQuestion?.initial && i === 1;
				const data = Object.fromEntries(phase.responseWidgets.map((w, k) => [w.id, skipped ? null : valueOf(w, i + k)]));
				seen[id] = (seen[id] ?? -1) + 1;
				add(id, chunk ? { ...data, _chunk: chunk } : data, seen[id]);
			});
		}
	}
	return rows.slice(0, Math.floor(rows.length * share));
}

/** A world named `tag`, a short word that no page holds by chance. */
export async function makeWorld(env, tag, config, status) {
	const { db, api, createClient } = env;
	const world = { tag, env, config: structuredClone(config), labels: {}, cookies: { nobody: {} }, ids: {}, email: {} };
	world.config.slug = `${config.slug}-${tag}`;
	world.config.status = status;
	world.slug = world.config.slug;
	const label = (id, name) => (world.labels[id] = `<${name}>`);
	await Promise.all(
		Object.entries({ ...ADMINS, colleague: ['admin', null] }).map(async ([who, [platform]]) => {
			const email = (world.email[who] = `${who}.${tag}@example.com`);
			const { user } = must(await db.auth.admin.createUser({ email, password: PASSWORD, email_confirm: true }), email);
			world.ids[who] = user.id;
			label(user.id, who);
			must(await db.from('admin_users').insert({ user_id: user.id, role: platform }), 'admin_users');
			const { session } = must(await createClient(api, env.anon, { auth: { persistSession: false } }).auth.signInWithPassword({ email, password: PASSWORD }), 'sign in');
			world.cookies[who] = { admin_access_token: session.access_token, admin_refresh_token: session.refresh_token };
		})
	);
	const { id } = must(await db.from('experiments').insert({ slug: world.slug, config: world.config, status, created_at: at(0), updated_at: at(1) }).select('id').single(), 'experiment');
	world.id = id;
	label(id, 'experiment');
	must(await db.from('experiment_config_versions').insert([1, 2].map((n) => ({ experiment_id: id, version_number: n, created_at: at(n), config: { ...world.config, version: n } }))), 'versions');
	must(await db.from('experiment_collaborators').insert(Object.entries(ADMINS).filter(([, [, role]]) => role).map(([who, [, role]], i) => ({ experiment_id: id, user_id: world.ids[who], role, added_by: world.ids.owner, added_at: at(2 + i) }))), 'collaborators');
	const fields = config.registration.fields;
	for (const [k, [who, share]] of Object.entries(PARTICIPANTS).entries()) {
		const email = (world.email[who] = `${who}.${tag}@example.com`);
		const data = Object.fromEntries(fields.map((f, i) => [f.id, f.type === 'number' ? String(30 + k) : (f.options?.[(i + k) % f.options.length].value ?? `${f.id} of ${who}`)]));
		const token = createHash('md5').update(email).digest('hex').replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5');
		// Ben's sign-in is old: the app gives a new token to such a visitor.
		const { id: pid } = must(await db.from('participants').insert({ experiment_id: id, email, registration_data: data, registered_at: at(10 + k), session_token: token, last_rotated_at: who === 'ben' ? at(10) : new Date().toISOString() }).select('id').single(), who);
		world.ids[who] = pid;
		label(pid, who);
		label(token, `session of ${who}`);
		world.cookies[who] = { session_token: token };
		const rows = responsesOf(config, share, k).map((row, i) => ({ row, time: at(60 * (k + 1) + i) }));
		const save = async (list) => {
			if (!list.length) return;
			const saved = must(await db.from('responses').insert(list.map(({ row, time }) => ({ ...row, stimulus_id: row.stimulus_id.source?.id ?? row.stimulus_id, experiment_id: id, participant_id: pid, created_at: time, updated_at: time }))).select('id'), 'responses');
			saved.forEach((r, i) => (list[i].row.id = r.id));
		};
		await save(rows.filter(({ row }) => !row.stimulus_id.source));
		await save(rows.filter(({ row }) => row.stimulus_id.source)); // a review response needs the id of its source
	}
	must(await db.from('experiments').update({ updated_at: at(1) }).eq('id', id), 'date');
	await dump(world);
	return world;
}

const TABLES = ['participants', 'responses', 'file_uploads', 'experiment_collaborators', 'pending_invites', 'experiment_config_versions'];

/** All that the database and the storage hold of a world, as rows by a name that says which one it is. */
export async function dump(world) {
	const { db } = world.env;
	const people = Object.values(world.ids);
	// A copy of the experiment, or a new one, belongs to the world too.
	const experiments = must(await db.from('experiments').select('*').like('slug', `%-${world.tag}%`), 'experiments');
	const all = [...new Set([world.id, ...experiments.map((e) => e.id)])];
	const tables = Object.fromEntries(await Promise.all(TABLES.map(async (t) => [t, must(await db.from(t).select('*').in('experiment_id', all), t)])));
	// And a role that one of its admins got on any other experiment.
	const roles = must(await db.from('experiment_collaborators').select('*').in('user_id', people), 'roles');
	tables.experiment_collaborators.push(...roles.filter((r) => !all.includes(r.experiment_id)));
	tables.experiments = experiments;
	tables.accounts = must(await db.from('review_accounts').select('id, email').like('email', `%.${world.tag}@%`), 'accounts');
	tables.admin_audit_log = must(await db.from('admin_audit_log').select('*').in('admin_user_id', people).order('id'), 'audit').map(({ id: _, ...r }, i) => ({ n: i, ...r }));
	tables.error_log = must(await db.from('error_log').select('message, url, method, status').like('url', `%${world.tag}%`).order('created_at'), 'errors').map((r, i) => ({ n: i, ...r }));
	for (const e of experiments) world.labels[e.id] ??= `<${e.slug.replace(`-${world.tag}`, '')}>`;
	const of = (r) => (r.experiment_id === world.id ? '' : ` of ${world.labels[r.experiment_id]}`);
	for (const a of tables.accounts) world.labels[a.id] ??= `<account of ${a.email.split('.')[0]}>`;
	for (const p of tables.participants) world.labels[p.id] ??= `<${p.email.split('.')[0]}${of(p)}>`;
	for (const r of [...tables.responses].sort((a, b) => a.created_at.localeCompare(b.created_at)))
		world.labels[r.id] ??= `<response of ${world.labels[r.participant_id]} in ${r.phase_id} to ${world.labels[r.stimulus_id] ?? r.stimulus_id}, ${r.response_index}${of(r)}>`;
	for (const v of tables.experiment_config_versions) world.labels[v.id] ??= `<version ${v.version_number}${of(v)}>`;
	const name = (t, r) => `${t} ${r.id ?? r.n ?? `${r.experiment_id} ${r.user_id}`}`;
	const rows = Object.fromEntries(Object.entries(tables).flatMap(([t, list]) => list.map((r) => [name(t, r), r])));
	const files = must(await db.storage.from(BUCKET).list(`audio/${world.id}`), 'files');
	for (const f of files) rows[`folder of files ${f.name}`] = {};
	return rows;
}

/** What changed between two dumps: rows that came, rows that went, and the fields that differ. */
export function difference(before, after) {
	const found = {};
	for (const name of new Set([...Object.keys(before), ...Object.keys(after)])) {
		if (!(name in before)) found[`new: ${name}`] = after[name];
		else if (!(name in after)) found[`gone: ${name}`] = true;
		else {
			const fields = Object.keys(after[name]).filter((k) => JSON.stringify(after[name][k]) !== JSON.stringify(before[name][k]));
			if (fields.length) found[`changed: ${name}`] = Object.fromEntries(fields.map((k) => [k, after[name][k]]));
		}
	}
	return found;
}

/** A result without what changes from run to run: ids and times by what they are, no token, no port. */
export function tidy(world, value) {
	const now = Date.now();
	const near = (text, time) => {
		const days = (time - now) / DAY;
		return days < -2 || days > 60 || Number.isNaN(days) ? text : Math.abs(days) < 1.5 ? '<now>' : `<now and ${Math.round(days)} days>`;
	};
	const clean = (s) =>
		s
			.replaceAll(`.${world.tag}@`, '@')
			.replaceAll(`.${world.tag}%40`, '%40')
			.replaceAll(`-${world.tag}`, '')
			.replace(/eyJ[\w-]+\.[\w-]+\.[\w-]+/g, '<token>')
			.replace(/(token=|code=)(?!<)[\w.-]+/g, (m, k) => (m.match(UUID) ? m : `${k}<token>`))
			.replace(UUID, (id) => world.labels[id] ?? '<id>')
			.replace(/\d{4}-\d\d-\d\d[T ]\d\d:\d\d(:\d\d(\.\d+)?)?(Z|[+-]\d\d(:?\d\d)?)?/g, (m) => near(m, Date.parse(m.replace(' ', 'T'))))
			.replace(/\b\d{4}-\d\d-\d\d\b/g, (m) => near(m, Date.parse(m)))
			.replace(/\b[A-Z][a-z]{2} \d{1,2}, \d{4}(, \d\d?:\d\d(:\d\d)?\s[AP]M)?/g, (m) => near(m, Date.parse(m.replace(/\s/g, ' '))))
			.replace(/(?<!\d)1[789]\d{11}(?!\d)/g, (m) => near(m, Number(m)))
			.replace(/\b(29|30)m( \d+s)?/g, '<wait>')
			.replaceAll(world.env.api, '<database>')
			.replace(/http:\/\/localhost:\d+/g, '<site>');
	const walk = (x) => {
		if (typeof x === 'string') return clean(x);
		if (Array.isArray(x)) return x.map(walk);
		if (x instanceof Date) return clean(x.toISOString());
		if (x && typeof x === 'object')
			return Object.fromEntries(
				Object.entries(x)
					.map(([k, v]) => [clean(k), walk(v)])
					.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
			);
		return x === undefined ? null : x;
	};
	return walk(value);
}

// What each page, endpoint and action of the app gives, for `touches.py` of the skill review-page.
//   node scripts/review/measure.mjs COPY EXAMPLES OUT.json [--ports 56320] [--site 5400] [--jobs 4]
//   node scripts/review/measure.mjs COPY EXAMPLES runs/OPTION.json --pictures PICTURES.json     takes the pictures of a review
// COPY is a copy of the repo with `npm ci` done, EXAMPLES the folder with examples.json (see examples.mjs).
// It needs Docker, the browser of the repo's Playwright, four free ports from --ports and one for each job from
// --site. It works in a folder of its own, on a Supabase of its own made from the copy's migrations, and leaves nothing.
import { spawn } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';

const HERE = dirname(fileURLToPath(import.meta.url));
const CLI = ['--yes', 'supabase@3.7.0']; // the version that .github/workflows/ci.yml pins
const UNUSED = 'studio,edge-runtime,logflare,vector,realtime,imgproxy,postgres-meta,supavisor';

const words = process.argv.slice(2).filter((a, i, all) => !a.startsWith('--') && !all[i - 1]?.startsWith('--'));
const option = (name, or) => { const i = process.argv.indexOf(`--${name}`); return i < 0 ? or : process.argv[i + 1]; };
if (words.length !== 3) { console.error(readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n').filter((l) => l.startsWith('//')).join('\n')); process.exit(2); }
const [copy, examples, out] = words.map((p) => resolve(p));
const ports = Number(option('ports', 56320)), site = Number(option('site', 5400)), jobs = Number(option('jobs', 4));
const plan = option('pictures', null) && JSON.parse(readFileSync(resolve(option('pictures')), 'utf8'));
const project = `review-probe-${ports}`;
const root = mkdtempSync(join(tmpdir(), 'review-measure-'));
const started = Date.now();
const say = (text) => console.log(`${((Date.now() - started) / 1000).toFixed(1).padStart(6)} s  ${text}`);
const children = new Set();
let up = false;
rmSync(out, { force: true }); // a run that fails leaves no older result behind

// Nothing of the shell reaches the app: a key of a real database in it would be used.
const clean = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/SUPABASE|SENTRY|VERCEL|DATABASE/.test(k)));
Object.assign(clean, { TZ: 'UTC', SUPABASE_TELEMETRY_DISABLED: '1' });

const run = (command, args, { cwd = root, env = clean } = {}) =>
	new Promise((done, fail) => {
		const child = spawn(command, args, { cwd, env });
		children.add(child);
		let text = '';
		child.stdout.on('data', (d) => (text += d));
		let errors = '';
		child.stderr.on('data', (d) => (errors += d));
		child.on('close', (code) => { children.delete(child); code ? fail(new Error(`${command} ${args[0].split("/").at(-1)} ended with ${code}\n${errors.slice(-3000)}${text.slice(-1000)}`)) : done(text); });
	});

/** The copy's own Supabase settings, with a name and ports of this run and no limit on sign-ins and letters. */
function settings(text) {
	let part = '';
	const mine = { 'api port': ports, 'db port': ports + 1, 'db shadow_port': ports + 2, 'local_smtp port': ports + 3 };
	return text.split('\n').map((line) => {
		part = line.match(/^\[(.+)\]/)?.[1] ?? part;
		const key = line.match(/^(\w+)\s*=/)?.[1];
		if (key === 'project_id') return `project_id = "${project}"`;
		if (mine[`${part} ${key}`]) return `${key} = ${mine[`${part} ${key}`]}`;
		if (part === 'auth.rate_limit' && key) return `${key} = 100000`;
		return line;
	}).join('\n');
}

let stopping = null;
/** Once only: a signal and the failure that it causes both come here. */
const stop = () =>
	(stopping ??= (async () => {
		for (const c of children) c.kill();
		if (up) await run('npx', [...CLI, 'stop', '--no-backup', '--project-id', project]).catch((e) => console.error(e.message));
		rmSync(root, { recursive: true, force: true });
	})());
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, async () => { await stop(); process.exit(130); });

/** Ids and orders that would be chance come from what a row holds, and the accounts can be read, in this database only. */
const STEADY = `
create or replace function review_id(t text) returns uuid language sql immutable as
	$$ select overlay(overlay(md5(t) placing '4' from 13) placing '8' from 17)::uuid $$;
create or replace function review_row() returns trigger language plpgsql as $$ begin
	if TG_TABLE_NAME = 'experiments' then NEW.id := review_id(NEW.slug);
	elsif TG_TABLE_NAME = 'participants' then NEW.id := review_id(NEW.experiment_id || NEW.email);
	else NEW.id := review_id(NEW.participant_id || NEW.phase_id || NEW.stimulus_id || NEW.response_index); end if;
	return NEW; end $$;
create trigger aa_review before insert on experiments for each row execute function review_row();
create trigger aa_review before insert on participants for each row execute function review_row();
create trigger aa_review before insert on responses for each row execute function review_row();
create view review_accounts as select id, email from auth.users;
revoke all on review_accounts from anon, authenticated;
grant select on review_accounts to service_role;
notify pgrst, 'reload schema';`;

async function main() {
	const rows = JSON.parse(readFileSync(join(examples, 'examples.json'), 'utf8'));
	const files = (await run('git', ['ls-files', '-co', '--exclude-standard', '-z'], { cwd: copy })).split('\0').filter(Boolean);
	for (const f of files) try { cpSync(join(copy, f), join(root, f)); } catch (e) { if (e.code !== 'ENOENT') throw e; }
	symlinkSync(join(copy, 'node_modules'), join(root, 'node_modules'));
	writeFileSync(join(root, 'supabase/config.toml'), settings(readFileSync(join(copy, 'supabase/config.toml'), 'utf8')));

	up = true;
	const status = JSON.parse((await run('npx', [...CLI, 'start', '-x', UNUSED])).split('\n').find((l) => l.startsWith('{')));
	if (status.API_URL !== `http://127.0.0.1:${ports}`) throw new Error(`not the database of this run: ${status.API_URL}`);
	say('its Supabase is up');
	await run('docker', ['exec', `supabase_db_${project}`, 'psql', '-v', 'ON_ERROR_STOP=1', '-U', 'postgres', '-c', STEADY]);
	const env = { ...clean, PUBLIC_SUPABASE_URL: status.API_URL, PUBLIC_SUPABASE_ANON_KEY: status.ANON_KEY, SUPABASE_SERVICE_ROLE_KEY: status.SERVICE_ROLE_KEY };
	const { createClient } = createRequire(join(root, 'package.json'))('@supabase/supabase-js');
	const { storeStimuli } = await import(pathToFileURL(join(HERE, 'world.mjs')).href);
	const code = `import('vite').then((v) => v.build({ logLevel: 'error', build: { minify: false, sourcemap: true } }))`;
	await Promise.all([storeStimuli(createClient(status.API_URL, status.SERVICE_ROLE_KEY, { auth: { persistSession: false } })), run('node', ['-e', code], { env })]);
	say('the app is built');

	// The long tasks go first.
	const parts = plan ? ['pictures'] : ['act', 'walk', 'look'];
	const queue = parts.flatMap((part) => rows.filter((r) => !plan || plan[r.id]).map((row) => ({ part, row, pictures: plan?.[row.id] })))
		.map((t, index) => ({ ...t, index, root, examples, api: status.API_URL, anon: status.ANON_KEY, service: status.SERVICE_ROLE_KEY, mail: status.MAILPIT_URL, out: join(root, `task-${index}.json`) }));
	const results = [];
	await Promise.all(Array.from({ length: jobs }, async (_, i) => {
		for (let task; (task = queue.shift()); ) {
			await run('node', [join(HERE, 'worker.mjs'), JSON.stringify({ ...task, port: site + i })], { env });
			const result = JSON.parse(readFileSync(task.out, 'utf8'));
			results.push({ id: task.row.id, ...result });
			say(`${task.row.id}, ${task.part}: ${Object.keys(result.found).length} runs in ${result.seconds.toFixed(1)} s`);
		}
	}));

	if (plan) return writeFileSync(out, JSON.stringify(Object.fromEntries(rows.map((r) => [r.id, results.find((x) => x.id === r.id)?.run ?? { error: null, pictures: {} }]))));
	const found = Object.fromEntries(rows.map((r) => [r.id, {}])), trace = structuredClone(found);
	const skipped = { 'scripts/*': 'a person runs these by hand, and some of them change or copy a whole database' };
	for (const r of results) { Object.assign(found[r.id], r.found); Object.assign(trace[r.id], r.trace); Object.assign(skipped, r.skipped); }
	const finds = 'page, endpoint and action of the app, asks for it as each kind of visitor, and takes a participant from the link to the end in a browser,';
	const line = 'Between the first boxes, a line joins code that ran, where one side names the other in its text or the framework calls it after `handle`; the call was not measured. Every other line comes from the runs.';
	writeFileSync(out, JSON.stringify({ found, trace, skipped, takes: 'an experiment', finds, unit: 'runs', line }));
	say(`${new Set(Object.values(found).flatMap(Object.keys)).size} runs on ${rows.length} examples, ${Object.keys(skipped).length} not run`);
}

let code = 0;
try { await main(); } catch (e) { console.error(e.message); code = 1; }
await stop();
say('stopped its Supabase and removed its folder');
process.exit(code);

// One task of the measurement, in a process of its own: the runs of one example in worlds of their own.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { openApp, reader } from './app.mjs';
import { pictures, walk } from './browser.mjs';
import { ASKED, FORMS, POSTS, QUERIES, TOGETHER, params } from './values.mjs';
import { PASSWORD, VISITORS, difference, dump, makeWorld, tidy } from './world.mjs';

const task = JSON.parse(process.argv[2]);
const { root, row, api, anon, service, mail, index } = task;
const need = createRequire(join(root, 'package.json'));
const { createClient } = need('@supabase/supabase-js');
const { unflatten } = await import(pathToFileURL(join(root, 'node_modules/devalue/index.js')).href);
const env = { api, anon, mail, createClient, password: PASSWORD, db: createClient(api, service, { auth: { persistSession: false, autoRefreshToken: false } }) };
const config = JSON.parse(readFileSync(join(task.examples, row.config), 'utf8'));
const app = await openApp(root, task.part === 'walk' || task.part === 'pictures' ? task.port : 0);
const found = {}, trace = {}, skipped = {};
let worlds = 0;
let run = null;
/** A world with a tag that is the same in each run, and an address of its own for the rate limits. */
const world = () => {
	app.ip = `10.1.${index}.${++worlds}`;
	return makeWorld(env, `zq${index}x${worlds}`, config, row.status);
};
const record = async (w, name, value, error, more = []) => {
	if (name in found) throw new Error(`two runs are named ${name}`);
	const result = error ? null : tidy(w, value);
	found[name] = { error: error ? String(tidy(w, error)) : null, value: result, shared: result };
	trace[name] = read([...(await app.coverage()), ...more]);
};

// ---- what an answer holds

const decode = (s) => s.replace(/&(amp|lt|gt|quot|#39|nbsp);/g, (_, k) => ({ amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", nbsp: ' ' })[k]);
/** The words of a page with its links, fields and pictures. */
function words(html) {
	const title = html.match(/<title>([^]*?)<\/title>/)?.[1] ?? '';
	const body = html
		.slice(Math.max(0, html.indexOf('<body')))
		.replace(/<!--[^]*?-->|<(script|style|svg)\b[^]*?<\/\1>/g, '')
		.replace(/<(a|input|select|option|textarea|button|form|img|video|audio|source)\b([^>]*)>/g, (_, tag, rest) => {
			const kept = [...rest.matchAll(/\s(href|value|name|type|action|src|placeholder|checked|selected|disabled|max|min|step|maxlength)(?:="([^"]*)")?/g)].map(([, k, v]) => (v === undefined || v === '' ? k : `${k}=${k === 'src' ? v.split('?')[0] : v}`));
			return ` [${[tag, ...kept].join(' ')}] `;
		})
		.replace(/<[^>]+>/g, ' ');
	return decode(`${title} | ${body}`).replace(/\s+/g, ' ').trim();
}
const KEPT = ['location', 'content-disposition', 'content-type', 'cache-control', 'content-security-policy', 'x-frame-options', 'referrer-policy', 'permissions-policy', 'strict-transport-security', 'x-content-type-options'];
async function answer(response) {
	const text = await response.text();
	const type = response.headers.get('content-type') ?? '';
	const headers = Object.fromEntries(KEPT.filter((k) => response.headers.has(k)).map((k) => [k, response.headers.get(k).replace(/'(nonce|sha256)-[^']+'/g, "'$1'")]));
	const cookies = response.headers.getSetCookie().map((c) => c.replace(/=([^;]*)/, (_, v) => (v ? '=<set>' : '=<empty>')).replace(/Expires=[^;]+;?/i, ''));
	return { status: response.status, headers, cookies, text: type.includes('html') ? words(text) : text };
}
/** A page or a file for a visitor. The app can give a new token for an old one, and the visitor keeps it, as a browser does. */
async function ask(path, cookies) {
	const response = await app.ask(path, { cookies });
	const token = response.headers.getSetCookie().join().match(/session_token=([^;]+)/)?.[1];
	if (token && cookies.session_token) cookies.session_token = token;
	return response;
}
/** The data of a page, as its `load` functions give it. */
async function data(path, cookies) {
	const lines = (await (await ask(`${path}/__data.json`, cookies)).text()).split('\n').filter(Boolean);
	const revive = { Promise: (id) => `<later ${id}>` };
	return lines.map((line) => {
		const part = JSON.parse(line);
		if (part.type === 'chunk') return { later: part.id, data: unflatten(part.data, revive) };
		return part.nodes ? part.nodes.map((n) => (n?.type === 'data' ? unflatten(n.data, revive) : n)) : part;
	});
}
/** A refusal in one line, or null: the status, and what the visitor reads. */
const refusal = ({ status, text }) => (status >= 400 ? `${status} ${text.replace(/^.*?\| /, '')}` : null);

// ---- the routes, from the build

const routes = [];
for (const r of app.manifest._.routes) {
	const actions = r.page ? Object.keys((await app.manifest._.nodes[r.page.leaf]()).server?.actions ?? {}) : [];
	const endpoint = r.endpoint ? Object.keys(await r.endpoint()).filter((k) => /^[A-Z]+$/.test(k)) : [];
	routes.push({ id: r.id, page: !!r.page, actions, methods: endpoint });
}
routes.sort((a, b) => a.id.localeCompare(b.id));
const read = reader(root, new Set(routes.flatMap((r) => r.actions.map((a) => `src/routes${r.id}/+page.server.ts:${a}`))));
/** Every address that a route has in a world, with words for it. */
const addresses = (w, id) => {
	const values = params(w);
	return [...id.matchAll(/\[(\w+)\]/g)].reduce(
		(list, [hole, key]) => list.flatMap(([path, said]) => (values[key] ?? []).map((v, i) => [path.replace(hole, v), values[key].length > 1 ? [...said, `${key} ${i + 1}`] : said])),
		[[id, []]]
	);
};
const source = (id, name) => { try { return readFileSync(join(root, 'src/routes', id, name), 'utf8'); } catch { return ''; } };
const files = (id) => { try { return readdirSync(join(root, 'src/routes', id)).filter((f) => f.startsWith('+')); } catch { return []; } };

// ---- the parts

const parts = {
	/** Every page and endpoint that gives something, as each visitor. */
	async look() {
		const w = await world();
		for (const { id, page, methods } of routes) {
			if (!page && !methods.includes('GET')) continue;
			const asked = new Set(files(id).flatMap((f) => [...source(id, f).matchAll(ASKED)].map((m) => m[1])));
			const queries = [{}, ...(TOGETHER[id] ?? [])];
			for (const key of asked) {
				if (QUERIES[key]) queries.push(...QUERIES[key](w).map((v) => ({ [key]: v })));
				else skipped[`${id}?${key}=`] = 'the part gives no value for this parameter';
			}
			for (const who of VISITORS)
				for (const [path, said] of addresses(w, id))
					for (const query of queries) {
						if (Object.keys(query).length && !['owner', 'nobody'].includes(who)) continue;
						const search = new URLSearchParams(query).toString();
						const name = `GET ${id}${said.length ? ` (${said.join(', ')})` : ''}${search ? ` with ${Object.keys(query).map((k) => (k === 'path' ? k : `${k}=${/^\w+$/.test(query[k]) && query[k].length < 12 ? query[k] : 'one'}`)).join(' and ')}` : ''} as ${who}`;
						try {
							const got = await answer(await ask(search ? `${path}?${search}` : path, w.cookies[who]));
							if (page && got.status < 300) got.data = await data(path, w.cookies[who]);
							if (id === '/admin/backup' && got.status < 300) got.text = own(w, JSON.parse(got.text));
							await record(w, name, got, refusal(got));
						} catch (e) {
							await record(w, name, null, `what came cannot be read: ${e.message}`); // such as a file that breaks off
						}
					}
		}
	},

	/** Every action and every endpoint that writes, as each visitor, with what it leaves in the database. */
	async act() {
		const known = new Set([...FORMS.map(([id, action]) => `${id}?/${action}`), ...POSTS.map(([id]) => `POST ${id}`)]);
		for (const r of routes)
			for (const name of [...r.actions.map((a) => `${r.id}?/${a}`), ...r.methods.filter((m) => m !== 'GET').map((m) => `${m} ${r.id}`)])
				if (!known.has(name)) skipped[name] = 'the part does not say what to fill in';
		for (const who of VISITORS) {
			const w = await world();
			let before = await dump(w);
			const wrote = async (name, got) => {
				const after = await dump(w);
				const no = refusal(got);
				const letters = /invite|password/i.test(name) ? await mails(w) : [];
				await record(w, name, { ...got, wrote: difference(before, after), letters }, no);
				before = after;
			};
			if (w.cookies[who].admin_access_token || who === 'nobody')
				for (const [id, action, said, fill] of FORMS) {
					if (!routes.some((r) => r.id === id && r.actions.includes(action))) continue;
					// Supabase sends one letter a second to an address.
					if (/resend|forgot/.test(`${id}${action}`) && ['owner'].includes(who)) await new Promise((done) => setTimeout(done, 1100));
					const [[path]] = id.endsWith('[participantId]') && action === 'reset' ? addresses(w, id).slice(-1) : addresses(w, id);
					const body = new URLSearchParams();
					for (const [k, v] of Object.entries(await fill(w))) body.append(k, v);
					const got = await answer(await app.ask(`${path}${action === 'default' ? '' : `?/${action}`}`, { cookies: w.cookies[who], method: 'POST', body, headers: { accept: 'application/json', 'x-sveltekit-action': 'true' } }));
					try {
						const form = JSON.parse(got.text);
						got.text = { ...form, data: form.data ? unflatten(JSON.parse(form.data)) : null };
						if (form.type === 'error') got.status = form.status ?? form.error?.status ?? 500;
						if (form.type === 'failure') got.status = form.status;
					} catch { /* a page, not a form's answer */ }
					if (got.status >= 400 && typeof got.text !== 'string') got.text = JSON.stringify(got.text);
					await wrote(`${id}?/${action}${said && ` ${said}`} as ${who}`, got);
				}
			if (!['editor', 'viewer', 'stranger'].includes(who)) {
				// The admin's forms have deleted the experiment: the participants get a new one.
				const p = who === 'nobody' || who === 'owner' ? await world() : w;
				before = await dump(p);
				const cookies = { ...p.cookies[who] };
				for (const [id, said, fill, phase = 0] of POSTS) {
					const body = await fill(p, who);
					if (!body || !routes.some((r) => r.id === id && r.methods.includes('POST'))) continue;
					const path = id.replace('[slug]', p.slug).replace('[phaseSlug]', p.config.phases[phase].slug);
					const isForm = body instanceof FormData;
					const response = await app.ask(path, { cookies, method: 'POST', body: isForm ? body : JSON.stringify(body), headers: isForm ? {} : { 'content-type': 'application/json' } });
					// The app gives a new token for an old one, and the browser keeps it. Another person's sign-in is not kept.
					const token = response.headers.getSetCookie().join().match(/session_token=([^;]+)/)?.[1];
					if (token && cookies.session_token && !['login', 'register'].includes(body.action)) cookies.session_token = token;
					const got = await answer(response);
					const after = await dump(p);
					await record(p, `POST ${id}${said && ` ${said}`} as ${who}`, { ...got, wrote: difference(before, after) }, refusal(got));
					before = after;
				}
			}
		}
	},

	/** A participant at the browser, from the link to the end. */
	walk: () => walk({ app, need, world, record }),

	/** The screens that a review shows of one example. */
	async pictures() { run = await pictures({ app, list: task.pictures, need, world, addresses }); }
};

/** The rows of a backup that belong to a world, since others are at work in the same database. */
const own = (w, backup) => ({
	tables: Object.fromEntries(Object.entries(backup.tables ?? {}).map(([t, rows]) => [t, tidy(w, rows.filter((r) => JSON.stringify(r).match(new RegExp(`${w.tag}\\b|${w.id}`)))).sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)))])),
	keys: Object.keys(backup)
});

async function mails(w) {
	const got = await (await fetch(`${mail}/api/v1/search?query=${encodeURIComponent(`to:${w.tag}`)}`)).json();
	const letters = await Promise.all((got.messages ?? []).map(async (m) => (await fetch(`${mail}/api/v1/message/${m.ID}`)).json()));
	return letters.map((m) => ({ to: m.To[0].Address, subject: m.Subject, text: decodeURIComponent(m.Text.replace(/%(?![0-9A-F]{2})/g, '%25')) })).sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
}

const start = Date.now();
await app.coverage(); // what ran to open the app and find the routes belongs to no run
await parts[task.part]();
writeFileSync(task.out, JSON.stringify({ found, trace, skipped, run, seconds: (Date.now() - start) / 1000 }));
process.exit(0);

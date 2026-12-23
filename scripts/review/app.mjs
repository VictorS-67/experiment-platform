// The built app inside this process: a request goes in, its answer and the functions that ran come out.
import { createServer } from 'node:http';
import { existsSync, readFileSync } from 'node:fs';
import { Session } from 'node:inspector/promises';
import { createRequire } from 'node:module';
import { extname, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const TYPES = { '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.txt': 'text/plain', '.json': 'application/json' };

/** Reads the functions of a coverage report as `path:line:function`, by the source maps of the build. `actions` names the forms' functions, as `path:function`. */
export function reader(root, actions) {
	const { TraceMap, originalPositionFor, LEAST_UPPER_BOUND, GREATEST_LOWER_BOUND } = createRequire(join(root, 'package.json'))('@jridgewell/trace-mapping');
	const scripts = new Map();
	const load = (file) => {
		if (!scripts.has(file)) {
			let script = null;
			if (existsSync(`${file}.map`)) {
				const text = readFileSync(file, 'utf8');
				const lines = [0];
				for (let i = text.indexOf('\n'); i >= 0; i = text.indexOf('\n', i + 1)) lines.push(i + 1);
				script = { text, lines, map: new TraceMap(readFileSync(`${file}.map`, 'utf8')), named: new Map() };
			}
			scripts.set(file, script);
		}
		return scripts.get(file);
	};
	const named = (file, { functionName, ranges: [{ startOffset, endOffset }] }) => {
		const script = load(file);
		if (!script || !functionName) return null;
		if (!script.named.has(startOffset)) {
			let low = 0;
			for (let high = script.lines.length; high - low > 1; ) {
				const mid = (low + high) >> 1;
				if (script.lines[mid] <= startOffset) low = mid;
				else high = mid;
			}
			const at = (bias) => originalPositionFor(script.map, { line: low + 1, column: startOffset - script.lines[low], bias });
			const next = at(LEAST_UPPER_BOUND); // a component's function has its first mark after the word `function`
			const from = next.source ? next : at(GREATEST_LOWER_BOUND);
			const path = from.source && relative(root, resolve(file, '..', from.source));
			const name = functionName.replace(/\$\d+$/, '').split(/[. ]/).at(-1);
			const found = path?.startsWith('src/') && !path.startsWith('..') ? { place: `${path}:${from.line}:${name}`, name, words: new Set(script.text.slice(startOffset, endOffset).match(/[\w$]+/g)) } : null;
			script.named.set(startOffset, found);
		}
		return script.named.get(startOffset);
	};
	/** The report of one run: the functions, and who names whom. A call is a guess from the text: no coverage holds it. */
	return (reports) => {
		const ran = new Map();
		for (const { file, functions } of reports)
			for (const f of functions) {
				if (!f.ranges[0].count) continue;
				const found = named(file, f);
				if (found) ran.set(found.place, found);
			}
		const all = [...ran.values()];
		// The framework calls the functions of a route, after `handle` has let the request in.
		const isRoute = ({ place, name }) => /^src\/routes\//.test(place) && (/^(load|GET|POST|PUT|PATCH|DELETE|_page|_layout)$/.test(name) || actions.has(`${place.split(':')[0]}:${name}`));
		const calls = all.flatMap((a) => all.filter((b) => a !== b && (a.words.has(b.name) || (a.name === 'handle' && isRoute(b)))).map((b) => [a.place, b.place]));
		return { ran: all.map((f) => f.place).sort(), calls };
	};
}

export async function openApp(root, port) {
	const output = join(root, '.svelte-kit/output');
	const from = (path) => import(pathToFileURL(join(root, path)).href);
	const { Server } = await from('.svelte-kit/output/server/index.js');
	const { manifest } = await from('.svelte-kit/output/server/manifest.js');
	const { getRequest, setResponse } = await from('node_modules/@sveltejs/kit/src/exports/node/index.js');
	const server = new Server(manifest);
	await server.init({ env: process.env });
	const session = new Session();
	session.connect();
	await session.post('Profiler.enable');
	await session.post('Profiler.startPreciseCoverage', { callCount: true, detailed: false });
	const app = { manifest, output, ip: '10.0.0.1' };
	console.error = console.warn = () => {}; // the app's own log: many requests here are refused on purpose
	const respond = (request) => server.respond(request, { getClientAddress: () => app.ip });
	app.coverage = async () => {
		const { result } = await session.post('Profiler.takePreciseCoverage');
		return result.filter((s) => s.url.startsWith('file:') && s.url.includes('/output/server/')).map((s) => ({ file: fileURLToPath(s.url), functions: s.functions }));
	};
	/** One request with the cookies of a visitor, as a browser sends it. */
	app.ask = (path, { cookies = {}, method = 'GET', body, headers = {} } = {}) =>
		respond(
			new Request(`http://localhost:5173${path}`, {
				method,
				body,
				redirect: 'manual',
				headers: { cookie: Object.entries(cookies).map(([k, v]) => `${k}=${v}`).join('; '), ...(method === 'GET' ? {} : { origin: 'http://localhost:5173' }), ...headers }
			})
		);
	if (port) {
		const base = `http://localhost:${port}`;
		const web = createServer(async (req, res) => {
			const file = join(output, 'client', decodeURIComponent(new URL(req.url, base).pathname));
			if (extname(file) && file.startsWith(join(output, 'client')) && existsSync(file)) {
				res.setHeader('content-type', TYPES[extname(file)] ?? 'application/octet-stream');
				return res.end(readFileSync(file));
			}
			setResponse(res, await respond(await getRequest({ base, request: req })));
		});
		await new Promise((done, fail) => web.once('error', fail).listen(port, '127.0.0.1', done));
		app.site = base;
	}
	return app;
}

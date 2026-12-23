import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ExperimentConfigSchema } from '../../src/lib/config/schema';
import { spawnSync } from 'node:child_process';
import { distance } from './browser.mjs';
import { KINDS } from './examples.mjs';
import { ASKED, FORMS, POSTS, QUERIES, params } from './values.mjs';

// The measurement of a review runs in copies, not here. These tests catch what would make it miss something:
// a route, an action or a word that has another name now.

const root = new URL('../../', import.meta.url);
const read = (path: string) => readFileSync(new URL(path, root), 'utf8');
const list = (folder: string) => readdirSync(new URL(folder, root), { recursive: true, encoding: 'utf8' }).sort();
const routes = list('src/routes').filter((f) => /\+(page|server|layout)[.\w]*$/.test(f));
const idOf = (file: string) => `/${file.split('/').slice(0, -1).join('/')}`;
const source = (id: string, name: string) => (routes.includes(`${id.slice(1)}/${name}`) ? read(`src/routes${id}/${name}`) : '');
const src = list('src').filter((f) => /\.(svelte|ts|json)$/.test(f) && !f.includes('.test.')).map((f) => read(`src/${f}`)).join('\n');

/** The names of the actions of a page: the keys of its `actions`, which stand one tab deep. */
const actionsOf = (id: string) => {
	const text = source(id, '+page.server.ts').split(/export const actions\b[^{]*\{/)[1] ?? '';
	return [...text.split(/\n\};?/)[0].matchAll(/^\t(\w+):/gm)].map((m) => m[1]);
};

describe('the examples', () => {
	const configs = Object.entries(KINDS).map(([name, make]) => [name, make()] as const);

	it.each(configs)('%s is a config that the app takes', (_, config) => {
		expect(ExperimentConfigSchema.safeParse(config).error?.issues ?? []).toEqual([]);
	});
});

describe('the values of the measurement', () => {
	it('fill in every action of a page, and no other', () => {
		const inApp = routes.filter((f) => f.endsWith('+page.server.ts')).flatMap((f) => actionsOf(idOf(f)).map((a) => `${idOf(f)}?/${a}`));
		expect([...new Set(FORMS.map(([id, action]) => `${id}?/${action}`))].sort()).toEqual(inApp.sort());
	});

	it('hold a body for every method of an endpoint that writes, and no other', () => {
		const methods = (f: string) => [...read(`src/routes/${f}`).matchAll(/export (?:const|(?:async )?function) (POST|PUT|PATCH|DELETE)\b/g)].map((m) => m[1]);
		const inApp = routes.filter((f) => f.endsWith('+server.ts')).flatMap((f) => methods(f).map((m) => `${m} ${idOf(f)}`));
		expect([...new Set(POSTS.map(([id]) => `POST ${id}`))].sort()).toEqual(inApp.sort());
	});

	it('find a parameter in both forms in which the app reads one', () => {
		expect([..."search.get('one'); url.searchParams.get(\"two\")".matchAll(ASKED)].map((m) => m[1])).toEqual(['one', 'two']);
	});

	it('hold a value for every parameter of a route and of a query', () => {
		const text = routes.map((f) => read(`src/routes/${f}`)).join('\n');
		const asked = new Set([...text.matchAll(ASKED)].map((m) => m[1]));
		expect([...asked].filter((k) => !(k in QUERIES))).toEqual([]);
		const known = Object.keys(params({ config: KINDS.ratings(), ids: {}, slug: 'x', id: 'x' }));
		expect(routes.flatMap((f) => [...f.matchAll(/\[(\w+)\]/g)].map((m) => m[1])).filter((k) => !known.includes(k))).toEqual([]);
	});
});

describe('the browser of the measurement', () => {
	const browser = read('scripts/review/browser.mjs');

	it.each(['gatekeeper-yes', 'tl-choose', 'tl-btn', 'widget-', 'field-', 'bg-indigo-600', 'bg-emerald-50', 'spinner'])('looks for %s, which the app has', (name) => {
		expect(browser).toContain(name);
		expect(src).toContain(name);
	});
});

it('runs the version of the Supabase CLI that CI pins', () => {
	const version = read('scripts/review/measure.mjs').match(/supabase@([\d.]+)/)?.[1];
	expect(read('.github/workflows/ci.yml')).toContain(version);
});

describe('the figure', () => {
	const script = read('scripts/review/figure.html').match(/<script>([^]*)<\/script>/)![1];
	const makeFigure = new Function(`${script}; return makeFigure;`)();
	const screen = (label: string, sees: boolean) => ({ picture: 'data:,', w: 370, h: 262, as: 'x', label, sees, status: sees ? 200 : 404 });
	const four = (sees: boolean) => ['You', 'Ann', 'Bob', 'Eve'].map((n) => screen(n, sees));
	const figures = { draft: { before: [screen('', true)], right: four(true), today: four(false), options: { today: four(false) }, pictures: { one: screen('You', false) } } };
	const figure = makeFigure({ figures, esc: String });

	it('frames who gets the page and who does not', () => {
		expect(figure.first('draft', 'right', 'x').match(/class="see"/g)).toHaveLength(4);
		expect(figure.first('draft', 'today', 'x').match(/class="not"/g)).toHaveLength(4);
		expect(figure.cell('draft', 'today', false).match(/class="not"/g)).toHaveLength(4);
		expect(figure.why('draft', { text: 'x', pictures: ['one'] })).toContain('<image');
		expect(figure.key()).toContain('sees the page "not found"');
	});

	/** What figures.py gives. The app needs no Python, so these two tests wait for a machine that has it, as CI does. */
	const python = spawnSync('python3', ['--version']).status === 0;
	const made = (examples: object[], today: object) => {
		const code = 'import json, sys; sys.path.insert(0, "scripts/review"); from figures import figures; print(json.dumps(figures(*json.load(sys.stdin))))';
		const run = spawnSync('python3', ['-B', '-c', code], { cwd: root, input: JSON.stringify([{ examples }, { today }]), encoding: 'utf8' });
		expect(run.stderr).toBe('');
		return JSON.parse(run.stdout);
	};

	it.skipIf(!python)('takes the correct result from the screens of the twin, whatever their names', () => {
		const examples = [{ id: 'draft', screens: ['refused'], twin: 'active' }, { id: 'active', screens: ['let in'] }];
		const today = { draft: { pictures: { refused: screen('You', false) } }, active: { pictures: { 'let in': screen('You', true) } } };

		expect(made(examples, today).draft.right).toEqual([screen('You', true)]);
	});

	it('leaves each of eight visitors a line of their own', () => {
		const eight = { draft: { ...figures.draft, options: { today: [...four(true), ...four(false)] } } };
		const lines = [...makeFigure({ figures: eight, esc: String }).cell('draft', 'today', false).matchAll(/<text x="36" y="([\d.]+)"/g)].map((m) => Number(m[1]));

		expect(lines).toHaveLength(8);
		expect(Math.min(...lines.slice(1).map((y, i) => y - lines[i]))).toBeGreaterThanOrEqual(16);
	});

	it.skipIf(!python)('draws nothing where a review names no picture', () => {
		const bare = makeFigure({ figures: made([{ id: 'bare' }], { bare: { error: null, pictures: {} } }), esc: String });

		expect(figure.why('draft', { text: 'x' })).toBe('');
		expect(bare.first('bare', 'before', 'x') + bare.first('bare', 'today', 'x') + bare.cell('bare', 'today', false)).toBe('');
	});
});

describe('the distance of the pictures to what the visitors must get', () => {
	const got = { status: 404, words: 'Not found' };

	it.each([
		['counts the pictures that are not right', [{ ...got, right: 200 }, { ...got, right: 404 }, { ...got, right: 'Welcome' }], { off: 2 }],
		['is 0 when each picture is right', [{ ...got, right: 404 }, { ...got, right: 'Not found' }], { off: 0 }],
		['is not given when there is no picture', [], {}],
		['is not given when a picture does not say what is right', [{ ...got, right: 404 }, got], {}]
	])('%s', (_, checks, expected) => {
		expect(distance(checks)).toEqual(expected);
	});
});

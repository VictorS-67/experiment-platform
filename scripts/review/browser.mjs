// A browser at the built app: a participant who goes from the link to the end. What counts is what they
// read, and what the database holds after it. It takes the pictures of a review too.
import { join } from 'node:path';
import { difference, dump } from './world.mjs';

/** What a person sees: the words, and the state of each control, picture and player. */
const see = () => {
	const shown = (e) => e.checkVisibility({ checkVisibilityCSS: true, checkOpacity: true });
	const label = (e) => (e.labels?.[0]?.innerText || e.getAttribute('aria-label') || e.placeholder || e.title || e.name || '').trim();
	const controls = [...document.querySelectorAll('input, select, textarea, button, audio, video, img, progress, [role=progressbar], canvas')].filter(shown).map((e) => {
		const t = e.tagName.toLowerCase();
		if (t === 'button') return `${e.innerText.trim() || label(e)}${e.disabled ? ' (off)' : ''}${/bg-indigo-(50|600)/.test(e.className) ? ' (lit)' : ''}`;
		if (/audio|video|img/.test(t)) return `${t} ${decodeURIComponent((e.currentSrc || e.src).split('?')[0].split('/').slice(-2).join('/'))}`;
		if (/checkbox|radio/.test(e.type)) return `${e.type} ${label(e)}: ${e.checked}`;
		return `${t} ${label(e)}: ${t === 'select' ? [...e.options].map((o) => (o.selected ? `<${o.text}>` : o.text)).join('/') : (e.value ?? e.getAttribute('aria-valuenow') ?? '')}${e.disabled ? ' (off)' : ''}`;
	});
	const bars = [...document.querySelectorAll('[style*="width"], [style*="left"]')].filter(shown).map((e) => e.getAttribute('style'));
	return { path: decodeURIComponent(location.pathname + location.search), title: document.title, words: document.body.innerText.replace(/[ \t]+/g, ' ').replace(/\n+/g, '\n').trim(), controls, bars };
};

export async function openBrowser({ app, need, scale = 1 }) {
	const { chromium } = need('@playwright/test');
	const browser = await chromium.launch();
	/** A window for one visitor, with chance made the same in each run. No request leaves the machine. */
	const visitor = async (cookies) => {
		const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: scale, timezoneId: 'UTC', locale: 'en-US', reducedMotion: 'reduce' });
		await context.addCookies(Object.entries(cookies).map(([name, value]) => ({ name, value, url: app.site })));
		await context.route((u) => !['localhost', '127.0.0.1'].includes(u.hostname), (r) => r.abort());
		await context.addInitScript(() => {
			let seed = 7;
			Math.random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
			let n = 0;
			Crypto.prototype.randomUUID = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;
		});
		const page = await context.newPage();
		page.setDefaultTimeout(4000);
		const cdp = await context.newCDPSession(page);
		await cdp.send('Profiler.enable');
		await cdp.send('Profiler.startPreciseCoverage', { callCount: true, detailed: false });
		let open = 0;
		const errors = [];
		const real = (r) => r.resourceType() !== 'media';
		page.on('request', (r) => real(r) && open++);
		for (const end of ['requestfinished', 'requestfailed']) page.on(end, (r) => real(r) && open--);
		page.on('pageerror', (e) => errors.push(e.message));
		const settle = async () => {
			let last = '';
			for (let i = 0, same = 0; i < 250 && same < 3; i++) {
				await page.waitForTimeout(12);
				const now = await page.evaluate(() => document.body.innerHTML.length + document.body.innerText + !!document.querySelector('.spinner')).catch(() => `moving ${i}`);
				same = now === last && open <= 0 && !now.endsWith('true') ? same + 1 : 0;
				last = now;
			}
		};
		const client = async () => {
			const { result } = await cdp.send('Profiler.takePreciseCoverage').catch(() => ({ result: [] }));
			return result.filter((s) => s.url.startsWith(`${app.site}/_app/`)).map((s) => ({ file: join(app.output, 'client', new URL(s.url).pathname), functions: s.functions }));
		};
		return { page, context, settle, client, errors, see: () => page.evaluate(see) };
	};
	return { browser, visitor };
}

// ---- a participant

/** Answers one widget or one field of the registration. `k` makes the answers differ from step to step. */
async function fill(box, k) {
	const input = box.locator('input:visible, textarea:visible, select:visible').first();
	if (await input.count()) {
		const type = await input.evaluate((e) => e.type);
		if (type === 'select-one') await input.selectOption({ index: 1 + (k % ((await input.locator('option').count()) - 1)) });
		else await input.fill(type === 'number' ? String(30 + k) : `Some words, ${k}`);
		return;
	}
	const buttons = box.locator('button:visible');
	const n = await buttons.count();
	if (n) await buttons.nth(k % n).click();
}

/** Takes the next step of the screen: closes what lies over it, or answers and goes on. False where there is none. */
async function step(page, email, k) {
	const first = async (selector) => { const l = page.locator(selector).filter({ visible: true }); return (await l.count()) ? l.first() : null; };
	const next = (await first('[role=dialog] button.bg-indigo-600:enabled')) ?? (await first('[role=dialog] button:enabled')) ?? (await first('#gatekeeper-yes'));
	if (next) return next.click().then(() => true);
	const choice = page.locator('.tl-choose button:enabled').filter({ visible: true });
	if (await choice.count()) return choice.nth(k % 2).click().then(() => true);
	const go = await first('.tl-btn:enabled');
	if (go) return go.click().then(() => true);
	const link = (await first('form strong')) ? null : await first('input[type=email]');
	if (link) await link.fill(email);
	else {
		const boxes = page.locator('main [id^="widget-"]:not([id^="widget-input"]), form [id^="field-"], form .field, form > div:has(label)').filter({ visible: true });
		for (let i = 0; i < (await boxes.count()); i++) await fill(boxes.nth(i), k);
	}
	const main = page.locator('button.bg-indigo-600:enabled:not([id^="widget-"] *), button.bg-emerald-50:enabled').filter({ visible: true });
	if (!(await main.count())) return false;
	return main.last().click().then(() => true);
}

/** What the database holds now and did not hold `before`. How long an answer took is chance: only that it was measured is kept. */
async function saved(w, before) {
	const left = difference(before, await dump(w));
	for (const row of Object.values(left)) for (const key of ['rt', 'hidden_ms']) if (typeof row?.response_data?.[key] === 'number') row.response_data[key] = '<ms>';
	return left;
}

export async function walk({ app, need, world, record }) {
	const { browser, visitor } = await openBrowser({ app, need });
	const w = await world();
	/** Somebody new goes from the link to the end; `see` gets each screen. */
	const go = async (name, see) => {
		const v = await visitor({});
		let stuck = null, more = true, same = 0, old = '';
		await v.page.goto(`${app.site}/e/${w.slug}`);
		await v.settle();
		for (let n = 1; n < 60 && more && !stuck && same < 2; n++) {
			const seen = await v.see();
			await see(n, seen, v);
			same = JSON.stringify(seen) === old ? same + 1 : 0;
			old = JSON.stringify(seen);
			more = await step(v.page, `${name}.${w.tag}@example.com`, n).catch((e) => { stuck = e.message.split('\n')[0]; });
			await v.settle();
		}
		await v.context.close();
		// The end is the last page, or the wait for the next visit. A renamed button stops a person before it.
		const { path, words } = JSON.parse(old);
		if (!stuck && !path.endsWith('/complete') && !words.includes('You can resume in')) stuck = `stopped at ${path}`;
		return { stuck, errors: v.errors };
	};
	const before = await dump(w);
	const end = await go('dan', async (n, seen, v) => record(w, `a participant: screen ${n}`, seen, null, await v.client()));
	await record(w, 'a participant: what is saved', await saved(w, before));
	await record(w, 'a participant: errors in the page', end, end.stuck && `the participant could not go on: ${end.stuck}`);
	if (w.config.phases.some((p) => p.type === 'timeline')) {
		// One person alone does not show that all of them get the same order.
		const more = [];
		const { stuck, errors } = await go('eve', async (n, seen, v) => more.push(...(await v.client())));
		const { data } = await w.env.db.from('responses').select('response_data, participants!inner(email)').eq('experiment_id', w.id).order('created_at');
		const order = (name) => data.filter((r) => r.participants.email.startsWith(`${name}.`)).map(({ response_data: r }) => `${r.left} | ${r.right}`);
		await record(w, 'the orders of two participants', { dan: order('dan'), eve: order('eve'), 'errors in the page of the second one': errors }, stuck && `the second participant could not go on: ${stuck}`, more);
	}
	await browser.close();
}

// ---- pictures of screens, for the page of a review

/** What the words of a picture say of the screen that stands on it. */
const WHO = { owner: 'You, the owner', editor: 'A colleague you invited', viewer: 'A colleague who may only look', stranger: 'An admin you did not invite', ana: 'A participant who has finished', ben: 'A participant halfway', cam: 'A participant who has just joined', nobody: 'A participant' };

/** How many pictures are not what their visitor must get. Nothing where a picture does not say it: the page then never says "Correct". */
export const distance = (checks) =>
	!checks.length || checks.some((c) => c.right === undefined) ? {} : { off: checks.filter(({ right, status, words }) => (typeof right === 'number' ? right !== status : !words.includes(right))).length };

/** Takes the pictures that a review lists for one example; REFERENCE of the part: docs/agents/review-page.md. */
export async function pictures({ app, list, need, world, addresses }) {
	const { browser, visitor } = await openBrowser({ app, need, scale: 2 });
	const found = {};
	const checks = [];
	const w = await world();
	for (const { name, as = 'nobody', at, size = [370, 262], press = [], parts, right } of list) {
		const v = await visitor(w.cookies[as]);
		let { page } = v;
		await page.setViewportSize({ width: size[0], height: size[1] });
		const [[path]] = addresses(w, at);
		let response = await page.goto(app.site + path);
		await v.settle();
		for (const words of press) {
			const [next] = await Promise.all([v.context.waitForEvent('page', { timeout: 1500 }).catch(() => null), page.getByRole('button', { name: words }).or(page.getByRole('link', { name: words })).first().click()]);
			if (next) {
				page = next; // a link that opens a window of its own
				await page.setViewportSize({ width: size[0], height: size[1] });
				await page.waitForLoadState('networkidle');
			} else await v.settle();
		}
		if (press.length) response = await page.request.get(page.url()); // the page that the links led to
		// The slug and the addresses of the made-up people carry the tag of this run: a reader sees them without it.
		await page.evaluate((tag) => {
			const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
			while (walk.nextNode()) walk.currentNode.data = walk.currentNode.data.replaceAll(`-${tag}`, '').replaceAll(`.${tag}@`, '@');
		}, w.tag);
		const whole = { x: 0, y: 0, width: size[0], height: size[1] };
		const clips = parts ? await page.evaluate((list) => list.map(([from, to]) => {
			const find = (words) => [...document.querySelectorAll('h1, h2, h3, button, a, label, p, dt')].filter((e) => e.checkVisibility()).findLast((e) => e.textContent.trim().startsWith(words));
			const boxes = [from, to ?? from].map((words) => { const e = find(words); if (!e) throw new Error(`no ${words} on this page`); return (to ? e : e.closest('.bg-white, section, form') ?? e).getBoundingClientRect(); });
			const card = document.querySelector('main') .getBoundingClientRect();
			return { x: Math.max(0, card.x), y: Math.max(0, scrollY + boxes[0].top - 8), width: Math.min(innerWidth - card.x, card.width), height: boxes[1].bottom - boxes[0].top + 16 };
		}), parts) : [whole];
		const status = response.status();
		const words = (await page.locator('body').innerText()).replace(/\s+/g, ' ').trim();
		const sees = status < 400 && (press.length > 0 || new URL(page.url()).pathname === path);
		checks.push({ right, status, words });
		for (const [i, clip] of clips.entries())
			found[clips.length > 1 ? `${name} ${i + 1}` : name] = { as: parts ? undefined : as, label: WHO[as], status, sees, words, w: clip.width, h: clip.height, picture: `data:image/png;base64,${(await page.screenshot({ clip, fullPage: !!parts })).toString('base64')}` };
		const token = (await v.context.cookies()).find((c) => c.name === 'session_token')?.value;
		if (token && w.cookies[as].session_token) w.cookies[as].session_token = token; // a renewed one, for the next picture
		await v.context.close();
	}
	await browser.close();
	return { error: null, ...distance(checks), pictures: found };
}

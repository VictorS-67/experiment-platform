/**
 * jsPsych plugins of the timeline phase.
 *
 * PairPlugin: two motion stimuli side by side on one clock, and a choice
 * between them (buttons or the ← / → keys). The buttons wake up after
 * `min_view_s`. The trial ends only after `save` resolves, so an answer is
 * never lost: a failed save shows its error and a retry button.
 *
 * MessagePlugin: a text and one button (the end of the practice).
 *
 * Texts come from a `texts` function, read when the trial starts and again
 * on a `timeline-relabel` event at the trial's root element: the page sends
 * it when the participant changes the language, and the trial goes on in the
 * new language. A `timeline-abort` event at the root stops the trial's
 * listeners and animation: the page sends it before jsPsych's
 * abortExperiment, which ends a trial without the plugin. Texts are set with
 * textContent.
 */

import { ParameterType, type JsPsych, type JsPsychPlugin, type TrialType } from 'jspsych';
import { createMotionView, playTogether, DEFAULT_VIEW, type MotionAnim } from './motion-player';
import { RELABEL_EVENT, ABORT_EVENT } from './events';

export type PairChoice = { chosen: string; side: 'left' | 'right'; rt: number; hidden_ms: number };

export type PairTexts = {
	question: string;
	left_label: string;
	right_label: string;
	wait_label: string;
	error_label: string;
	retry_label: string;
	figure_label: string;
};

export type MessageTexts = { text: string; button_label: string };


const pairInfo = {
	name: 'motion-pair',
	version: '0.1.0',
	parameters: {
		left_id: { type: ParameterType.STRING, default: undefined },
		right_id: { type: ParameterType.STRING, default: undefined },
		left_anim: { type: ParameterType.OBJECT, default: undefined },
		right_anim: { type: ParameterType.OBJECT, default: undefined },
		texts: { type: ParameterType.FUNCTION, default: undefined },
		min_view_s: { type: ParameterType.FLOAT, default: 0 },
		yaw: { type: ParameterType.FLOAT, default: DEFAULT_VIEW.yaw },
		height: { type: ParameterType.INT, default: DEFAULT_VIEW.height },
		save: { type: ParameterType.FUNCTION, default: undefined }
	},
	data: {
		chosen: { type: ParameterType.STRING },
		side: { type: ParameterType.STRING },
		rt: { type: ParameterType.INT },
		hidden_ms: { type: ParameterType.INT }
	}
} as const;

type PairInfo = typeof pairInfo;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, text = ''): HTMLElementTagNameMap[K] {
	const e = document.createElement(tag);
	e.className = cls;
	if (text) e.textContent = text;
	return e;
}

export class PairPlugin implements JsPsychPlugin<PairInfo> {
	static info = pairInfo;
	constructor(private jsPsych: JsPsych) {}

	trial(display: HTMLElement, trial: TrialType<PairInfo>): Promise<void> {
		// A trial that jsPsych starts after the page has left (an abort while
		// jsPsych still waited for the document to load) shows nothing and
		// listens to nothing.
		if (!display.isConnected) return new Promise<void>(() => {});
		display.replaceChildren();
		const texts = trial.texts as () => PairTexts;
		const minView = trial.min_view_s ?? 0;
		const root = el('div', 'tl-pair');
		const question = el('p', 'tl-question');
		root.appendChild(question);
		const stage = el('div', 'tl-stage');
		const hosts = [el('div', 'tl-motion'), el('div', 'tl-motion')];
		hosts.forEach((h) => stage.appendChild(h));
		root.appendChild(stage);
		const choose = el('div', 'tl-choose');
		const buttons = { left: el('button', 'tl-btn'), right: el('button', 'tl-btn') };
		for (const b of Object.values(buttons)) {
			b.type = 'button';
			b.disabled = minView > 0;
			choose.appendChild(b);
		}
		root.appendChild(choose);
		// The note under the buttons: the wait text, a failed save's error and
		// retry button, or nothing.
		const note = el('p', 'tl-note');
		const error = el('span', 'tl-error');
		const retry = el('button', 'tl-btn tl-retry');
		retry.type = 'button';
		let noteState: 'wait' | 'error' | 'none' = minView > 0 ? 'wait' : 'none';
		root.appendChild(note);
		display.appendChild(root);

		const cam = { yaw: trial.yaw ?? DEFAULT_VIEW.yaw, height: trial.height ?? DEFAULT_VIEW.height, label: texts().figure_label };
		const views = [
			createMotionView(hosts[0], trial.left_anim as MotionAnim, cam),
			createMotionView(hosts[1], trial.right_anim as MotionAnim, cam)
		];
		const stop = playTogether(views);

		const paint = () => {
			const t = texts();
			question.textContent = t.question;
			buttons.left.textContent = t.left_label;
			buttons.right.textContent = t.right_label;
			for (const c of root.querySelectorAll('canvas')) c.setAttribute('aria-label', t.figure_label);
			error.textContent = t.error_label + ' ';
			retry.textContent = t.retry_label;
			if (noteState === 'wait') note.textContent = t.wait_label;
		};
		const setNote = (state: typeof noteState) => {
			noteState = state;
			if (state === 'error') note.replaceChildren(error, retry);
			else note.replaceChildren();
			paint();
		};
		paint();

		// Time counts only while the page is visible: the response time leaves
		// out the hidden time, and the buttons wake after `minView` seconds of
		// visible viewing. A trial can start while the page is hidden.
		const t0 = performance.now();
		let hidden = 0, hiddenSince: number | null = document.hidden ? t0 : null;
		let busy = false, open = minView <= 0, wake = 0, ended = false;
		const visibleMs = () => performance.now() - t0 - hidden;
		const armWake = () => {
			window.clearTimeout(wake);
			if (open || hiddenSince !== null) return;
			const left = minView * 1000 - visibleMs();
			if (left > 0) {
				wake = window.setTimeout(armWake, left);
				return;
			}
			open = true;
			for (const b of Object.values(buttons)) b.disabled = false;
			setNote('none');
		};
		// A listener that finds the trial gone from the page cleans up, should
		// no abort event have reached it.
		const gone = () => {
			if (root.isConnected) return false;
			cleanup();
			return true;
		};
		const onVis = () => {
			if (gone()) return;
			if (document.hidden) hiddenSince ??= performance.now();
			else if (hiddenSince !== null) {
				hidden += performance.now() - hiddenSince;
				hiddenSince = null;
			}
			armWake();
		};
		let pick: (side: 'left' | 'right') => void = () => {};
		// Arrow keys answer, but not while a select, an input or a text area
		// (such as the language select) has the focus, and not on a key held
		// down. A focused button does not stop them.
		const onKey = (e: KeyboardEvent) => {
			if (gone() || e.repeat) return;
			const target = e.target as HTMLElement | null;
			if (target?.closest?.('select, input, textarea') || target?.isContentEditable) return;
			if (e.key === 'ArrowLeft') pick('left');
			else if (e.key === 'ArrowRight') pick('right');
		};
		const cleanup = () => {
			ended = true;
			stop();
			window.clearTimeout(wake);
			document.removeEventListener('visibilitychange', onVis);
			window.removeEventListener('keydown', onKey);
			root.removeEventListener(RELABEL_EVENT, paint);
			root.removeEventListener(ABORT_EVENT, cleanup);
		};
		document.addEventListener('visibilitychange', onVis);
		window.addEventListener('keydown', onKey);
		root.addEventListener(RELABEL_EVENT, paint);
		root.addEventListener(ABORT_EVENT, cleanup);
		armWake();

		return new Promise<void>((resolve) => {
			const submit = async (choice: PairChoice) => {
				busy = true;
				for (const b of Object.values(buttons)) b.disabled = true;
				setNote('none');
				try {
					await (trial.save as (c: PairChoice) => Promise<unknown>)(choice);
				} catch {
					if (ended) return;
					retry.onclick = () => submit(choice);
					setNote('error');
					return;
				}
				if (ended) return;
				cleanup();
				display.replaceChildren();
				this.jsPsych.finishTrial(choice);
				resolve();
			};
			pick = (side: 'left' | 'right') => {
				if (!open || busy) return;
				const rt = Math.round(visibleMs());
				submit({ chosen: side === 'left' ? trial.left_id : trial.right_id, side, rt, hidden_ms: Math.round(hidden) });
			};
			buttons.left.onclick = () => pick('left');
			buttons.right.onclick = () => pick('right');
		});
	}
}

const messageInfo = {
	name: 'timeline-message',
	version: '0.1.0',
	parameters: {
		texts: { type: ParameterType.FUNCTION, default: undefined }
	},
	data: {}
} as const;

type MessageInfo = typeof messageInfo;

export class MessagePlugin implements JsPsychPlugin<MessageInfo> {
	static info = messageInfo;
	constructor(private jsPsych: JsPsych) {}

	trial(display: HTMLElement, trial: TrialType<MessageInfo>) {
		display.replaceChildren();
		const texts = trial.texts as () => MessageTexts;
		const root = el('div', 'tl-message');
		const text = el('p', 'tl-question');
		const button = el('button', 'tl-btn');
		button.type = 'button';
		const paint = () => {
			const t = texts();
			text.textContent = t.text;
			button.textContent = t.button_label;
		};
		paint();
		root.addEventListener(RELABEL_EVENT, paint);
		button.onclick = () => {
			root.removeEventListener(RELABEL_EVENT, paint);
			display.replaceChildren();
			this.jsPsych.finishTrial({});
		};
		root.append(text, button);
		display.appendChild(root);
	}
}

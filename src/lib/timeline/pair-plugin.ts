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
 * Text parameters are plain strings, set with textContent.
 */

import { ParameterType, type JsPsych, type JsPsychPlugin, type TrialType } from 'jspsych';
import { createMotionView, playTogether, DEFAULT_VIEW, type MotionAnim } from './motion-player';

export type PairChoice = { chosen: string; side: 'left' | 'right'; rt: number; hidden_ms: number };

const pairInfo = {
	name: 'motion-pair',
	version: '0.1.0',
	parameters: {
		left_id: { type: ParameterType.STRING, default: undefined },
		right_id: { type: ParameterType.STRING, default: undefined },
		left_anim: { type: ParameterType.OBJECT, default: undefined },
		right_anim: { type: ParameterType.OBJECT, default: undefined },
		question: { type: ParameterType.STRING, default: '' },
		left_label: { type: ParameterType.STRING, default: 'Left' },
		right_label: { type: ParameterType.STRING, default: 'Right' },
		wait_label: { type: ParameterType.STRING, default: '' },
		error_label: { type: ParameterType.STRING, default: 'Failed to save. Please try again.' },
		retry_label: { type: ParameterType.STRING, default: 'Try again' },
		min_view_s: { type: ParameterType.FLOAT, default: 0 },
		figure_label: { type: ParameterType.STRING, default: '' },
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
		display.replaceChildren();
		const minView = trial.min_view_s ?? 0;
		const cam = { yaw: trial.yaw ?? DEFAULT_VIEW.yaw, height: trial.height ?? DEFAULT_VIEW.height, label: trial.figure_label ?? '' };
		const root = el('div', 'tl-pair');
		root.appendChild(el('p', 'tl-question', trial.question));
		const stage = el('div', 'tl-stage');
		const hosts = [el('div', 'tl-motion'), el('div', 'tl-motion')];
		hosts.forEach((h) => stage.appendChild(h));
		root.appendChild(stage);
		const choose = el('div', 'tl-choose');
		const buttons = {
			left: el('button', 'tl-btn', trial.left_label),
			right: el('button', 'tl-btn', trial.right_label)
		};
		for (const b of Object.values(buttons)) {
			b.type = 'button';
			b.disabled = minView > 0;
			choose.appendChild(b);
		}
		root.appendChild(choose);
		const note = el('p', 'tl-note', minView > 0 ? trial.wait_label : '');
		root.appendChild(note);
		display.appendChild(root);

		const views = [
			createMotionView(hosts[0], trial.left_anim as MotionAnim, cam),
			createMotionView(hosts[1], trial.right_anim as MotionAnim, cam)
		];
		const stop = playTogether(views);

		const t0 = performance.now();
		let hidden = 0, hidAt = 0, busy = false, open = minView <= 0;
		const onVis = () => {
			if (document.hidden) hidAt = performance.now();
			else if (hidAt) { hidden += performance.now() - hidAt; hidAt = 0; }
		};
		document.addEventListener('visibilitychange', onVis);
		const wake = window.setTimeout(() => {
			open = true;
			for (const b of Object.values(buttons)) b.disabled = false;
			note.textContent = '';
		}, minView * 1000);

		return new Promise<void>((resolve) => {
			const cleanup = () => {
				stop();
				window.clearTimeout(wake);
				document.removeEventListener('visibilitychange', onVis);
				window.removeEventListener('keydown', onKey);
			};
			const submit = async (choice: PairChoice) => {
				busy = true;
				for (const b of Object.values(buttons)) b.disabled = true;
				note.textContent = '';
				try {
					await (trial.save as (c: PairChoice) => Promise<unknown>)(choice);
				} catch {
					note.replaceChildren(el('span', 'tl-error', trial.error_label + ' '));
					const retry = el('button', 'tl-btn tl-retry', trial.retry_label);
					retry.type = 'button';
					retry.onclick = () => submit(choice);
					note.appendChild(retry);
					return;
				}
				cleanup();
				display.replaceChildren();
				this.jsPsych.finishTrial(choice);
				resolve();
			};
			const pick = (side: 'left' | 'right') => {
				if (!open || busy) return;
				const rt = Math.round(performance.now() - t0 - hidden);
				submit({ chosen: side === 'left' ? trial.left_id : trial.right_id, side, rt, hidden_ms: Math.round(hidden) });
			};
			const onKey = (e: KeyboardEvent) => {
				if (e.key === 'ArrowLeft') pick('left');
				else if (e.key === 'ArrowRight') pick('right');
			};
			window.addEventListener('keydown', onKey);
			buttons.left.onclick = () => pick('left');
			buttons.right.onclick = () => pick('right');
		});
	}
}

const messageInfo = {
	name: 'timeline-message',
	version: '0.1.0',
	parameters: {
		text: { type: ParameterType.STRING, default: '' },
		button_label: { type: ParameterType.STRING, default: 'Continue' }
	},
	data: {}
} as const;

type MessageInfo = typeof messageInfo;

export class MessagePlugin implements JsPsychPlugin<MessageInfo> {
	static info = messageInfo;
	constructor(private jsPsych: JsPsych) {}

	trial(display: HTMLElement, trial: TrialType<MessageInfo>) {
		display.replaceChildren();
		const root = el('div', 'tl-message');
		root.appendChild(el('p', 'tl-question', trial.text));
		const b = el('button', 'tl-btn', trial.button_label);
		b.type = 'button';
		b.onclick = () => {
			display.replaceChildren();
			this.jsPsych.finishTrial({});
		};
		root.appendChild(b);
		display.appendChild(root);
	}
}

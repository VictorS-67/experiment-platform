<!--
	A timeline phase, run by jsPsych: the pair trials of the phase in the
	participant's seeded order ($lib/timeline/order.ts), skipping the trials
	already saved, so a reload resumes at the first unanswered pair. Each trial
	is saved before the next one starts (see PairPlugin). When none is left,
	the phase's completion text and a button to the next phase or the end.
-->
<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import { goto } from '$app/navigation';
	import type { JsPsych } from 'jspsych';
	import { i18n } from '$lib/i18n/index.svelte';
	import { experiment } from '$lib/stores/experiment.svelte';
	import { participantStore } from '$lib/stores/participant.svelte';
	import { responseStore } from '$lib/stores/responses.svelte';
	import Header from '$lib/components/layout/Header.svelte';
	import { buildTimelineOrder, type TimelineStep } from '$lib/timeline/order';
	import type { PairChoice } from '$lib/timeline/pair-plugin';
	import type { MotionAnim } from '$lib/timeline/motion-player';
	import { persistResponse } from '$lib/services/response-save';
	import type { PhaseConfigType } from '$lib/config/schema';
	import type { ResponseRecord } from '$lib/services/data';

	type Props = {
		slug: string;
		phase: PhaseConfigType;
		participantId: string;
		participant: { id: string; email: string; registrationData: Record<string, unknown>; registeredAt: string };
		responses: ResponseRecord[];
		signedUrls: Record<string, string>;
	};
	let { slug, phase, participantId, participant, responses, signedUrls }: Props = $props();

	let status = $state<'loading' | 'running' | 'done' | 'error'>('loading');
	let progress = $state('');
	let stage: HTMLDivElement;

	const timeline = $derived(phase.timeline!);
	const nextPhase = $derived.by(() => {
		const phases = experiment.config?.phases ?? [];
		const i = phases.findIndex((p) => p.id === phase.id);
		return i >= 0 ? phases[i + 1] : undefined;
	});

	async function loadAnims(ids: string[]): Promise<Record<string, MotionAnim>> {
		const items = new Map((experiment.config?.stimuli.items ?? []).map((s) => [s.id, s]));
		const out: Record<string, MotionAnim> = {};
		await Promise.all(
			ids.map(async (id) => {
				const url = signedUrls[id] ?? items.get(id)?.url;
				if (!url) throw new Error(`no URL for stimulus ${id}`);
				const res = await fetch(url);
				if (!res.ok) throw new Error(`stimulus ${id}: HTTP ${res.status}`);
				out[id] = (await res.json()) as MotionAnim;
			})
		);
		return out;
	}

	// The trials saved so far: those loaded with the page, then each one the
	// participant answers here.
	const saved = new Set(untrack(() => responses).map((r) => r.stimulus_id));
	const anims: Record<string, MotionAnim> = {};

	// Restore the participant and the saved answers from the server data, as
	// the stimulus phase page does, so the header shows them after a reload.
	onMount(() => {
		participantStore.current = {
			id: participant.id,
			experimentId: experiment.id!,
			email: participant.email,
			registrationData: participant.registrationData,
			registeredAt: participant.registeredAt
		};
		responseStore.list = responses;
		responseStore.currentPhaseId = phase.id;
	});

	// Run the trials not saved yet. Returns a stop function.
	function run(): () => void {
		const steps = buildTimelineOrder(timeline, `${participantId}|${phase.id}`);
		const todo = steps.filter((s) => !saved.has(s.trialId));
		if (todo.length === 0) {
			status = 'done';
			return () => {};
		}
		status = 'loading';
		const practice = steps.filter((s) => s.role === 'practice');
		const main = steps.filter((s) => s.role !== 'practice');
		let cancelled = false;
		let jsPsych: JsPsych | null = null;

		// jsPsych reads `window` when it loads, so it is imported here, in the
		// browser only, and never during server rendering.
		Promise.all([
			import('jspsych'),
			import('$lib/timeline/pair-plugin'),
			loadAnims([...new Set(todo.flatMap((s) => [s.a, s.b]))].filter((id) => !anims[id]))
		]).then(
			([{ initJsPsych }, { PairPlugin, MessagePlugin }, loaded]) => {
				Object.assign(anims, loaded);
				if (cancelled) return;
				jsPsych = initJsPsych({
					display_element: stage,
					on_finish: () => {
						if (!cancelled) status = 'done';
					}
				});
				const pairTrial = (s: TimelineStep) => ({
					type: PairPlugin,
					left_id: s.left,
					right_id: s.right,
					left_anim: anims[s.left],
					right_anim: anims[s.right],
					question: i18n.localized(timeline.question),
					left_label: i18n.localized(timeline.choiceLabels.left),
					right_label: i18n.localized(timeline.choiceLabels.right),
					wait_label: i18n.localized(timeline.waitLabel, i18n.platform('timeline.wait')),
					error_label: i18n.platform('survey.save_error'),
					retry_label: i18n.platform('timeline.retry'),
					figure_label: i18n.platform('timeline.figure_label'),
					min_view_s: timeline.minViewSeconds,
					yaw: timeline.view.yaw,
					height: timeline.view.height,
					on_start: () => {
						progress = s.role === 'practice'
							? i18n.platform('timeline.practice_progress', { n: practice.indexOf(s) + 1, total: practice.length })
							: i18n.platform('timeline.progress', { n: s.position + 1, total: main.length });
					},
					save: async (c: PairChoice) => {
						const row = await persistResponse(slug, phase.slug, {
							phaseId: phase.id,
							stimulusId: s.trialId,
							responseData: { left: s.left, right: s.right, chosen: c.chosen, side: c.side, rt: c.rt, hidden_ms: c.hidden_ms, position: s.position },
							responseIndex: 0
						});
						responseStore.list = [...responseStore.list, row];
						saved.add(s.trialId);
					}
				});
				const todoPractice = todo.filter((s) => s.role === 'practice');
				const todoMain = todo.filter((s) => s.role !== 'practice');
				const tl: object[] = todoPractice.map(pairTrial);
				if (todoPractice.length > 0 && todoMain.length > 0) {
					tl.push({
						type: MessagePlugin,
						text: i18n.localized(timeline.practiceEndText, i18n.platform('timeline.practice_end')),
						button_label: i18n.platform('timeline.start'),
						on_start: () => (progress = '')
					});
				}
				tl.push(...todoMain.map(pairTrial));
				status = 'running';
				jsPsych.run(tl as Parameters<typeof jsPsych.run>[0]);
			},
			(e) => {
				console.error('timeline: failed to load jsPsych or the stimuli', e);
				if (!cancelled) status = 'error';
			}
		);
		return () => {
			cancelled = true;
			jsPsych?.abortExperiment();
			// The plugin's listeners stop once its trial has left the page.
			stage?.replaceChildren();
		};
	}

	// Run on mount, and again when the participant changes the language: a
	// trial's texts are set when it starts, so the current pair starts again in
	// the new language. The answers already saved are skipped.
	$effect(() => {
		void i18n.language;
		return untrack(run);
	});

	async function handleLogout() {
		await fetch(`/e/${slug}/auth`, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ action: 'logout' })
		});
		participantStore.current = null;
		responseStore.list = [];
		goto(`/e/${slug}`);
	}
</script>

<Header onLogout={handleLogout} />

<main class="tl-page">
	<h1 class="tl-title">{i18n.localized(phase.title)}</h1>
	{#if status === 'running' && progress}
		<p class="tl-progress" data-testid="timeline-progress">{progress}</p>
	{/if}
	{#if status === 'loading'}
		<p class="tl-note">{i18n.platform('timeline.loading')}</p>
	{:else if status === 'error'}
		<p class="tl-error" role="alert">{i18n.platform('timeline.load_error')}</p>
	{:else if status === 'done'}
		<section class="tl-done">
			<h2>{i18n.localized(phase.completion.title)}</h2>
			<p>{i18n.localized(phase.completion.body)}</p>
			{#if nextPhase}
				<button class="tl-btn" type="button" onclick={() => goto(`/e/${slug}/${nextPhase.slug}`)}>
					{i18n.localized(phase.completion.nextPhaseButton, i18n.platform('survey.next_phase'))}
				</button>
			{:else}
				<button class="tl-btn" type="button" onclick={() => (window.location.href = `/e/${slug}/complete`)}>
					{i18n.platform('survey.finish_experiment')}
				</button>
			{/if}
		</section>
	{/if}
	<div class="tl-stage-host" bind:this={stage}></div>
</main>

<style>
	/* The warm look of the pair tests: off-white ground, near-black ink, warm
	   greys and quiet borders. The plugin builds its DOM outside Svelte, so
	   its classes are styled through :global inside .tl-page. */
	.tl-page {
		--tl-bg: #fafaf7;
		--tl-ink: #1d1b18;
		--tl-muted: #77736b;
		--tl-line: #e2ded4;
		--tl-surface: #f1efe9;
		--motion-bg: #f1efe9;
		--motion-ink: #1d1b18;
		--motion-left: #6b665d;
		--motion-grid: #e2ded4;
		--motion-floor: #bdb7aa;
		max-width: 880px;
		margin: 0 auto;
		padding: 20px 16px 48px;
		color: var(--tl-ink);
		background: var(--tl-bg);
		min-height: calc(100vh - 64px);
	}
	.tl-title { font-size: 1.4rem; font-weight: 650; margin: 0 0 4px; }
	.tl-progress { color: var(--tl-muted); font-size: 0.9rem; margin: 0 0 12px; font-variant-numeric: tabular-nums; }
	.tl-page :global(.tl-question) { font-size: 1.2rem; margin: 12px 0; text-align: center; }
	.tl-page :global(.tl-stage) { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 14px; }
	.tl-page :global(.tl-motion) { border: 1px solid var(--tl-line); border-radius: 10px; overflow: hidden; background: var(--tl-surface); }
	.tl-page :global(.motion-canvas) { display: block; }
	.tl-page :global(.tl-choose) { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; margin-top: 12px; }
	.tl-page :global(.tl-btn) {
		font: inherit; font-size: 1.05rem; font-weight: 600; min-height: 48px; padding: 10px 18px;
		border: 1px solid #cfc9bc; border-radius: 10px; background: #fff; color: var(--tl-ink); cursor: pointer;
	}
	.tl-page :global(.tl-btn:hover:not(:disabled)) { background: var(--tl-surface); }
	.tl-page :global(.tl-btn:focus-visible) { outline: 2px solid var(--tl-ink); outline-offset: 2px; }
	.tl-page :global(.tl-btn:disabled) { color: #b0aa9d; cursor: default; }
	.tl-page :global(.tl-note) { color: var(--tl-muted); font-size: 0.9rem; text-align: center; min-height: 1.4em; margin-top: 8px; }
	.tl-page :global(.tl-error) { color: #9a3b2e; }
	.tl-page :global(.tl-retry) { font-size: 0.95rem; min-height: 40px; margin-left: 6px; }
	.tl-page :global(.tl-message) { text-align: center; padding: 40px 0; }
	.tl-done { text-align: center; padding: 40px 0; }
	.tl-done h2 { font-size: 1.3rem; font-weight: 650; margin-bottom: 8px; }
	.tl-done p { color: var(--tl-muted); margin-bottom: 20px; }
</style>

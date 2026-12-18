<script lang="ts">
	/**
	 * Phase page: a timeline phase runs in TimelinePhase (jsPsych); the
	 * stimulus-response and review phases in StimulusPhasePage. The chunked
	 * route renders this page too (timeline phases are not allowed there).
	 */
	import { page } from '$app/stores';
	import StimulusPhasePage from '$lib/components/participant/StimulusPhasePage.svelte';
	import TimelinePhase from '$lib/components/participant/TimelinePhase.svelte';

	let { data } = $props();
</script>

{#if data.phase.type === 'timeline'}
	<!-- Keyed by phase: going from one timeline phase to the next keeps this
	     route mounted, and TimelinePhase sets up its run once, on mount. -->
	{#key data.phase.id}
		<TimelinePhase
			slug={$page.params.slug ?? ''}
			phase={data.phase}
			participantId={data.participant.id}
			participant={data.participant}
			responses={data.responses}
			signedUrls={data.signedUrls}
		/>
	{/key}
{:else}
	<StimulusPhasePage {data} />
{/if}

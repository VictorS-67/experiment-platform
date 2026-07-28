import { describe, it, expect } from 'vitest';
import { resolveGateVisibility } from './gate-visibility';

// `hasExistingResponses` is chunkCompletion.has(currentItemId) on the phase
// page, which is also exactly what distinguishes gateMode 'engage' (false)
// from 'continue' (true). `hasGatePrompt` is whether gatePrompt resolved for
// the CURRENT gateMode — false when no gatekeeper is configured at all, and
// false on a first encounter when the gatekeeper is subsequent-only.
describe('resolveGateVisibility', () => {
	const base = {
		isReviewPhase: false,
		hasExistingResponses: false,
		allowMultipleResponses: false,
		hasGatePrompt: false
	};

	describe('review phases', () => {
		it('shows widgets and never a gate on an unanswered item', () => {
			expect(resolveGateVisibility({ ...base, isReviewPhase: true })).toEqual({
				showGatekeeper: false,
				showWidgets: true
			});
		});

		it('hides everything once answered', () => {
			expect(
				resolveGateVisibility({ ...base, isReviewPhase: true, hasExistingResponses: true })
			).toEqual({ showGatekeeper: false, showWidgets: false });
		});
	});

	describe('revisiting a completed stimulus with re-answering disabled', () => {
		// Both hidden by design — the "already answered" note renders instead.
		it('hides both when a gatekeeper is configured', () => {
			expect(
				resolveGateVisibility({ ...base, hasExistingResponses: true, hasGatePrompt: true })
			).toEqual({ showGatekeeper: false, showWidgets: false });
		});

		it('hides both when no gatekeeper is configured', () => {
			expect(resolveGateVisibility({ ...base, hasExistingResponses: true })).toEqual({
				showGatekeeper: false,
				showWidgets: false
			});
		});
	});

	describe('first encounter', () => {
		it('gates when an initial prompt exists', () => {
			expect(resolveGateVisibility({ ...base, hasGatePrompt: true })).toEqual({
				showGatekeeper: true,
				showWidgets: false
			});
		});

		// The new capability: subsequent-only gatekeeper, so no prompt resolves
		// on a first encounter and the participant goes straight to the widgets.
		it('shows widgets directly when no prompt resolves for this encounter', () => {
			expect(
				resolveGateVisibility({ ...base, allowMultipleResponses: true })
			).toEqual({ showGatekeeper: false, showWidgets: true });
		});

		it('shows widgets directly when no gatekeeper is configured at all', () => {
			expect(resolveGateVisibility(base)).toEqual({
				showGatekeeper: false,
				showWidgets: true
			});
		});
	});

	describe('re-prompt after a save (allowMultipleResponses)', () => {
		it('gates when a prompt resolves', () => {
			expect(
				resolveGateVisibility({
					...base,
					hasExistingResponses: true,
					allowMultipleResponses: true,
					hasGatePrompt: true
				})
			).toEqual({ showGatekeeper: true, showWidgets: false });
		});

		// No gatekeeper configured: the widgets simply reappear blank for
		// another entry and the participant advances via the nav strip.
		it('reopens blank widgets when no gatekeeper is configured', () => {
			expect(
				resolveGateVisibility({
					...base,
					hasExistingResponses: true,
					allowMultipleResponses: true
				})
			).toEqual({ showGatekeeper: false, showWidgets: true });
		});
	});
});

/**
 * Decides whether the gatekeeper prompt and/or the response widgets are shown
 * for the current stimulus. Extracted from the phase page's
 * `resetForCurrentItem` so the full combination matrix is unit-testable.
 *
 * The key input is `hasGatePrompt` — whether a prompt actually resolved for the
 * CURRENT gateMode — rather than "is a gatekeeper configured". Those two differ
 * for a subsequent-only gatekeeper on a first encounter, and branching on the
 * latter while the markup branches on the former produces a dead screen: gate
 * shown, widgets hidden, nothing rendered.
 */
export interface GateVisibilityInput {
	isReviewPhase: boolean;
	/**
	 * `chunkCompletion.has(currentItemId)` — a response exists for this item in
	 * the current chunk view. Also what separates gateMode 'engage' from
	 * 'continue'.
	 */
	hasExistingResponses: boolean;
	allowMultipleResponses: boolean;
	/** A gatekeeper prompt resolved for the current gateMode. */
	hasGatePrompt: boolean;
}

export interface GateVisibility {
	showGatekeeper: boolean;
	showWidgets: boolean;
}

export function resolveGateVisibility({
	isReviewPhase,
	hasExistingResponses,
	allowMultipleResponses,
	hasGatePrompt
}: GateVisibilityInput): GateVisibility {
	if (isReviewPhase) {
		// Review phases never gate — widgets until the item has been answered.
		return { showGatekeeper: false, showWidgets: !hasExistingResponses };
	}
	if (hasExistingResponses && !allowMultipleResponses) {
		// Revisiting a completed stimulus with re-answering disabled. Both are
		// hidden by design; the "already answered" note renders instead.
		return { showGatekeeper: false, showWidgets: false };
	}
	if (hasGatePrompt) {
		return { showGatekeeper: true, showWidgets: false };
	}
	// No prompt for this encounter: either no gatekeeper at all, or a
	// subsequent-only gatekeeper on a first encounter.
	return { showGatekeeper: false, showWidgets: true };
}

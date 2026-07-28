import { describe, it, expect } from 'vitest';
import { ExperimentConfigSchema } from './schema';
import fullFeatureFixture from '../../../tests/e2e/fixtures/full-feature-config.json' with { type: 'json' };

// Minimal valid config for testing
function makeMinimalConfig(overrides: Record<string, unknown> = {}) {
	return {
		slug: 'test-experiment',
		metadata: {
			title: { en: 'Test' },
			languages: ['en'],
			defaultLanguage: 'en'
		},
		registration: {
			introduction: {
				title: { en: 'Intro' },
				body: { en: 'Body' }
			},
			fields: []
		},
		phases: [
			{
				id: 'p1',
				slug: 'survey',
				type: 'stimulus-response',
				title: { en: 'Survey' },
				completion: {
					title: { en: 'Done' },
					body: { en: 'Done body' }
				}
			}
		],
		stimuli: {
			type: 'video',
			items: [
				{ id: 'v1', filename: 'video1.mp4' },
				{ id: 'v2', filename: 'video2.mp4' }
			]
		},
		...overrides
	};
}

describe('ExperimentConfigSchema', () => {
	it('validates a minimal config', () => {
		const result = ExperimentConfigSchema.safeParse(makeMinimalConfig());
		expect(result.success).toBe(true);
	});

	it('rejects invalid slug', () => {
		const result = ExperimentConfigSchema.safeParse(
			makeMinimalConfig({ slug: 'Has Spaces!' })
		);
		expect(result.success).toBe(false);
	});

	it('requires at least one phase', () => {
		const result = ExperimentConfigSchema.safeParse(
			makeMinimalConfig({ phases: [] })
		);
		expect(result.success).toBe(false);
	});

	it('defaults status to draft', () => {
		const result = ExperimentConfigSchema.parse(makeMinimalConfig());
		expect(result.status).toBe('draft');
	});

	it('defaults version to 1', () => {
		const result = ExperimentConfigSchema.parse(makeMinimalConfig());
		expect(result.version).toBe(1);
	});

	it('accepts null tutorial', () => {
		const result = ExperimentConfigSchema.safeParse(
			makeMinimalConfig({ tutorial: null })
		);
		expect(result.success).toBe(true);
	});

	it('validates tutorial with allowSkip and introduction', () => {
		const result = ExperimentConfigSchema.safeParse(
			makeMinimalConfig({
				tutorial: {
					allowSkip: false,
					introduction: {
						title: { en: 'About' },
						body: { en: 'About text' }
					},
					welcome: {
						title: { en: 'Welcome' },
						body: { en: 'Welcome body' },
						buttonText: { en: 'Begin' }
					},
					steps: [],
					completion: {
						title: { en: 'Done' },
						body: { en: 'Done' },
						buttonText: { en: 'Go' }
					}
				}
			})
		);
		expect(result.success).toBe(true);
		if (result.success) {
			expect(result.data.tutorial?.allowSkip).toBe(false);
			expect(result.data.tutorial?.introduction?.title).toEqual({ en: 'About' });
		}
	});

	it('validates timestamp-range widget with timestampReviewMode', () => {
		const result = ExperimentConfigSchema.safeParse(
			makeMinimalConfig({
				phases: [
					{
						id: 'p1',
						slug: 'survey',
						type: 'stimulus-response',
						title: { en: 'Survey' },
						responseWidgets: [
							{
								id: 'ts1',
								type: 'timestamp-range',
								label: { en: 'Timestamp' },
								config: {
									timestampReviewMode: 'segment'
								}
							}
						],
						completion: {
							title: { en: 'Done' },
							body: { en: 'Done' }
						}
					}
				]
			})
		);
		expect(result.success).toBe(true);
	});

	it('validates chunking config', () => {
		const result = ExperimentConfigSchema.safeParse(
			makeMinimalConfig({
				stimuli: {
					type: 'video',
					items: [
						{ id: 'v1', filename: 'video1.mp4' },
						{ id: 'v2', filename: 'video2.mp4' },
						{ id: 'v3', filename: 'video3.mp4' },
						{ id: 'v4', filename: 'video4.mp4' }
					],
					chunking: {
						enabled: true,
						blockOrder: 'latin-square',
						withinBlockOrder: 'random-per-participant',
						chunks: [
							{
								id: 'chunk-1',
								slug: 'chunk-1',
								blocks: [
									{ id: 'happy', stimulusIds: ['v1', 'v2'] },
									{ id: 'sad', stimulusIds: ['v3', 'v4'] }
								]
							}
						]
					}
				}
			})
		);
		expect(result.success).toBe(true);
		if (result.success) {
			expect(result.data.stimuli.chunking?.enabled).toBe(true);
			expect(result.data.stimuli.chunking?.blockOrder).toBe('latin-square');
			expect(result.data.stimuli.chunking?.chunks).toHaveLength(1);
			expect(result.data.stimuli.chunking?.chunks[0].blocks).toHaveLength(2);
		}
	});

	it('rejects invalid chunk slug', () => {
		const result = ExperimentConfigSchema.safeParse(
			makeMinimalConfig({
				stimuli: {
					type: 'video',
					items: [],
					chunking: {
						enabled: true,
						chunks: [
							{
								id: 'c1',
								slug: 'Has Spaces!',
								blocks: []
							}
						]
					}
				}
			})
		);
		expect(result.success).toBe(false);
	});

	it('validates registration field with placeholder and defaultValue', () => {
		const result = ExperimentConfigSchema.safeParse(
			makeMinimalConfig({
				registration: {
					introduction: {
						title: { en: 'Intro' },
						body: { en: 'Body' }
					},
					fields: [
						{
							id: 'name',
							type: 'text',
							label: { en: 'Name' },
							placeholder: { en: 'Your name' },
							defaultValue: 'Anonymous',
							required: true
						}
					]
				}
			})
		);
		expect(result.success).toBe(true);
		if (result.success) {
			expect(result.data.registration.fields[0].placeholder).toEqual({ en: 'Your name' });
			expect(result.data.registration.fields[0].defaultValue).toBe('Anonymous');
		}
	});

	it('validates phase with allowRevisit false', () => {
		const result = ExperimentConfigSchema.safeParse(
			makeMinimalConfig({
				phases: [
					{
						id: 'p1',
						slug: 'survey',
						type: 'stimulus-response',
						title: { en: 'Survey' },
						allowRevisit: false,
						completion: {
							title: { en: 'Done' },
							body: { en: 'Done' }
						}
					}
				]
			})
		);
		expect(result.success).toBe(true);
		if (result.success) {
			expect(result.data.phases[0].allowRevisit).toBe(false);
		}
	});

	it('validates widget conditionalOn', () => {
		const result = ExperimentConfigSchema.safeParse(
			makeMinimalConfig({
				phases: [
					{
						id: 'p1',
						slug: 'survey',
						type: 'stimulus-response',
						title: { en: 'Survey' },
						responseWidgets: [
							{ id: 'w1', type: 'select', label: { en: 'Feeling' }, config: { options: [{ value: 'yes', label: { en: 'Yes' } }] } },
							{ id: 'w2', type: 'text', label: { en: 'Details' }, conditionalOn: { widgetId: 'w1', value: 'yes' } }
						],
						completion: { title: { en: 'Done' }, body: { en: 'Done' } }
					}
				]
			})
		);
		expect(result.success).toBe(true);
		if (result.success) {
			expect(result.data.phases[0].responseWidgets[1].conditionalOn).toEqual({ widgetId: 'w1', value: 'yes' });
		}
	});

	it('validates skipRules on phase', () => {
		const result = ExperimentConfigSchema.safeParse(
			makeMinimalConfig({
				phases: [
					{
						id: 'p1',
						slug: 'survey',
						type: 'stimulus-response',
						title: { en: 'Survey' },
						skipRules: [
							{
								targetStimulusId: 'v2',
								condition: { stimulusId: 'v1', widgetId: 'w1', operator: 'equals', value: 'no' }
							}
						],
						responseWidgets: [
							{
								id: 'w1', type: 'select', label: { en: 'Q' },
								config: { options: [{ value: 'no', label: { en: 'No' } }, { value: 'yes', label: { en: 'Yes' } }] }
							}
						],
						completion: { title: { en: 'Done' }, body: { en: 'Done' } }
					}
				]
			})
		);
		expect(result.success).toBe(true);
		if (result.success) {
			expect(result.data.phases[0].skipRules).toHaveLength(1);
			expect(result.data.phases[0].skipRules![0].condition.operator).toBe('equals');
		}
	});

	it('validates branchRules on phase', () => {
		const result = ExperimentConfigSchema.safeParse(
			makeMinimalConfig({
				phases: [
					{
						id: 'p1', slug: 'survey', type: 'stimulus-response', title: { en: 'Survey' },
						branchRules: [
							{ condition: { widgetId: 'w1', operator: 'equals', value: 'yes' }, nextPhaseSlug: 'follow-up' }
						],
						responseWidgets: [
							{
								id: 'w1', type: 'select', label: { en: 'Q' },
								config: { options: [{ value: 'yes', label: { en: 'Yes' } }, { value: 'no', label: { en: 'No' } }] }
							}
						],
						completion: { title: { en: 'Done' }, body: { en: 'Done' } }
					},
					{
						id: 'p2', slug: 'follow-up', type: 'stimulus-response', title: { en: 'Follow-up' },
						completion: { title: { en: 'Done' }, body: { en: 'Done' } }
					}
				]
			})
		);
		expect(result.success).toBe(true);
		if (result.success) {
			expect(result.data.phases[0].branchRules).toHaveLength(1);
			expect(result.data.phases[0].branchRules![0].nextPhaseSlug).toBe('follow-up');
		}
	});

	it('validates branchRules with optional stimulusId', () => {
		const result = ExperimentConfigSchema.safeParse(
			makeMinimalConfig({
				phases: [
					{
						id: 'p1', slug: 'survey', type: 'stimulus-response', title: { en: 'Survey' },
						branchRules: [
							{ condition: { widgetId: 'w1', stimulusId: 'v1', operator: 'not_equals', value: 'skip' }, nextPhaseSlug: 'deep-dive' }
						],
						responseWidgets: [{ id: 'w1', type: 'text', label: { en: 'Q' } }],
						completion: { title: { en: 'Done' }, body: { en: 'Done' } }
					},
					{
						id: 'p2', slug: 'deep-dive', type: 'stimulus-response', title: { en: 'Deep Dive' },
						completion: { title: { en: 'Done' }, body: { en: 'Done' } }
					}
				]
			})
		);
		expect(result.success).toBe(true);
		if (result.success) {
			expect(result.data.phases[0].branchRules![0].condition.stimulusId).toBe('v1');
			expect(result.data.phases[0].branchRules![0].condition.operator).toBe('not_equals');
		}
	});

	it('validates breakScreen in chunking config', () => {
		const result = ExperimentConfigSchema.safeParse(
			makeMinimalConfig({
				stimuli: {
					type: 'video',
					items: [{ id: 'v1' }, { id: 'v2' }],
					chunking: {
						enabled: true,
						chunks: [{ id: 'c1', slug: 'chunk-1', blocks: [{ id: 'b1', stimulusIds: ['v1', 'v2'] }] }],
						breakScreen: {
							title: { en: 'Break Time' },
							body: { en: 'Take a rest.' },
							duration: 10
						}
					}
				}
			})
		);
		expect(result.success).toBe(true);
		if (result.success) {
			expect(result.data.stimuli.chunking?.breakScreen?.title).toEqual({ en: 'Break Time' });
			expect(result.data.stimuli.chunking?.breakScreen?.duration).toBe(10);
		}
	});

	it('validates breakScreen without duration', () => {
		const result = ExperimentConfigSchema.safeParse(
			makeMinimalConfig({
				stimuli: {
					type: 'video',
					items: [{ id: 'v1' }],
					chunking: {
						enabled: true,
						chunks: [{ id: 'c1', slug: 'chunk-1', blocks: [] }],
						breakScreen: {
							title: { en: 'Break' },
							body: { en: 'Rest.' }
						}
					}
				}
			})
		);
		expect(result.success).toBe(true);
		if (result.success) {
			expect(result.data.stimuli.chunking?.breakScreen?.duration).toBeUndefined();
		}
	});

	// ---------- Negative cases for the new refinements ----------

	it('rejects unknown language code in LocalizedString (catches `jn` typo)', () => {
		const result = ExperimentConfigSchema.safeParse(
			makeMinimalConfig({
				metadata: {
					title: { en: 'Test', jn: '' },
					languages: ['en'],
					defaultLanguage: 'en'
				}
			})
		);
		expect(result.success).toBe(false);
	});

	it('rejects review phase missing reviewConfig', () => {
		const result = ExperimentConfigSchema.safeParse(
			makeMinimalConfig({
				phases: [
					{
						id: 'p1',
						slug: 'review-it',
						type: 'review',
						title: { en: 'Review' },
						completion: { title: { en: 'Done' }, body: { en: 'Done' } }
					}
				]
			})
		);
		expect(result.success).toBe(false);
		if (!result.success) {
			expect(result.error.issues.some((i) => i.message.includes('requires reviewConfig'))).toBe(true);
		}
	});

	it('rejects stimulus-response phase that has reviewConfig', () => {
		const result = ExperimentConfigSchema.safeParse(
			makeMinimalConfig({
				phases: [
					{
						id: 'p1',
						slug: 'survey',
						type: 'stimulus-response',
						title: { en: 'Survey' },
						reviewConfig: { sourcePhase: 'p1', responseWidgets: [] },
						completion: { title: { en: 'Done' }, body: { en: 'Done' } }
					}
				]
			})
		);
		expect(result.success).toBe(false);
	});

	it('rejects review phase whose sourcePhase points at unknown phase', () => {
		const result = ExperimentConfigSchema.safeParse(
			makeMinimalConfig({
				phases: [
					{
						id: 'p1',
						slug: 'survey',
						type: 'stimulus-response',
						title: { en: 'Survey' },
						completion: { title: { en: 'Done' }, body: { en: 'Done' } }
					},
					{
						id: 'r1',
						slug: 'review-it',
						type: 'review',
						title: { en: 'Review' },
						reviewConfig: { sourcePhase: 'does-not-exist', responseWidgets: [] },
						completion: { title: { en: 'Done' }, body: { en: 'Done' } }
					}
				]
			})
		);
		expect(result.success).toBe(false);
	});

	it('rejects skipRule whose target stimulus does not exist', () => {
		const result = ExperimentConfigSchema.safeParse(
			makeMinimalConfig({
				phases: [
					{
						id: 'p1', slug: 'survey', type: 'stimulus-response', title: { en: 'Survey' },
						responseWidgets: [{ id: 'w1', type: 'text', label: { en: 'Q' } }],
						skipRules: [{
							targetStimulusId: 'ghost',
							condition: { stimulusId: 'v1', widgetId: 'w1', operator: 'equals', value: 'no' }
						}],
						completion: { title: { en: 'Done' }, body: { en: 'Done' } }
					}
				]
			})
		);
		expect(result.success).toBe(false);
	});

	it('rejects branchRule pointing at unknown phase slug', () => {
		const result = ExperimentConfigSchema.safeParse(
			makeMinimalConfig({
				phases: [
					{
						id: 'p1', slug: 'survey', type: 'stimulus-response', title: { en: 'Survey' },
						responseWidgets: [{ id: 'w1', type: 'text', label: { en: 'Q' } }],
						branchRules: [
							{ condition: { widgetId: 'w1', operator: 'equals', value: 'yes' }, nextPhaseSlug: 'nowhere' }
						],
						completion: { title: { en: 'Done' }, body: { en: 'Done' } }
					}
				]
			})
		);
		expect(result.success).toBe(false);
	});

	it('rejects select widget with no options', () => {
		const result = ExperimentConfigSchema.safeParse(
			makeMinimalConfig({
				phases: [
					{
						id: 'p1', slug: 'survey', type: 'stimulus-response', title: { en: 'Survey' },
						responseWidgets: [{ id: 'w1', type: 'select', label: { en: 'Q' } }],
						completion: { title: { en: 'Done' }, body: { en: 'Done' } }
					}
				]
			})
		);
		expect(result.success).toBe(false);
	});

	it('rejects likert widget without min/max', () => {
		const result = ExperimentConfigSchema.safeParse(
			makeMinimalConfig({
				phases: [
					{
						id: 'p1', slug: 'survey', type: 'stimulus-response', title: { en: 'Survey' },
						responseWidgets: [{ id: 'w1', type: 'likert', label: { en: 'Q' } }],
						completion: { title: { en: 'Done' }, body: { en: 'Done' } }
					}
				]
			})
		);
		expect(result.success).toBe(false);
	});

	it('rejects chunking block referencing unknown stimulus id', () => {
		const result = ExperimentConfigSchema.safeParse(
			makeMinimalConfig({
				stimuli: {
					type: 'video',
					items: [{ id: 'v1', filename: 'a.mp4' }],
					chunking: {
						enabled: true,
						chunks: [{
							id: 'c1', slug: 'c-1',
							blocks: [{ id: 'b1', stimulusIds: ['v1', 'ghost'] }]
						}]
					}
				}
			})
		);
		expect(result.success).toBe(false);
	});

	it('rejects defaultLanguage not in languages list', () => {
		const result = ExperimentConfigSchema.safeParse(
			makeMinimalConfig({
				metadata: {
					title: { en: 'T' },
					languages: ['en'],
					defaultLanguage: 'ja'
				}
			})
		);
		expect(result.success).toBe(false);
	});

	it('rejects stimulus metadata with object value (no longer z.any())', () => {
		const result = ExperimentConfigSchema.safeParse(
			makeMinimalConfig({
				stimuli: {
					type: 'video',
					items: [{ id: 'v1', metadata: { tags: { nested: 'object' } } }]
				}
			})
		);
		expect(result.success).toBe(false);
	});

	// ---------- end negative cases ----------

	it('validates response widget with stepNumber and stepLabel', () => {
		const result = ExperimentConfigSchema.safeParse(
			makeMinimalConfig({
				phases: [
					{
						id: 'p1',
						slug: 'survey',
						type: 'stimulus-response',
						title: { en: 'Survey' },
						responseWidgets: [
							{
								id: 'w1',
								type: 'text',
								label: { en: 'Widget' },
								placeholder: { en: 'Type here' },
								stepNumber: 1,
								stepLabel: { en: 'Step 1' }
							}
						],
						completion: {
							title: { en: 'Done' },
							body: { en: 'Done' }
						}
					}
				]
			})
		);
		expect(result.success).toBe(true);
		if (result.success) {
			const w = result.data.phases[0].responseWidgets[0];
			expect(w.stepNumber).toBe(1);
			expect(w.stepLabel).toEqual({ en: 'Step 1' });
			expect(w.placeholder).toEqual({ en: 'Type here' });
		}
	});

	// Gatekeeper: nested {initial, subsequent?} shape (no flat fields)
	describe('GatekeeperQuestion', () => {
		const phaseWithGate = (
			gatekeeperQuestion: unknown,
			phaseOverrides: Record<string, unknown> = {}
		) => ({
			...makeMinimalConfig(),
			phases: [
				{
					id: 'p1',
					slug: 'survey',
					type: 'stimulus-response',
					title: { en: 'Survey' },
					gatekeeperQuestion,
					responseWidgets: [
						{
							id: 'w1',
							type: 'text',
							label: { en: 'Answer' }
						}
					],
					completion: { title: { en: 'Done' }, body: { en: 'Done' } },
					...phaseOverrides
				}
			]
		});

		const messages = (result: { success: boolean; error?: { issues: { message: string }[] } }) =>
			result.success ? [] : (result.error?.issues ?? []).map((i) => i.message);

		it('accepts initial-only nested shape', () => {
			const result = ExperimentConfigSchema.safeParse(
				phaseWithGate({
					initial: {
						text: { en: 'Engage?' },
						yesLabel: { en: 'Yes' },
						noLabel: { en: 'No' }
					}
				})
			);
			expect(result.success).toBe(true);
		});

		it('accepts initial + subsequent', () => {
			const result = ExperimentConfigSchema.safeParse(
				phaseWithGate({
					initial: {
						text: { en: 'Engage?' },
						yesLabel: { en: 'Yes' },
						noLabel: { en: 'No' }
					},
					subsequent: {
						text: { en: 'More?' },
						yesLabel: { en: 'Yes, more' },
						noLabel: { en: 'No, done' }
					}
				})
			);
			expect(result.success).toBe(true);
		});

		it('rejects flat (legacy) shape — must run config migrator', () => {
			const result = ExperimentConfigSchema.safeParse(
				phaseWithGate({
					text: { en: 'Engage?' },
					yesLabel: { en: 'Yes' },
					noLabel: { en: 'No' }
				})
			);
			expect(result.success).toBe(false);
		});

		// Subsequent-only: no gate on first encounter, gate on every re-prompt.
		// Requires allowMultipleResponses, since that is what makes a re-prompt
		// reachable at all.
		it('accepts subsequent-only when allowMultipleResponses is true', () => {
			const result = ExperimentConfigSchema.safeParse(
				phaseWithGate(
					{
						subsequent: {
							text: { en: 'More?' },
							yesLabel: { en: 'Yes, add another' },
							noLabel: { en: 'No, done' }
						}
					},
					{ allowMultipleResponses: true }
				)
			);
			expect(result.success).toBe(true);
		});

		it('rejects subsequent-only when allowMultipleResponses is false', () => {
			const result = ExperimentConfigSchema.safeParse(
				phaseWithGate({
					subsequent: {
						text: { en: 'More?' },
						yesLabel: { en: 'Yes' },
						noLabel: { en: 'No' }
					}
				})
			);
			expect(result.success).toBe(false);
			expect(messages(result).join('\n')).toContain('allowMultipleResponses');
		});

		it('rejects a gatekeeper with neither initial nor subsequent', () => {
			const result = ExperimentConfigSchema.safeParse(
				phaseWithGate({}, { allowMultipleResponses: true })
			);
			expect(result.success).toBe(false);
			expect(messages(result).join('\n')).toContain('at least one prompt');
		});

		it('rejects initial missing required label', () => {
			const result = ExperimentConfigSchema.safeParse(
				phaseWithGate({
					initial: {
						text: { en: 'Engage?' },
						yesLabel: { en: 'Yes' }
						// noLabel missing
					}
				})
			);
			expect(result.success).toBe(false);
		});
	});

	// Registration: select-or-other field type
	describe('RegistrationField — select-or-other', () => {
		const configWithField = (field: unknown) => ({
			...makeMinimalConfig(),
			registration: {
				introduction: { title: { en: 'Intro' }, body: { en: 'Body' } },
				fields: [field]
			}
		});

		it('accepts select-or-other with options + otherLabel', () => {
			const result = ExperimentConfigSchema.safeParse(
				configWithField({
					id: 'native_language',
					type: 'select-or-other',
					label: { en: 'Native language' },
					options: [
						{ value: 'en', label: { en: 'English' } },
						{ value: 'ja', label: { en: 'Japanese' } }
					],
					otherLabel: { en: 'Other' }
				})
			);
			expect(result.success).toBe(true);
		});

		it('rejects select-or-other without otherLabel', () => {
			const result = ExperimentConfigSchema.safeParse(
				configWithField({
					id: 'native_language',
					type: 'select-or-other',
					label: { en: 'Native language' },
					options: [{ value: 'en', label: { en: 'English' } }]
				})
			);
			expect(result.success).toBe(false);
		});

		it('rejects select-or-other without options', () => {
			const result = ExperimentConfigSchema.safeParse(
				configWithField({
					id: 'native_language',
					type: 'select-or-other',
					label: { en: 'Native language' },
					otherLabel: { en: 'Other' }
				})
			);
			expect(result.success).toBe(false);
		});

		it('rejects select-or-other with empty options', () => {
			const result = ExperimentConfigSchema.safeParse(
				configWithField({
					id: 'native_language',
					type: 'select-or-other',
					label: { en: 'Native language' },
					options: [],
					otherLabel: { en: 'Other' }
				})
			);
			expect(result.success).toBe(false);
		});
	});

	// E2E fixture must stay valid against the current schema
	it('validates the full-feature E2E fixture', () => {
		const result = ExperimentConfigSchema.safeParse(fullFeatureFixture);
		if (!result.success) {
			console.error(JSON.stringify(result.error.issues, null, 2));
		}
		expect(result.success).toBe(true);
	});

	// FieldOption: showConditionalField removed (silently dropped on parse)
	describe('FieldOption — showConditionalField removed', () => {
		it('strips showConditionalField from parsed output', () => {
			const result = ExperimentConfigSchema.safeParse({
				...makeMinimalConfig(),
				registration: {
					introduction: { title: { en: 'Intro' }, body: { en: 'Body' } },
					fields: [
						{
							id: 'choice',
							type: 'select',
							label: { en: 'Choice' },
							options: [
								{
									value: 'other',
									label: { en: 'Other' },
									showConditionalField: 'follow_up'
								}
							]
						}
					]
				}
			});
			expect(result.success).toBe(true);
			if (result.success) {
				const opt = result.data.registration.fields[0].options![0] as Record<string, unknown>;
				expect(opt.showConditionalField).toBeUndefined();
			}
		});
	});
});

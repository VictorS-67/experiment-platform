# Experiment Config Schema

Full Zod schema: `src/lib/config/schema.ts`

## Config Tree

```
ExperimentConfig
├── slug: string (lowercase alphanumeric + hyphens)
├── version: int (default 1)
├── status: "draft" | "active" | "paused" | "archived"
├── metadata
│   ├── title: LocalizedString          # Record<string, string>
│   ├── description: LocalizedString?
│   ├── languages: LanguageCode[]       # default ["en"]; codes from LANGUAGE_CODES in schema.ts
│   └── defaultLanguage: LanguageCode   # default "en"; must be in languages
├── registration
│   ├── introduction
│   │   ├── title, body: LocalizedString
│   │   ├── instructions: LocalizedStringArray?
│   │   └── additionalInfo: LocalizedString?
│   └── fields: RegistrationField[]
│       ├── id, type (text|number|email|select|multiselect|textarea|select-or-other)
│       ├── label: LocalizedString, placeholder: LocalizedString?
│       ├── required: boolean (default true), defaultValue: string?
│       ├── validation: { min?, max?, pattern? (max 200 chars), errorMessage? }?
│       ├── options: [{ value, label }]?                    # required for select/select-or-other
│       ├── otherLabel: LocalizedString?                    # select-or-other only
│       ├── otherPlaceholder: LocalizedString?              # select-or-other only
│       └── conditionalOn: { field, value }?
├── tutorial: TutorialConfig | null
│   ├── allowSkip: boolean?
│   ├── introduction?: { title, body, buttonText? }
│   ├── welcome: { title, body, buttonText }
│   ├── steps: TutorialStep[]
│   │   ├── id, targetSelector, title, body: LocalizedString
│   │   ├── instruction: LocalizedString?, position: top|bottom|left|right|center
│   │   ├── validation: { type: click|input|play|none, target?: string }?
│   │   └── autoAdvance: boolean?       # If true, overlay advances ~400ms after validation completes
│   ├── completion: { title, body, buttonText }
│   └── sampleStimuliIds: string[]
├── phases: PhaseConfig[] (min 1)
│   ├── id, slug, type: "stimulus-response" | "review" | "timeline"
│   ├── title: LocalizedString
│   ├── introduction: { title, body }?
│   ├── gatekeeperQuestion?
│   │   ├── initial?: { text, yesLabel, noLabel: LocalizedString }  # omit to gate ONLY on re-prompts
│   │   └── subsequent?: { text, yesLabel, noLabel: LocalizedString }  # re-prompt after a real response
│   │       # At least one of initial/subsequent is required.
│   │       # Omitting `initial` needs allowMultipleResponses: true, and the
│   │       # phase then records no skip rows (see "gatekeeperQuestion behaviour" below).
│   ├── responseWidgets: ResponseWidget[]       # For stimulus-response phases
│   ├── timeline?                               # Required for timeline phases, refused on others
│   │   ├── trialType: "pair"                   # two motion stimuli side by side, in sync, two-alternative choice
│   │   ├── question: LocalizedString, choiceLabels: { left, right: LocalizedString }
│   │   ├── waitLabel?, practiceEndText?: LocalizedString
│   │   ├── minViewSeconds: number (default 0)  # the choice buttons wake up after this
│   │   ├── view: { yaw (default 0, degrees), height (default 260, px) }
│   │   ├── randomizeSides: boolean (default true)
│   │   ├── repeatMinDistance: number (default 10)   # a repeat comes at least this far (min 1) after its original, or last if the list is too short
│   │   ├── practice: [{ id, a, b }] (default [])
│   │   └── trials: [{ id, a, b, kind?, role: "main"|"catch"|"repeat" (default main), of?, pred? }] (min 1)
│   │       # a, b: stimulus ids, different. pred: a or b. A repeat names in `of` a
│   │       # non-repeat trial of the same pair. Trial and practice ids are unique.
│   │       # A timeline phase takes no responseWidgets, gatekeeperQuestion,
│   │       # reviewConfig, skipRules or branchRules, and no chunked experiment has one.
│   ├── reviewConfig?                           # Required for review phases
│   │   ├── sourcePhase: string
│   │   ├── filterEmpty: boolean (default true)
│   │   ├── replayMode: "segment" | "full-highlight" (default "segment")
│   │   ├── allowNavigation: boolean (default false)   # If false, StimulusNav is hidden; sequential only
│   │   └── responseWidgets: ResponseWidget[]
│   ├── stimulusOrder: "sequential" | "random" | "random-per-participant"
│   ├── allowRevisit: boolean (default true)
│   ├── allowMultipleResponses: boolean (default false)
│   ├── skipRules: SkipRule[]?
│   ├── branchRules: BranchRule[]?
│   └── completion: PhaseCompletion
├── stimuli
│   ├── type: "video" | "image" | "audio" | "text" | "motion" | "mixed"   # motion: stick-figure JSON, played by timeline phases
│   ├── source: "upload" | "external-urls" | "supabase-storage"   # motion stimuli: not external-urls (CSP connect-src)
│   ├── storagePath: string?
│   ├── messageTemplate: string?                         # Text shown with each stimulus in stimulus-response phases, review phases and the tutorial, not in timeline phases; {metadata.<key>} takes the item's metadata value
│   ├── metadataKeys: string[]?                          # Editable list driving balance auto-gen + bulk import metadata columns
│   ├── items: StimulusItem[]
│   │   ├── id, type?, url?, filename?
│   │   ├── label: LocalizedString?
│   │   ├── metadata: Record<string, string|number|boolean|null>?
│   │   └── isAnchor: boolean?                            # Test-retest anchor — replicated once per chunk
│   └── chunking?: ChunkingConfig
│       ├── enabled: boolean
│       ├── chunkOrder: "sequential" | "latin-square" | "random-per-participant"  # default sequential
│       ├── blockOrder: "sequential" | "latin-square" | "random-per-participant"
│       ├── withinBlockOrder: "sequential" | "random" | "random-per-participant"
│       ├── minBreakMinutes: number?
│       ├── breakScreen?: { title?, body?, duration?, disabled? }   # All optional; falls back to platform defaults `survey.break_default_*`
│       └── chunks: [{ id, slug, label?, blocks: [{ id, label?, stimulusIds }] }]
└── completion?
    ├── title, body: LocalizedString
    ├── redirectUrl: string?
    ├── showSummary: boolean?
    └── feedbackWidgets: ResponseWidget[] (default [])
```

## Registration Field Types

| Type | UI Component | Notes |
|------|-------------|-------|
| `text` | `<input type="text">` | |
| `email` | `<input type="email">` | |
| `number` | `<input type="number">` | Supports `validation.min` / `validation.max` |
| `textarea` | `<textarea>` | |
| `select` | `<select>` dropdown | Requires `options` |
| `multiselect` | Toggle buttons | Requires `options` |
| `select-or-other` | `<select>` + conditional text | Requires `options` + `otherLabel`. Adds an "Other" entry automatically; when picked, an inline text input appears. Stores a **single string** in `registration_data[id]` — either the chosen option's value or the typed free-text. The UI-only sentinel `__OTHER__` is never stored. |

**`gatekeeperQuestion` behaviour**: The `initial` block renders on first encounter (no response for the stimulus yet in the current chunk view, so an anchor's first encounter comes again in each chunk visit); `subsequent` (if configured) renders on re-prompt after a real response. Clicking "No" on first encounter writes a skip row with JSON `null` per widget. Clicking "No" after a real response only advances — no DB write.

Both blocks are optional, but at least one is required. Omitting `initial` gives a **subsequent-only** gate: the participant sees the response widgets immediately on first encounter and is only prompted ("add another?") after each save. It requires `allowMultipleResponses: true`, since that is what makes a re-prompt reachable at all — the schema rejects the combination otherwise.

Omitting `initial` means the phase **records no skip rows**: the initial gate's "No" is their only writer, so "nothing to report" and "never reached" become indistinguishable in the exported data. Choose it deliberately.

## Response Widget Types

| Type | UI Component | Config Options | Storage |
|------|-------------|----------------|---------|
| `text` | `<input type="text">` | — | `{widgetId}: "value"` |
| `textarea` | `<textarea>` | `showCharCount`, `minLength`, `maxLength` | `{widgetId}: "value"` |
| `select` | `<select>` dropdown | `options` (required) | `{widgetId}: "selectedValue"` |
| `multiselect` | Toggle buttons | `options` (required) | `{widgetId}: "a,b,c"` |
| `number` | `<input type="number">` | `min`, `max`, `step` | `{widgetId}: "value"` |
| `likert` | Clickable number row | `min`, `max` (required), `minLabel`, `maxLabel` | `{widgetId}: "3"` |
| `slider` | `<input type="range">` | `min`, `max` (required), `step`, `minLabel`, `maxLabel` | `{widgetId}: "value"` |
| `timestamp-range` | Two capture buttons | `captureStartLabel`, `captureEndLabel`, `timestampReviewMode` | `{widgetId}: "start-end"` |
| `audio-recording` | MediaRecorder UI | `maxDurationSeconds`, `maxFileSizeMB` | `{widgetId}: "storage/path.webm"` |

Shared fields: `required` (default true), and the optional `conditionalOn`, `stepNumber`, `stepLabel`, `placeholder`.

**Timestamp-range detail**: The widget holds `"start,end"` comma-separated, and the save stores it as one value, `"start-end"`. `ReviewItemDisplay` detects pairs via hyphen-delimited regex and shows replay button.

## Sentinel keys in `response_data`

Beyond the widget keys, `response_data` can hold keys that start with `_`, which the platform adds. They are no widget answers:

| Key | Set by | Purpose |
|-----|--------|---------|
| `_chunk` | client save call (any chunked URL) | Records which chunk visit this response came from. |
| `_timestamp` | (legacy) | Was previously injected by some clients; current code paths don't add it. |

**Anchor behaviour** (`StimulusItem.isAnchor: true`): the auto-generator pulls anchors out of the regular pool and replicates them once per chunk. Each chunk visit asks for an anchor again: its gatekeeper engages afresh, its navigation button starts neutral, and the saved-responses card hides the ratings of other chunks (test-retest blinding). Legacy responses without `_chunk` credit no chunk for an anchor.

`docs/ARCHITECTURE.md`, "Pitfalls", gives the rules for code that reads these keys.

## Stimulus Naming

- **IDs**: Use the original filename (without extension) as the stimulus `id`, and the filename as `filename`. Example: `{ "id": "walk_happy_01", "filename": "walk_happy_01.mp4" }`.
- **Existing experiments**: Keep their stimulus IDs, numeric ones too. Saved responses reference a stimulus by its ID, so a changed ID separates the stimulus from its saved responses.
- **Storage**: `stimuli/{experiment-slug}/{filename}` in Supabase Storage

/**
 * The events the timeline page sends to the root element of the trial on
 * screen (see pair-plugin.ts). They live apart from the plugins so that the
 * page can import them at top level: the plugins import jsPsych, which reads
 * `window` when it loads.
 */

/** Read the texts again: the participant changed the language. */
export const RELABEL_EVENT = 'timeline-relabel';

/** Stop the trial's listeners and animation: the page is about to abort jsPsych. */
export const ABORT_EVENT = 'timeline-abort';

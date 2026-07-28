-- Admin data page: flag "stalled" participants (started, then went quiet)
-- without pulling raw responses client-side, which would hit the 1000-row
-- PostgREST cap on busy experiments.
--
-- Two things are needed per participant: when they last responded, and how much
-- of the stimulus set they have actually covered.

-- (1) last_response_at appended to the existing counts view.
--
-- CREATE OR REPLACE VIEW requires pre-existing columns to keep their names,
-- types and ORDER, with new ones appended at the end. participant_id and
-- response_count are untouched and last_response_at is added last, so this is a
-- legal, idempotent replace; callers selecting only the first two columns
-- continue to work unchanged.
CREATE OR REPLACE VIEW participant_response_counts
WITH (security_invoker = true) AS
SELECT
  participant_id,
  COUNT(*)::integer AS response_count,
  MAX(created_at) AS last_response_at
FROM responses
GROUP BY participant_id;

-- (2) Per-phase distinct-stimulus coverage.
--
-- Why a separate view instead of a COUNT(DISTINCT stimulus_id) column on the
-- one above: coverage MUST be grouped by phase as well as participant.
--
--   * Review phases store the SOURCE RESPONSE UUID in `stimulus_id`, not a
--     stimulus item id (see "Review phases use response UUIDs" in CLAUDE.md).
--     Those UUIDs never collide with real stimulus ids, so a participant-only
--     DISTINCT count adds +1 per review response and silently inflates
--     coverage -- 9/21 stimuli plus 12 reviews would read as a full 21/21.
--   * Phase grain also keeps multi-phase experiments honest: coverage is
--     compared against the stimulus set one phase at a time.
--
-- Counting DISTINCT stimulus_id rather than rows is the whole point: with
-- allowMultipleResponses a participant produces several rows per stimulus, so a
-- row count overstates how far through the set they are.
--
-- Skip rows count as covered -- the participant saw the stimulus and declined,
-- which is a completed decision, not a gap.
CREATE OR REPLACE VIEW participant_phase_stimulus_coverage
WITH (security_invoker = true) AS
SELECT
  participant_id,
  phase_id,
  COUNT(DISTINCT stimulus_id)::integer AS distinct_stimuli
FROM responses
GROUP BY participant_id, phase_id;

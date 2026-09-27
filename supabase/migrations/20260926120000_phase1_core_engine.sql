/*
# SCHOLAR Phase 1 — Core Academic Engine

STUDY → PROVE → SCORE → RECORD → PROGRESS

## Changes
1. study_sessions: records pause/break time, end reason (completed / PROVE IT),
   exit attempts, check-ins, the student's local calendar date, difficulty-
   weighted mastery %, and the Scholar Score / streak snapshot at save time.
   `engine_version = 1` marks sessions recorded by the Phase 1 engine; rows
   without it (legacy / seeded demo rows) are ignored by all statistics.
2. assessment_answers: stores the question bank id.
3. mastery_records: becomes a per-assessment mastery log (subject, topic,
   mastery %, session reference, timestamp). Legacy seeded aggregate rows
   (session_id IS NULL) are ignored.
4. record_study_session(): saves session + answers + mastery record + profile
   summary in ONE transaction, so a failure never leaves partial data.
5. Seeded performance values in app_settings (scholar/focus/mastery score,
   streak, totals, global rank) are removed: from now on they are derived
   from real completed sessions only. Identity settings (name, country,
   stage, Pro flag, goals) are untouched.

## Security
Unchanged from the core schema (single-tenant, no auth). The function runs
as SECURITY INVOKER so existing RLS policies apply. Server-side validation
and authentication are Phase 2.
*/

-- ============ STUDY SESSIONS ============
ALTER TABLE study_sessions
  ADD COLUMN IF NOT EXISTS paused_duration_sec int NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS break_duration_sec int NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS mastery_pct numeric NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS end_reason text,
  ADD COLUMN IF NOT EXISTS exit_attempts int NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS interaction_count int NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS local_date date,
  ADD COLUMN IF NOT EXISTS ended_at timestamptz,
  ADD COLUMN IF NOT EXISTS scholar_score_before numeric,
  ADD COLUMN IF NOT EXISTS scholar_score_after numeric,
  ADD COLUMN IF NOT EXISTS streak_after int,
  ADD COLUMN IF NOT EXISTS engine_version int;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'study_sessions_end_reason_check') THEN
    ALTER TABLE study_sessions ADD CONSTRAINT study_sessions_end_reason_check
      CHECK (end_reason IS NULL OR end_reason IN ('completed', 'prove_it_passed', 'prove_it_failed'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'study_sessions_engine_scores_check') THEN
    ALTER TABLE study_sessions ADD CONSTRAINT study_sessions_engine_scores_check
      CHECK (
        engine_version IS NULL OR (
          focus_component BETWEEN 0 AND 30
          AND mastery_component BETWEEN 0 AND 70
          AND session_score BETWEEN 0 AND 100
          AND mastery_pct BETWEEN 0 AND 100
          AND assessment_accuracy BETWEEN 0 AND 100
          AND actual_duration_sec >= 0
          AND paused_duration_sec >= 0
          AND break_duration_sec >= 0
          AND actual_duration_sec <= planned_duration_min * 60
          AND assessment_correct BETWEEN 0 AND assessment_total
          AND end_reason IS NOT NULL
          AND local_date IS NOT NULL
        )
      );
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_sessions_engine_ended
  ON study_sessions (engine_version, ended_at DESC);

-- ============ ASSESSMENT ANSWERS ============
ALTER TABLE assessment_answers
  ADD COLUMN IF NOT EXISTS question_id text;

CREATE INDEX IF NOT EXISTS idx_answers_session ON assessment_answers (session_id);

-- ============ MASTERY RECORDS ============
ALTER TABLE mastery_records
  ADD COLUMN IF NOT EXISTS topic_id uuid REFERENCES topics(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS topic_name text,
  ADD COLUMN IF NOT EXISTS session_id uuid REFERENCES study_sessions(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS recorded_at timestamptz DEFAULT now();

CREATE INDEX IF NOT EXISTS idx_mastery_session ON mastery_records (session_id);
CREATE INDEX IF NOT EXISTS idx_mastery_subject_recorded ON mastery_records (subject_id, recorded_at DESC);

-- ============ RESET SEEDED PERFORMANCE VALUES ============
DELETE FROM app_settings
WHERE key IN (
  'scholar_score', 'focus_score', 'mastery_score', 'avg_mastery', 'streak',
  'last_study_date', 'total_sessions', 'total_study_hours', 'total_study_seconds', 'global_rank'
);

-- ============ RECORD STUDY SESSION (atomic) ============
CREATE OR REPLACE FUNCTION record_study_session(
  p_session jsonb,
  p_answers jsonb,
  p_summary jsonb
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_session_id uuid;
  v_correct int;
  v_total int;
  v_total_sessions bigint;
  v_total_seconds bigint;
BEGIN
  IF p_answers IS NULL OR jsonb_typeof(p_answers) <> 'array' OR jsonb_array_length(p_answers) = 0 THEN
    RAISE EXCEPTION 'A study session must include its assessment answers';
  END IF;

  INSERT INTO study_sessions (
    subject_id, topic_id, subject_name, topic_name, study_mode,
    planned_duration_min, actual_duration_sec, paused_duration_sec, break_duration_sec,
    focus_score, mastery_score, session_score, mastery_pct,
    assessment_accuracy, assessment_total, assessment_correct,
    focus_component, mastery_component, retention_label,
    completed, end_reason, exit_attempts, interaction_count, local_date,
    scholar_score_before, scholar_score_after, streak_after, engine_version,
    started_at, ended_at, completed_at
  )
  SELECT
    s.subject_id, s.topic_id, s.subject_name, s.topic_name, s.study_mode,
    s.planned_duration_min, s.actual_duration_sec,
    COALESCE(s.paused_duration_sec, 0), COALESCE(s.break_duration_sec, 0),
    s.focus_component, s.mastery_component, s.session_score, s.mastery_pct,
    s.assessment_accuracy, s.assessment_total, s.assessment_correct,
    s.focus_component, s.mastery_component, s.retention_label,
    COALESCE(s.completed, false), s.end_reason,
    COALESCE(s.exit_attempts, 0), COALESCE(s.interaction_count, 0), s.local_date,
    s.scholar_score_before, s.scholar_score_after, s.streak_after, 1,
    s.started_at, s.ended_at,
    CASE WHEN COALESCE(s.completed, false) THEN s.ended_at END
  FROM jsonb_populate_record(NULL::study_sessions, p_session) AS s
  RETURNING id INTO v_session_id;

  -- Correctness is derived here from the stored indices, not trusted from the client flag.
  INSERT INTO assessment_answers (
    session_id, question_id, question_text, options,
    correct_index, chosen_index, difficulty, is_correct, time_spent_sec
  )
  SELECT
    v_session_id, a.question_id, a.question_text, a.options,
    a.correct_index, a.chosen_index, COALESCE(a.difficulty, 2),
    a.chosen_index IS NOT NULL AND a.chosen_index = a.correct_index,
    COALESCE(a.time_spent_sec, 0)
  FROM jsonb_populate_recordset(NULL::assessment_answers, p_answers) AS a;

  SELECT count(*) FILTER (WHERE is_correct), count(*)
  INTO v_correct, v_total
  FROM assessment_answers
  WHERE session_id = v_session_id;

  IF EXISTS (
    SELECT 1 FROM study_sessions
    WHERE id = v_session_id
      AND (assessment_correct <> v_correct OR assessment_total <> v_total)
  ) THEN
    RAISE EXCEPTION 'Assessment totals do not match the recorded answers';
  END IF;

  INSERT INTO mastery_records (
    subject_id, subject_name, topic_id, topic_name, session_id,
    mastery_pct, total_sessions, total_study_time_sec, avg_accuracy,
    recorded_at, updated_at
  )
  SELECT
    subject_id, subject_name, topic_id, topic_name, id,
    mastery_pct, 1, actual_duration_sec, assessment_accuracy,
    COALESCE(ended_at, now()), now()
  FROM study_sessions
  WHERE id = v_session_id;

  -- Profile summary (allow-listed keys only).
  INSERT INTO app_settings (key, value, updated_at)
  SELECT key, value, now()
  FROM jsonb_each_text(COALESCE(p_summary, '{}'::jsonb))
  WHERE key IN ('scholar_score', 'focus_score', 'mastery_score', 'avg_mastery', 'streak', 'last_study_date')
  ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now();

  -- Totals are always recomputed from the recorded sessions.
  SELECT count(*), COALESCE(sum(actual_duration_sec), 0)
  INTO v_total_sessions, v_total_seconds
  FROM study_sessions
  WHERE engine_version >= 1 AND completed;

  INSERT INTO app_settings (key, value, updated_at)
  VALUES
    ('total_sessions', v_total_sessions::text, now()),
    ('total_study_seconds', v_total_seconds::text, now())
  ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now();

  RETURN v_session_id;
END;
$$;

REVOKE ALL ON FUNCTION record_study_session(jsonb, jsonb, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION record_study_session(jsonb, jsonb, jsonb) TO anon, authenticated;

NOTIFY pgrst, 'reload schema';

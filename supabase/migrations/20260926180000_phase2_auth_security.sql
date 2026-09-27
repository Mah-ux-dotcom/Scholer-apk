/*
# SCHOLAR Phase 2 — Authentication, user isolation & trusted scoring

AUTHENTICATED STUDENT → SECURE DATA OWNERSHIP → TRUSTED ACADEMIC RECORD → TRUSTED SCORE

## Table classification
| Table                | Class                  | Client access (authenticated)          |
|----------------------|------------------------|----------------------------------------|
| student_profiles     | student-owned (NEW)    | SELECT own; UPDATE own identity columns |
| student_stats        | student-owned (NEW)    | SELECT own (server-written only)       |
| study_sessions       | student-owned          | SELECT own (server-written only)       |
| assessment_answers   | student-owned          | SELECT own (server-written only)       |
| mastery_records      | student-owned          | SELECT own (server-written only)       |
| student_achievements | student-owned          | SELECT own (no writes yet)             |
| friends              | student-owned          | SELECT own (no writes yet)             |
| challenges           | student-owned          | SELECT own (no writes yet)             |
| study_runs           | student-owned (NEW)    | SELECT own (server-written only)       |
| assessment_attempts  | system (NEW)           | none (holds option→answer mapping)     |
| question_bank        | system (NEW)           | none (answer keys)                     |
| subjects, topics     | public reference       | SELECT                                 |
| achievements         | public reference       | SELECT                                 |
| opportunities        | public reference/demo  | SELECT                                 |
| leaderboard_entries  | competition/demo       | SELECT (read-only demo rows)           |
| competitions         | competition/demo       | SELECT                                 |
| competition_results  | competition/demo       | SELECT (read-only demo rows)           |
| app_settings         | administrative/legacy  | none                                   |
Anonymous (anon) users get NO table access and cannot execute any function.

## Ownership
Student-owned tables gain `user_id uuid REFERENCES auth.users(id)`. RLS
policies compare it with auth.uid(). Clients have no INSERT/UPDATE/DELETE
grants on academic tables: all academic writes go through the SECURITY
DEFINER functions below, which derive the user from auth.uid() and never
accept an owner id from the client.

## Trusted scoring
1. start_study_session()  — server records the start time, mode and planned
   duration (planned duration is fixed per mode, validated for Custom).
2. start_assessment()     — server selects questions and shuffles options;
   the response contains no answer key.
3. grade_assessment()     — server grades the student's chosen options
   against question_bank.
4. record_study_session() — server validates the client-reported timing
   against its own clock, derives completion status, computes Focus,
   Mastery, Session Score, Scholar Score, streak and totals, and saves
   everything in one transaction. The client submits no scores.
The formulas mirror lib/scoring.ts (parity is checked by tests).

## Existing demo data
Legacy rows (Phase 1 / seeded) keep user_id = NULL and are therefore
invisible to every student. app_settings (the old shared demo profile)
becomes admin-only. Demo leaderboard / competition / opportunity rows stay
read-only and are labelled as demo in the UI. New students start with an
empty academic record.

## Real leaderboard (future, Phase 3)
Will be exposed through a SECURITY DEFINER function returning only
(display_name, country, scholar_score) from student_stats for students who
opt in. No client-writable leaderboard rows.
*/

-- ============ SHARED HELPERS ============

CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

-- ============ REMOVE OPEN PHASE 0/1 POLICIES ============
DO $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT schemaname, tablename, policyname
    FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename IN (
        'subjects', 'topics', 'study_sessions', 'assessment_answers', 'mastery_records',
        'achievements', 'student_achievements', 'leaderboard_entries', 'opportunities',
        'friends', 'challenges', 'competitions', 'competition_results', 'app_settings'
      )
  LOOP
    EXECUTE format('DROP POLICY %I ON %I.%I', r.policyname, r.schemaname, r.tablename);
  END LOOP;
END $$;

REVOKE ALL ON
  public.subjects, public.topics, public.study_sessions, public.assessment_answers,
  public.mastery_records, public.achievements, public.student_achievements,
  public.leaderboard_entries, public.opportunities, public.friends, public.challenges,
  public.competitions, public.competition_results, public.app_settings
FROM anon, authenticated;

-- The Phase 1 recorder accepted client-computed scores: remove it.
DROP FUNCTION IF EXISTS public.record_study_session(jsonb, jsonb, jsonb);

-- ============ STUDENT PROFILES ============
CREATE TABLE IF NOT EXISTS public.student_profiles (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  display_name text NOT NULL DEFAULT 'Student'
    CHECK (char_length(btrim(display_name)) BETWEEN 1 AND 80),
  country text NOT NULL DEFAULT '' CHECK (char_length(country) <= 80),
  country_code text NOT NULL DEFAULT '' CHECK (country_code ~ '^([A-Z]{2})?$'),
  educational_stage text NOT NULL DEFAULT 'high_school'
    CHECK (educational_stage IN ('primary', 'junior', 'high_school', 'university', 'masters', 'doctoral')),
  next_goal_score numeric NOT NULL DEFAULT 90 CHECK (next_goal_score BETWEEN 0 AND 100),
  target_opportunity text NOT NULL DEFAULT '' CHECK (char_length(target_opportunity) <= 200),
  target_required_score numeric NOT NULL DEFAULT 0 CHECK (target_required_score BETWEEN 0 AND 100),
  timezone text NOT NULL DEFAULT 'UTC',
  is_pro boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.student_profiles ENABLE ROW LEVEL SECURITY;

DROP TRIGGER IF EXISTS student_profiles_updated_at ON public.student_profiles;
CREATE TRIGGER student_profiles_updated_at
  BEFORE UPDATE ON public.student_profiles
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

REVOKE ALL ON public.student_profiles FROM anon, authenticated;
GRANT SELECT ON public.student_profiles TO authenticated;
-- Only identity/preference columns are client-editable (column privileges).
-- is_pro, timezone, user_id and timestamps are not.
GRANT UPDATE (
  display_name, country, country_code, educational_stage,
  next_goal_score, target_opportunity, target_required_score
) ON public.student_profiles TO authenticated;

DROP POLICY IF EXISTS student_profiles_select_own ON public.student_profiles;
CREATE POLICY student_profiles_select_own ON public.student_profiles
  FOR SELECT TO authenticated USING (user_id = (SELECT auth.uid()));
DROP POLICY IF EXISTS student_profiles_update_own ON public.student_profiles;
CREATE POLICY student_profiles_update_own ON public.student_profiles
  FOR UPDATE TO authenticated
  USING (user_id = (SELECT auth.uid()))
  WITH CHECK (user_id = (SELECT auth.uid()));

-- ============ STUDENT STATS (server-derived) ============
CREATE TABLE IF NOT EXISTS public.student_stats (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  scholar_score numeric NOT NULL DEFAULT 0,
  focus_score numeric NOT NULL DEFAULT 0,
  mastery_score numeric NOT NULL DEFAULT 0,
  avg_mastery numeric NOT NULL DEFAULT 0,
  streak int NOT NULL DEFAULT 0,
  last_study_date date,
  total_sessions int NOT NULL DEFAULT 0,
  total_study_seconds bigint NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.student_stats ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.student_stats FROM anon, authenticated;
GRANT SELECT ON public.student_stats TO authenticated;
DROP POLICY IF EXISTS student_stats_select_own ON public.student_stats;
CREATE POLICY student_stats_select_own ON public.student_stats
  FOR SELECT TO authenticated USING (user_id = (SELECT auth.uid()));

-- Every new auth user gets a profile and an empty stats row.
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  INSERT INTO public.student_profiles (user_id, display_name)
  VALUES (
    NEW.id,
    left(COALESCE(NULLIF(btrim(NEW.raw_user_meta_data ->> 'display_name'), ''), 'Student'), 80)
  )
  ON CONFLICT (user_id) DO NOTHING;
  INSERT INTO public.student_stats (user_id) VALUES (NEW.id)
  ON CONFLICT (user_id) DO NOTHING;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- Backfill users that existed before this migration.
INSERT INTO public.student_profiles (user_id, display_name)
SELECT u.id, left(COALESCE(NULLIF(btrim(u.raw_user_meta_data ->> 'display_name'), ''), 'Student'), 80)
FROM auth.users u
ON CONFLICT (user_id) DO NOTHING;
INSERT INTO public.student_stats (user_id)
SELECT u.id FROM auth.users u
ON CONFLICT (user_id) DO NOTHING;

-- ============ OWNERSHIP COLUMNS ============
ALTER TABLE public.study_sessions
  ADD COLUMN IF NOT EXISTS user_id uuid REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE public.assessment_answers
  ADD COLUMN IF NOT EXISTS user_id uuid REFERENCES auth.users(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS position int,
  ADD COLUMN IF NOT EXISTS explanation text;
ALTER TABLE public.mastery_records
  ADD COLUMN IF NOT EXISTS user_id uuid REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE public.student_achievements
  ADD COLUMN IF NOT EXISTS user_id uuid REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE public.friends
  ADD COLUMN IF NOT EXISTS user_id uuid REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE public.challenges
  ADD COLUMN IF NOT EXISTS user_id uuid REFERENCES auth.users(id) ON DELETE CASCADE;

CREATE INDEX IF NOT EXISTS idx_sessions_user_ended ON public.study_sessions (user_id, ended_at DESC);
CREATE INDEX IF NOT EXISTS idx_answers_user ON public.assessment_answers (user_id);
CREATE INDEX IF NOT EXISTS idx_mastery_user_recorded ON public.mastery_records (user_id, recorded_at DESC);
CREATE INDEX IF NOT EXISTS idx_student_achievements_user ON public.student_achievements (user_id);
CREATE INDEX IF NOT EXISTS idx_friends_user ON public.friends (user_id);
CREATE INDEX IF NOT EXISTS idx_challenges_user ON public.challenges (user_id);

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'study_sessions_trusted_owner_check') THEN
    ALTER TABLE public.study_sessions ADD CONSTRAINT study_sessions_trusted_owner_check
      CHECK (engine_version IS DISTINCT FROM 2 OR user_id IS NOT NULL);
  END IF;
END $$;

-- ============ RLS: STUDENT-OWNED (read own; no client writes) ============
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'study_sessions', 'assessment_answers', 'mastery_records',
    'student_achievements', 'friends', 'challenges'
  ]
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('GRANT SELECT ON public.%I TO authenticated', t);
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING (user_id = (SELECT auth.uid()))',
      t || '_select_own', t
    );
  END LOOP;
END $$;

-- ============ RLS: PUBLIC REFERENCE / DEMO (read-only) ============
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'subjects', 'topics', 'achievements', 'opportunities',
    'leaderboard_entries', 'competitions', 'competition_results'
  ]
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('GRANT SELECT ON public.%I TO authenticated', t);
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING (true)',
      t || '_read', t
    );
  END LOOP;
END $$;

-- app_settings: administrative only (RLS on, no policies, no grants).
ALTER TABLE public.app_settings ENABLE ROW LEVEL SECURITY;

-- ============ QUESTION BANK (server-only) ============
CREATE TABLE IF NOT EXISTS public.question_bank (
  id text PRIMARY KEY,
  subject text NOT NULL,
  topic text NOT NULL,
  difficulty int NOT NULL CHECK (difficulty BETWEEN 1 AND 4),
  question text NOT NULL,
  options text[] NOT NULL CHECK (cardinality(options) BETWEEN 2 AND 6),
  correct_index int NOT NULL,
  explanation text NOT NULL,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (correct_index >= 0 AND correct_index < cardinality(options))
);
ALTER TABLE public.question_bank ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.question_bank FROM anon, authenticated;
CREATE INDEX IF NOT EXISTS idx_question_bank_subject_topic
  ON public.question_bank (lower(subject), topic) WHERE active;

-- ============ STUDY RUNS (server-side session start) ============
CREATE TABLE IF NOT EXISTS public.study_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  subject_id uuid NOT NULL REFERENCES public.subjects(id) ON DELETE CASCADE,
  topic_id uuid REFERENCES public.topics(id) ON DELETE SET NULL,
  study_mode text NOT NULL CHECK (study_mode IN ('pomodoro', 'deep_focus', 'exam_sprint', 'custom')),
  planned_duration_min int NOT NULL CHECK (planned_duration_min BETWEEN 1 AND 180),
  break_min int NOT NULL CHECK (break_min BETWEEN 0 AND 30),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'recorded', 'abandoned')),
  session_id uuid REFERENCES public.study_sessions(id) ON DELETE SET NULL,
  started_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.study_runs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.study_runs FROM anon, authenticated;
GRANT SELECT ON public.study_runs TO authenticated;
DROP POLICY IF EXISTS study_runs_select_own ON public.study_runs;
CREATE POLICY study_runs_select_own ON public.study_runs
  FOR SELECT TO authenticated USING (user_id = (SELECT auth.uid()));
CREATE INDEX IF NOT EXISTS idx_study_runs_user_status ON public.study_runs (user_id, status);

-- ============ ASSESSMENT ATTEMPTS (server-only) ============
CREATE TABLE IF NOT EXISTS public.assessment_attempts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  run_id uuid NOT NULL REFERENCES public.study_runs(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('completion', 'prove_it')),
  topic text,
  question_ids text[] NOT NULL,
  -- option_orders[i] = canonical option indexes in display order for question i
  option_orders jsonb NOT NULL,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'graded', 'void', 'recorded')),
  responses jsonb,
  correct int,
  total int,
  accuracy_pct numeric,
  mastery_pct numeric,
  passed boolean,
  created_at timestamptz NOT NULL DEFAULT now(),
  graded_at timestamptz
);
ALTER TABLE public.assessment_attempts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.assessment_attempts FROM anon, authenticated;
CREATE INDEX IF NOT EXISTS idx_attempts_run ON public.assessment_attempts (run_id, created_at DESC);

-- ============ SCORING FORMULAS (mirror lib/scoring.ts) ============

-- Focus (0–30). See lib/scoring.ts calculateFocusScore.
CREATE OR REPLACE FUNCTION public.scholar_focus_score(
  p_planned_sec numeric,
  p_actual_sec numeric,
  p_paused_sec numeric,
  p_exit_attempts int,
  p_check_ins int
)
RETURNS numeric
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT round(
    LEAST(30, GREATEST(0,
      25 * c
      + 5 * LEAST(GREATEST(p_check_ins::numeric / GREATEST(1, floor(pl / 300)), 0), 1) * c
      - LEAST(2 * GREATEST(p_exit_attempts, 0), 8)
      - LEAST(GREATEST(p_paused_sec / pl - 0.25, 0) * 10, 5)
    )),
    1
  )
  FROM (SELECT GREATEST(1, p_planned_sec) AS pl) AS p,
       LATERAL (SELECT LEAST(GREATEST(p_actual_sec / GREATEST(1, p_planned_sec), 0), 1) AS c) AS x;
$$;

-- Recomputes a student's summary (Scholar/Focus/Mastery scores, totals) from
-- their valid sessions. Internal: callable only from other server functions.
CREATE OR REPLACE FUNCTION public.scholar_refresh_stats(p_user_id uuid)
RETURNS void
LANGUAGE sql
SET search_path = ''
AS $$
  WITH recent AS (
    SELECT s.session_score, s.focus_component, s.mastery_component, s.mastery_pct,
           power(0.85::numeric, (row_number() OVER (ORDER BY s.ended_at DESC, s.id) - 1)::int) AS w
    FROM public.study_sessions s
    WHERE s.user_id = p_user_id AND s.engine_version >= 2 AND s.completed
    ORDER BY s.ended_at DESC, s.id
    LIMIT 20
  ),
  weighted AS (
    SELECT
      COALESCE(round(sum(session_score * w) / NULLIF(sum(w), 0), 1), 0) AS scholar_score,
      COALESCE(round(sum(focus_component * w) / NULLIF(sum(w), 0), 1), 0) AS focus_score,
      COALESCE(round(sum(mastery_component * w) / NULLIF(sum(w), 0), 1), 0) AS mastery_score,
      COALESCE(round(sum(mastery_pct * w) / NULLIF(sum(w), 0), 1), 0) AS avg_mastery
    FROM recent
  ),
  totals AS (
    SELECT count(*)::int AS total_sessions, COALESCE(sum(actual_duration_sec), 0)::bigint AS total_study_seconds
    FROM public.study_sessions
    WHERE user_id = p_user_id AND engine_version >= 2 AND completed
  )
  UPDATE public.student_stats st
  SET scholar_score = w.scholar_score,
      focus_score = w.focus_score,
      mastery_score = w.mastery_score,
      avg_mastery = w.avg_mastery,
      total_sessions = t.total_sessions,
      total_study_seconds = t.total_study_seconds,
      updated_at = now()
  FROM weighted w, totals t
  WHERE st.user_id = p_user_id;
$$;
REVOKE ALL ON FUNCTION public.scholar_refresh_stats(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.scholar_focus_score(numeric, numeric, numeric, int, int) FROM PUBLIC, anon, authenticated;

-- ============ RPC: start_study_session ============
CREATE OR REPLACE FUNCTION public.start_study_session(
  p_subject_id uuid,
  p_topic_id uuid,
  p_mode text,
  p_planned_min int
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_subject text;
  v_planned int;
  v_break int;
  v_run public.study_runs;
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'Not authenticated' USING ERRCODE = '42501';
  END IF;

  SELECT s.name INTO v_subject FROM public.subjects s WHERE s.id = p_subject_id;
  IF v_subject IS NULL THEN
    RAISE EXCEPTION 'Unknown subject' USING ERRCODE = '22023';
  END IF;
  IF p_topic_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.topics t WHERE t.id = p_topic_id AND t.subject_id = p_subject_id
  ) THEN
    RAISE EXCEPTION 'Topic does not belong to this subject' USING ERRCODE = '22023';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.question_bank q WHERE lower(q.subject) = lower(v_subject) AND q.active
  ) THEN
    RAISE EXCEPTION 'No assessment is available for % yet', v_subject USING ERRCODE = '22023';
  END IF;

  -- Planned duration and break are fixed by the mode; only Custom chooses a duration.
  CASE p_mode
    WHEN 'pomodoro' THEN v_planned := 25; v_break := 5;
    WHEN 'deep_focus' THEN v_planned := 50; v_break := 10;
    WHEN 'exam_sprint' THEN v_planned := 90; v_break := 0;
    WHEN 'custom' THEN
      IF p_planned_min IS NULL OR p_planned_min < 1 OR p_planned_min > 180 THEN
        RAISE EXCEPTION 'Custom duration must be between 1 and 180 minutes' USING ERRCODE = '22023';
      END IF;
      v_planned := p_planned_min; v_break := 0;
    ELSE
      RAISE EXCEPTION 'Unknown study mode' USING ERRCODE = '22023';
  END CASE;

  UPDATE public.study_runs SET status = 'abandoned'
  WHERE user_id = v_user AND status = 'active';

  INSERT INTO public.study_runs (user_id, subject_id, topic_id, study_mode, planned_duration_min, break_min)
  VALUES (v_user, p_subject_id, p_topic_id, p_mode, v_planned, v_break)
  RETURNING * INTO v_run;

  RETURN jsonb_build_object(
    'run_id', v_run.id,
    'started_at', v_run.started_at,
    'planned_duration_min', v_run.planned_duration_min,
    'break_min', v_run.break_min
  );
END;
$$;

-- ============ RPC: start_assessment ============
CREATE OR REPLACE FUNCTION public.start_assessment(
  p_run_id uuid,
  p_kind text,
  p_topic text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_run public.study_runs;
  v_subject text;
  v_topic text;
  v_last public.assessment_attempts;
  v_topic_ids text[];
  v_other_ids text[];
  v_ids text[];
  v_orders jsonb := '[]'::jsonb;
  v_questions jsonb := '[]'::jsonb;
  v_order int[];
  v_q public.question_bank;
  v_attempt_id uuid;
  i int;
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'Not authenticated' USING ERRCODE = '42501';
  END IF;
  IF p_kind NOT IN ('completion', 'prove_it') THEN
    RAISE EXCEPTION 'Unknown assessment kind' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_run FROM public.study_runs
  WHERE id = p_run_id AND user_id = v_user
  FOR UPDATE;
  IF NOT FOUND OR v_run.status <> 'active' THEN
    RAISE EXCEPTION 'This study session is not active' USING ERRCODE = '22023';
  END IF;

  -- A completion assessment is only possible once the planned time has passed.
  IF p_kind = 'completion'
     AND now() < v_run.started_at + make_interval(secs => v_run.planned_duration_min * 60 - 10) THEN
    RAISE EXCEPTION 'The planned study time has not been completed yet' USING ERRCODE = '22023';
  END IF;

  -- After a graded attempt, a new one is only allowed after a failed PROVE IT.
  SELECT * INTO v_last FROM public.assessment_attempts
  WHERE run_id = v_run.id AND status = 'graded'
  ORDER BY graded_at DESC
  LIMIT 1;
  IF FOUND AND NOT (v_last.kind = 'prove_it' AND v_last.passed = false) THEN
    RAISE EXCEPTION 'This session has already been assessed' USING ERRCODE = '22023';
  END IF;

  UPDATE public.assessment_attempts SET status = 'void'
  WHERE run_id = v_run.id AND status = 'open';

  SELECT s.name INTO v_subject FROM public.subjects s WHERE s.id = v_run.subject_id;
  SELECT q.topic INTO v_topic FROM public.question_bank q
  WHERE lower(q.subject) = lower(v_subject) AND q.active AND q.topic = p_topic
  LIMIT 1;

  v_topic_ids := ARRAY(
    SELECT q.id FROM public.question_bank q
    WHERE lower(q.subject) = lower(v_subject) AND q.active AND v_topic IS NOT NULL AND q.topic = v_topic
    ORDER BY random() LIMIT 5
  );
  v_other_ids := ARRAY(
    SELECT q.id FROM public.question_bank q
    WHERE lower(q.subject) = lower(v_subject) AND q.active AND (v_topic IS NULL OR q.topic <> v_topic)
    ORDER BY random() LIMIT GREATEST(0, 5 - cardinality(v_topic_ids))
  );
  v_ids := v_topic_ids || v_other_ids;
  IF cardinality(v_ids) = 0 THEN
    RAISE EXCEPTION 'No assessment is available for % yet', v_subject USING ERRCODE = '22023';
  END IF;

  FOR i IN 1 .. cardinality(v_ids) LOOP
    SELECT * INTO v_q FROM public.question_bank WHERE id = v_ids[i];
    v_order := ARRAY(
      SELECT g FROM generate_series(0, cardinality(v_q.options) - 1) AS g ORDER BY random()
    );
    v_orders := v_orders || jsonb_build_array(to_jsonb(v_order));
    v_questions := v_questions || jsonb_build_array(jsonb_build_object(
      'id', v_q.id,
      'topic', v_q.topic,
      'question', v_q.question,
      'difficulty', v_q.difficulty,
      'options', (SELECT jsonb_agg(v_q.options[o + 1] ORDER BY ord)
                  FROM unnest(v_order) WITH ORDINALITY AS u(o, ord))
    ));
  END LOOP;

  INSERT INTO public.assessment_attempts (user_id, run_id, kind, topic, question_ids, option_orders)
  VALUES (v_user, v_run.id, p_kind, v_topic, v_ids, v_orders)
  RETURNING id INTO v_attempt_id;

  RETURN jsonb_build_object(
    'attempt_id', v_attempt_id,
    'kind', p_kind,
    'subject', v_subject,
    'topic', v_topic,
    'topic_question_count', cardinality(v_topic_ids),
    'questions', v_questions
  );
END;
$$;

-- ============ RPC: grade_assessment ============
-- p_responses: [{ "question_id": text, "chosen_display_index": int, "time_spent_sec": number }]
CREATE OR REPLACE FUNCTION public.grade_assessment(
  p_attempt_id uuid,
  p_responses jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_attempt public.assessment_attempts;
  v_run_status text;
  v_graded jsonb := '[]'::jsonb;
  v_q public.question_bank;
  v_resp jsonb;
  v_display int;
  v_canonical int;
  v_order jsonb;
  v_correct int := 0;
  v_weight int := 0;
  v_earned int := 0;
  v_total int;
  v_accuracy numeric;
  v_mastery numeric;
  v_passed boolean;
  i int;
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'Not authenticated' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_attempt FROM public.assessment_attempts
  WHERE id = p_attempt_id AND user_id = v_user
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Assessment not found' USING ERRCODE = '22023';
  END IF;
  IF v_attempt.status <> 'open' THEN
    RAISE EXCEPTION 'This assessment has already been submitted or has expired' USING ERRCODE = '22023';
  END IF;
  SELECT status INTO v_run_status FROM public.study_runs WHERE id = v_attempt.run_id;
  IF v_run_status <> 'active' THEN
    RAISE EXCEPTION 'This study session is not active' USING ERRCODE = '22023';
  END IF;

  IF p_responses IS NULL OR jsonb_typeof(p_responses) <> 'array' THEN
    RAISE EXCEPTION 'Responses must be a list' USING ERRCODE = '22023';
  END IF;
  v_total := cardinality(v_attempt.question_ids);
  IF jsonb_array_length(p_responses) <> v_total
     OR (SELECT count(DISTINCT r ->> 'question_id') FROM jsonb_array_elements(p_responses) r) <> v_total THEN
    RAISE EXCEPTION 'Answer every question exactly once before submitting' USING ERRCODE = '22023';
  END IF;

  FOR i IN 1 .. v_total LOOP
    v_resp := NULL;
    SELECT r INTO v_resp FROM jsonb_array_elements(p_responses) r
    WHERE r ->> 'question_id' = v_attempt.question_ids[i];
    IF v_resp IS NULL THEN
      RAISE EXCEPTION 'Answer every question exactly once before submitting' USING ERRCODE = '22023';
    END IF;
    SELECT * INTO v_q FROM public.question_bank WHERE id = v_attempt.question_ids[i];
    v_order := v_attempt.option_orders -> (i - 1);
    BEGIN
      v_display := (v_resp ->> 'chosen_display_index')::int;
    EXCEPTION WHEN others THEN
      RAISE EXCEPTION 'Invalid answer' USING ERRCODE = '22023';
    END;
    IF v_display IS NULL OR v_display < 0 OR v_display >= jsonb_array_length(v_order) THEN
      RAISE EXCEPTION 'Invalid answer' USING ERRCODE = '22023';
    END IF;
    v_canonical := (v_order ->> v_display)::int;

    v_weight := v_weight + GREATEST(1, v_q.difficulty);
    IF v_canonical = v_q.correct_index THEN
      v_correct := v_correct + 1;
      v_earned := v_earned + GREATEST(1, v_q.difficulty);
    END IF;
    v_graded := v_graded || jsonb_build_array(jsonb_build_object(
      'question_id', v_q.id,
      'chosen_index', v_canonical,
      'time_spent_sec', LEAST(GREATEST(COALESCE(round((v_resp ->> 'time_spent_sec')::numeric), 0), 0), 86400)
    ));
  END LOOP;

  v_accuracy := round(v_correct::numeric / v_total * 100, 1);
  v_mastery := round(v_earned::numeric / GREATEST(v_weight, 1) * 100, 1);
  v_passed := v_accuracy >= 60;

  UPDATE public.assessment_attempts
  SET status = 'graded', responses = v_graded, correct = v_correct, total = v_total,
      accuracy_pct = v_accuracy, mastery_pct = v_mastery, passed = v_passed, graded_at = clock_timestamp()
  WHERE id = v_attempt.id;

  RETURN jsonb_build_object(
    'attempt_id', v_attempt.id,
    'kind', v_attempt.kind,
    'correct', v_correct,
    'total', v_total,
    'accuracy_pct', v_accuracy,
    'mastery_pct', v_mastery,
    'passed', v_passed
  );
END;
$$;

-- ============ RPC: record_study_session ============
-- p_timing: { actual_study_sec, paused_sec, break_sec, check_ins, exit_attempts }
-- These are client observations and are validated against the server clock;
-- every score is computed here.
CREATE OR REPLACE FUNCTION public.record_study_session(
  p_run_id uuid,
  p_timing jsonb,
  p_timezone text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_run public.study_runs;
  v_attempt public.assessment_attempts;
  v_subject text;
  v_topic_name text;
  v_tz text;
  v_now timestamptz := clock_timestamp();
  v_elapsed numeric;
  v_planned_sec int;
  v_actual int;
  v_paused int;
  v_break int;
  v_check_ins int;
  v_exits int;
  v_prove_attempts int;
  v_completed boolean;
  v_end_reason text;
  v_focus numeric;
  v_mastery numeric;
  v_score numeric;
  v_local_date date;
  v_stats public.student_stats;
  v_prev_streak int;
  v_streak int;
  v_gap int;
  v_before numeric;
  v_after numeric;
  v_session_id uuid;
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'Not authenticated' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_run FROM public.study_runs
  WHERE id = p_run_id AND user_id = v_user
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Study session not found' USING ERRCODE = '22023';
  END IF;
  -- Idempotent: recording the same run twice returns the existing session.
  IF v_run.status = 'recorded' THEN
    RETURN jsonb_build_object('session_id', v_run.session_id, 'already_recorded', true);
  END IF;
  IF v_run.status <> 'active' THEN
    RAISE EXCEPTION 'This study session is no longer active' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_attempt FROM public.assessment_attempts
  WHERE run_id = v_run.id AND status IN ('open', 'graded')
  ORDER BY created_at DESC
  LIMIT 1;
  IF NOT FOUND OR v_attempt.status <> 'graded' THEN
    RAISE EXCEPTION 'Submit the assessment before recording the session' USING ERRCODE = '22023';
  END IF;

  -- ---- Validate client timing against the server clock ----
  BEGIN
    v_actual := round((p_timing ->> 'actual_study_sec')::numeric);
    v_paused := round(COALESCE((p_timing ->> 'paused_sec')::numeric, 0));
    v_break := round(COALESCE((p_timing ->> 'break_sec')::numeric, 0));
    v_check_ins := round(COALESCE((p_timing ->> 'check_ins')::numeric, 0));
    v_exits := round(COALESCE((p_timing ->> 'exit_attempts')::numeric, 0));
  EXCEPTION WHEN others THEN
    RAISE EXCEPTION 'Invalid session timing' USING ERRCODE = '22023';
  END;
  v_planned_sec := v_run.planned_duration_min * 60;
  v_elapsed := extract(epoch FROM v_now - v_run.started_at);

  IF v_actual IS NULL OR v_actual < 0 OR v_actual > v_planned_sec
     OR v_paused < 0 OR v_break < 0 OR v_break > v_run.break_min * 60
     OR v_check_ins < 0 OR v_exits < 0 THEN
    RAISE EXCEPTION 'Invalid session timing' USING ERRCODE = '22023';
  END IF;
  IF v_actual + v_paused + v_break > v_elapsed + 15 THEN
    RAISE EXCEPTION 'Session timing exceeds the time since the session started' USING ERRCODE = '22023';
  END IF;
  -- At most one check-in per 5 minutes of study (plus the first).
  v_check_ins := LEAST(v_check_ins, floor(v_actual / 300.0)::int + 1);
  -- Every PROVE IT attempt is an exit attempt, whatever the client reports.
  SELECT count(*) INTO v_prove_attempts FROM public.assessment_attempts
  WHERE run_id = v_run.id AND kind = 'prove_it' AND status IN ('graded', 'recorded');
  v_exits := GREATEST(v_exits, v_prove_attempts);

  -- ---- Completion status is derived, not supplied ----
  IF v_attempt.kind = 'completion' THEN
    IF v_actual < v_planned_sec - 2 THEN
      RAISE EXCEPTION 'The planned study time was not completed' USING ERRCODE = '22023';
    END IF;
    v_completed := true;
    v_end_reason := 'completed';
  ELSIF v_attempt.passed THEN
    v_completed := true;
    v_end_reason := 'prove_it_passed';
  ELSE
    v_completed := false;
    v_end_reason := 'prove_it_failed';
  END IF;

  -- ---- Scores (see lib/scoring.ts) ----
  v_focus := public.scholar_focus_score(v_planned_sec, v_actual, v_paused, v_exits, v_check_ins);
  v_mastery := round(LEAST(GREATEST(v_attempt.mastery_pct, 0), 100) / 100 * 70, 1);
  v_score := round(v_focus + v_mastery, 1);

  -- ---- Local calendar date for the streak ----
  SELECT timezone INTO v_tz FROM public.student_profiles WHERE user_id = v_user;
  IF p_timezone IS NOT NULL
     AND EXISTS (SELECT 1 FROM pg_catalog.pg_timezone_names WHERE name = p_timezone) THEN
    v_tz := p_timezone;
    UPDATE public.student_profiles SET timezone = p_timezone
    WHERE user_id = v_user AND timezone IS DISTINCT FROM p_timezone;
  END IF;
  v_local_date := (v_now AT TIME ZONE COALESCE(v_tz, 'UTC'))::date;

  SELECT * INTO v_stats FROM public.student_stats WHERE user_id = v_user FOR UPDATE;
  IF NOT FOUND THEN
    INSERT INTO public.student_stats (user_id) VALUES (v_user) RETURNING * INTO v_stats;
  END IF;
  v_before := v_stats.scholar_score;

  -- currentStreak / nextStreak (lib/scoring.ts)
  IF v_stats.last_study_date IS NULL THEN
    v_prev_streak := 0;
  ELSE
    v_gap := v_local_date - v_stats.last_study_date;
    v_prev_streak := CASE WHEN v_gap <= 1 THEN v_stats.streak ELSE 0 END;
  END IF;
  IF NOT v_completed THEN
    v_streak := v_prev_streak;
  ELSIF v_stats.last_study_date IS NULL THEN
    v_streak := 1;
  ELSIF v_gap <= 0 THEN
    v_streak := GREATEST(1, v_prev_streak);
  ELSIF v_gap = 1 THEN
    v_streak := v_prev_streak + 1;
  ELSE
    v_streak := 1;
  END IF;

  SELECT s.name INTO v_subject FROM public.subjects s WHERE s.id = v_run.subject_id;
  SELECT t.name INTO v_topic_name FROM public.topics t WHERE t.id = v_run.topic_id;

  INSERT INTO public.study_sessions (
    user_id, subject_id, topic_id, subject_name, topic_name, study_mode,
    planned_duration_min, actual_duration_sec, paused_duration_sec, break_duration_sec,
    focus_score, mastery_score, session_score, mastery_pct,
    assessment_accuracy, assessment_total, assessment_correct,
    focus_component, mastery_component, retention_label,
    completed, end_reason, exit_attempts, interaction_count, local_date,
    scholar_score_before, streak_after, engine_version,
    started_at, ended_at, completed_at
  ) VALUES (
    v_user, v_run.subject_id, v_run.topic_id, v_subject, v_topic_name, v_run.study_mode,
    v_run.planned_duration_min, v_actual, v_paused, v_break,
    v_focus, v_mastery, v_score, v_attempt.mastery_pct,
    v_attempt.accuracy_pct, v_attempt.total, v_attempt.correct,
    v_focus, v_mastery,
    CASE
      WHEN v_attempt.accuracy_pct >= 90 THEN 'Strong'
      WHEN v_attempt.accuracy_pct >= 75 THEN 'Moderate'
      WHEN v_attempt.accuracy_pct >= 60 THEN 'Developing'
      ELSE 'Needs Review'
    END,
    v_completed, v_end_reason, v_exits, v_check_ins, v_local_date,
    v_before, v_streak, 2,
    v_run.started_at, v_now, CASE WHEN v_completed THEN v_now END
  )
  RETURNING id INTO v_session_id;

  -- Answers: text, options, key and correctness come from question_bank.
  INSERT INTO public.assessment_answers (
    session_id, user_id, position, question_id, question_text, options,
    correct_index, chosen_index, difficulty, is_correct, time_spent_sec, explanation
  )
  SELECT v_session_id, v_user, r.ord::int, q.id, q.question, q.options,
         q.correct_index, (r.item ->> 'chosen_index')::int, q.difficulty,
         (r.item ->> 'chosen_index')::int = q.correct_index,
         (r.item ->> 'time_spent_sec')::int, q.explanation
  FROM jsonb_array_elements(v_attempt.responses) WITH ORDINALITY AS r(item, ord)
  JOIN public.question_bank q ON q.id = r.item ->> 'question_id';

  INSERT INTO public.mastery_records (
    user_id, subject_id, subject_name, topic_id, topic_name, session_id,
    mastery_pct, total_sessions, total_study_time_sec, avg_accuracy, recorded_at, updated_at
  ) VALUES (
    v_user, v_run.subject_id, v_subject, v_run.topic_id, v_topic_name, v_session_id,
    v_attempt.mastery_pct, 1, v_actual, v_attempt.accuracy_pct, v_now, v_now
  );

  IF v_completed THEN
    UPDATE public.student_stats
    SET streak = v_streak,
        last_study_date = GREATEST(COALESCE(last_study_date, v_local_date), v_local_date)
    WHERE user_id = v_user;
  END IF;
  PERFORM public.scholar_refresh_stats(v_user);
  SELECT scholar_score INTO v_after FROM public.student_stats WHERE user_id = v_user;

  UPDATE public.study_sessions SET scholar_score_after = v_after WHERE id = v_session_id;
  UPDATE public.study_runs SET status = 'recorded', session_id = v_session_id WHERE id = v_run.id;
  UPDATE public.assessment_attempts SET status = 'recorded' WHERE id = v_attempt.id;

  RETURN jsonb_build_object(
    'session_id', v_session_id,
    'already_recorded', false,
    'completed', v_completed,
    'end_reason', v_end_reason,
    'focus', v_focus,
    'mastery', v_mastery,
    'session_score', v_score,
    'scholar_score_before', v_before,
    'scholar_score_after', v_after,
    'streak', v_streak
  );
END;
$$;

-- ============ FUNCTION PRIVILEGES ============
-- Supabase grants EXECUTE on new functions to anon/authenticated by default;
-- revoke explicitly and allow only authenticated students on the RPCs.
REVOKE ALL ON FUNCTION public.start_study_session(uuid, uuid, text, int) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.start_assessment(uuid, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.grade_assessment(uuid, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.record_study_session(uuid, jsonb, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.set_updated_at() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.start_study_session(uuid, uuid, text, int) TO authenticated;
GRANT EXECUTE ON FUNCTION public.start_assessment(uuid, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.grade_assessment(uuid, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.record_study_session(uuid, jsonb, text) TO authenticated;

NOTIFY pgrst, 'reload schema';

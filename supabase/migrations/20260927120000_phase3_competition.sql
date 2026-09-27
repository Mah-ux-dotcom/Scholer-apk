/*
# SCHOLAR Phase 3 — Competition engine, real leaderboards & academic progression

STUDY → PROVE → RECORD → COMPETE → QUALIFY → OPPORTUNITY

Builds on Phase 2 (authenticated students, RLS, server-authoritative scoring).
Every new table is either server-only or read-own; every write goes through
SECURITY DEFINER functions (search_path = '', owner derived from auth.uid(),
EXECUTE revoked from PUBLIC/anon). Administrative functions are executable
by service_role only.

## Scholar Score (changed)
Scholar = Performance × Evidence, Evidence = min(1, n/5) where n = valid
sessions in the 20-session window (see lib/scoring.ts). Performance is the
Phase 1/2 recency-weighted Session Score. student_stats gains
performance_score, evidence_sessions and scholar_score_changed_at.

## Tables
| Table                         | Class              | Client access                   |
|-------------------------------|--------------------|---------------------------------|
| competition_seasons           | competition/shared | SELECT non-draft                |
| competition_rounds            | competition/shared | SELECT non-draft                |
| season_participants           | system             | none (via RPC)                  |
| season_qualifications         | student-owned      | SELECT own                      |
| competition_entries           | system             | none (holds option→key mapping) |
| opportunity_selections        | student-owned      | SELECT own                      |
| friendships                   | system             | none (via RPC)                  |
| study_challenges              | system             | none (via RPC)                  |
| study_challenge_participants  | system             | none (via RPC)                  |
Changed: student_profiles (+friend_code, show_on_leaderboards [client
editable], account_status [not editable]); student_stats (+performance
columns); achievements (+code, active, sort_order); opportunities (+status,
funding_type, required_season_id).
Legacy demo tables (leaderboard_entries, competitions, competition_results,
friends, challenges) are no longer used by the app and stay read-only.

## Ranking policy (deterministic)
Eligible: account_status = 'active', show_on_leaderboards, ≥ 1 completed
session and Scholar Score > 0. Order: Scholar Score DESC, completed sessions
DESC, time the current Scholar Score was reached ASC, then an internal id
(never exposed). Ranks are unique row numbers; national ranks partition by
country code. Ranks change only when underlying data changes.

## Seasons & qualification
A season is eligible for a student once they are leaderboard-eligible, meet
the season's stage/country rules and completed min_season_sessions valid
sessions during the season. Season rank = order of eligible students in the
global ranking. While active the status is live (forming / qualifying /
outside_cutoff / …); "forming" means fewer eligible students than the cutoff
(no meaningful Top-N yet). finalize_competition_season() (service_role)
snapshots qualifications: rank ≤ cutoff AND score ≥ min_qualifying_score.
QUALIFIED ≠ SELECTED ≠ AWARDED: opportunity outcomes are recorded separately
in opportunity_selections by an administrator.

## Rounds
Rounds belong to a season (stage_order) with an entry rule
(season_eligible | season_qualified | advanced_from_previous), a time window,
question configuration and optional advance_top_n. One entry per student per
round; questions are served without answer keys and graded server-side;
duplicate submissions return the stored result. finalize_competition_round()
(service_role) fixes final ranks and who advances.
*/

-- ============ STUDENT PROFILE ADDITIONS ============
ALTER TABLE public.student_profiles
  ADD COLUMN IF NOT EXISTS friend_code text,
  ADD COLUMN IF NOT EXISTS show_on_leaderboards boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS account_status text NOT NULL DEFAULT 'active';

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'student_profiles_account_status_check') THEN
    ALTER TABLE public.student_profiles ADD CONSTRAINT student_profiles_account_status_check
      CHECK (account_status IN ('active', 'suspended', 'disqualified'));
  END IF;
END $$;

UPDATE public.student_profiles
SET friend_code = upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10))
WHERE friend_code IS NULL;
ALTER TABLE public.student_profiles
  ALTER COLUMN friend_code SET DEFAULT upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10)),
  ALTER COLUMN friend_code SET NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS student_profiles_friend_code_key ON public.student_profiles (friend_code);
CREATE INDEX IF NOT EXISTS idx_profiles_country_code ON public.student_profiles (country_code);

-- Leaderboard visibility is the student's choice; account_status is not.
GRANT UPDATE (show_on_leaderboards) ON public.student_profiles TO authenticated;

-- ============ STUDENT STATS ADDITIONS ============
ALTER TABLE public.student_stats
  ADD COLUMN IF NOT EXISTS performance_score numeric NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS evidence_sessions int NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS scholar_score_changed_at timestamptz;
CREATE INDEX IF NOT EXISTS idx_stats_ranking ON public.student_stats
  (scholar_score DESC, total_sessions DESC, scholar_score_changed_at ASC, user_id);

-- Scholar Score = Performance × min(1, n / 5)  (mirror of lib/scoring.ts)
CREATE OR REPLACE FUNCTION public.scholar_refresh_stats(p_user_id uuid)
RETURNS void
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_perf numeric;
  v_focus numeric;
  v_mastery numeric;
  v_avg numeric;
  v_n int;
  v_scholar numeric;
  v_total int;
  v_seconds bigint;
BEGIN
  WITH recent AS (
    SELECT s.session_score, s.focus_component, s.mastery_component, s.mastery_pct,
           power(0.85::numeric, (row_number() OVER (ORDER BY s.ended_at DESC, s.id) - 1)::int) AS w
    FROM public.study_sessions s
    WHERE s.user_id = p_user_id AND s.engine_version >= 2 AND s.completed
    ORDER BY s.ended_at DESC, s.id
    LIMIT 20
  )
  SELECT sum(session_score * w) / NULLIF(sum(w), 0),
         sum(focus_component * w) / NULLIF(sum(w), 0),
         sum(mastery_component * w) / NULLIF(sum(w), 0),
         sum(mastery_pct * w) / NULLIF(sum(w), 0),
         count(*)
  INTO v_perf, v_focus, v_mastery, v_avg, v_n
  FROM recent;

  v_scholar := COALESCE(round(v_perf * LEAST(1, v_n / 5.0), 1), 0);

  SELECT count(*)::int, COALESCE(sum(actual_duration_sec), 0)::bigint
  INTO v_total, v_seconds
  FROM public.study_sessions
  WHERE user_id = p_user_id AND engine_version >= 2 AND completed;

  UPDATE public.student_stats st
  SET scholar_score_changed_at = CASE
        WHEN st.scholar_score IS DISTINCT FROM v_scholar THEN now()
        ELSE st.scholar_score_changed_at
      END,
      scholar_score = v_scholar,
      performance_score = COALESCE(round(v_perf, 1), 0),
      evidence_sessions = LEAST(v_n, 5),
      focus_score = COALESCE(round(v_focus, 1), 0),
      mastery_score = COALESCE(round(v_mastery, 1), 0),
      avg_mastery = COALESCE(round(v_avg, 1), 0),
      total_sessions = v_total,
      total_study_seconds = v_seconds,
      updated_at = now()
  WHERE st.user_id = p_user_id;
END;
$$;
REVOKE ALL ON FUNCTION public.scholar_refresh_stats(uuid) FROM PUBLIC, anon, authenticated;

-- Recompute every student with the new formula.
DO $$
DECLARE
  r record;
BEGIN
  FOR r IN SELECT user_id FROM public.student_stats LOOP
    PERFORM public.scholar_refresh_stats(r.user_id);
  END LOOP;
END $$;

-- ============ RANKING (internal) ============
CREATE OR REPLACE FUNCTION public.scholar_ranked_students()
RETURNS TABLE (
  user_id uuid,
  display_name text,
  country text,
  country_code text,
  educational_stage text,
  show_on_leaderboards boolean,
  scholar_score numeric,
  total_sessions int,
  global_rank bigint,
  national_rank bigint
)
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT p.user_id, p.display_name, p.country, p.country_code, p.educational_stage, p.show_on_leaderboards,
         s.scholar_score, s.total_sessions,
         row_number() OVER (
           ORDER BY s.scholar_score DESC, s.total_sessions DESC, s.scholar_score_changed_at ASC NULLS LAST, p.user_id
         ),
         CASE WHEN p.country_code <> '' THEN row_number() OVER (
           PARTITION BY p.country_code
           ORDER BY s.scholar_score DESC, s.total_sessions DESC, s.scholar_score_changed_at ASC NULLS LAST, p.user_id
         ) END
  FROM public.student_profiles p
  JOIN public.student_stats s ON s.user_id = p.user_id
  WHERE p.account_status = 'active'
    AND p.show_on_leaderboards
    AND s.total_sessions >= 1
    AND s.scholar_score > 0;
$$;
REVOKE ALL ON FUNCTION public.scholar_ranked_students() FROM PUBLIC, anon, authenticated;

-- ============ SEASONS ============
CREATE TABLE IF NOT EXISTS public.competition_seasons (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 120),
  description text NOT NULL DEFAULT '',
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'finalized', 'cancelled')),
  qualification_cutoff_rank int NOT NULL DEFAULT 5000 CHECK (qualification_cutoff_rank > 0),
  min_qualifying_score numeric NOT NULL DEFAULT 0 CHECK (min_qualifying_score BETWEEN 0 AND 100),
  min_season_sessions int NOT NULL DEFAULT 3 CHECK (min_season_sessions >= 1),
  eligible_stages text[],
  eligible_countries text[],
  is_demo boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  finalized_at timestamptz,
  CHECK (ends_at > starts_at)
);
ALTER TABLE public.competition_seasons ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.competition_seasons FROM anon, authenticated;
GRANT SELECT ON public.competition_seasons TO authenticated;
DROP POLICY IF EXISTS competition_seasons_read ON public.competition_seasons;
CREATE POLICY competition_seasons_read ON public.competition_seasons
  FOR SELECT TO authenticated USING (status <> 'draft');
CREATE INDEX IF NOT EXISTS idx_seasons_window ON public.competition_seasons (starts_at, ends_at);

CREATE TABLE IF NOT EXISTS public.season_participants (
  season_id uuid NOT NULL REFERENCES public.competition_seasons(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  sessions_count int NOT NULL DEFAULT 0,
  first_session_at timestamptz NOT NULL DEFAULT now(),
  last_session_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (season_id, user_id)
);
ALTER TABLE public.season_participants ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.season_participants FROM anon, authenticated;

CREATE TABLE IF NOT EXISTS public.season_qualifications (
  season_id uuid NOT NULL REFERENCES public.competition_seasons(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  final_rank int NOT NULL,
  field_size int NOT NULL,
  final_scholar_score numeric NOT NULL,
  status text NOT NULL CHECK (status IN ('qualified', 'not_qualified')),
  decided_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (season_id, user_id)
);
ALTER TABLE public.season_qualifications ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.season_qualifications FROM anon, authenticated;
GRANT SELECT ON public.season_qualifications TO authenticated;
DROP POLICY IF EXISTS season_qualifications_select_own ON public.season_qualifications;
CREATE POLICY season_qualifications_select_own ON public.season_qualifications
  FOR SELECT TO authenticated USING (user_id = (SELECT auth.uid()));

-- ============ ROUNDS ============
CREATE TABLE IF NOT EXISTS public.competition_rounds (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  season_id uuid NOT NULL REFERENCES public.competition_seasons(id) ON DELETE CASCADE,
  stage_order int NOT NULL CHECK (stage_order >= 1),
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 120),
  description text NOT NULL DEFAULT '',
  entry_rule text NOT NULL CHECK (entry_rule IN ('season_eligible', 'season_qualified', 'advanced_from_previous')),
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'finalized', 'cancelled')),
  subject text,
  question_count int NOT NULL DEFAULT 10 CHECK (question_count BETWEEN 1 AND 30),
  time_limit_sec int NOT NULL DEFAULT 900 CHECK (time_limit_sec BETWEEN 60 AND 7200),
  advance_top_n int CHECK (advance_top_n IS NULL OR advance_top_n > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  finalized_at timestamptz,
  UNIQUE (season_id, stage_order),
  CHECK (ends_at > starts_at)
);
ALTER TABLE public.competition_rounds ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.competition_rounds FROM anon, authenticated;
GRANT SELECT ON public.competition_rounds TO authenticated;
DROP POLICY IF EXISTS competition_rounds_read ON public.competition_rounds;
CREATE POLICY competition_rounds_read ON public.competition_rounds
  FOR SELECT TO authenticated USING (status <> 'draft');

CREATE TABLE IF NOT EXISTS public.competition_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  round_id uuid NOT NULL REFERENCES public.competition_rounds(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  question_ids text[] NOT NULL,
  option_orders jsonb NOT NULL,
  status text NOT NULL DEFAULT 'in_progress' CHECK (status IN ('in_progress', 'submitted', 'expired')),
  started_at timestamptz NOT NULL DEFAULT now(),
  deadline_at timestamptz NOT NULL,
  submitted_at timestamptz,
  responses jsonb,
  correct int,
  total int,
  score numeric,
  time_taken_sec int,
  final_rank int,
  advanced boolean,
  UNIQUE (round_id, user_id)
);
ALTER TABLE public.competition_entries ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.competition_entries FROM anon, authenticated;
CREATE INDEX IF NOT EXISTS idx_entries_round_score ON public.competition_entries
  (round_id, status, score DESC, time_taken_sec ASC, submitted_at ASC);
CREATE INDEX IF NOT EXISTS idx_entries_user ON public.competition_entries (user_id);

-- ============ OPPORTUNITIES ============
ALTER TABLE public.opportunities
  ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'open',
  ADD COLUMN IF NOT EXISTS funding_type text,
  ADD COLUMN IF NOT EXISTS required_season_id uuid REFERENCES public.competition_seasons(id) ON DELETE SET NULL;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'opportunities_status_check') THEN
    ALTER TABLE public.opportunities ADD CONSTRAINT opportunities_status_check
      CHECK (status IN ('draft', 'open', 'closed'));
  END IF;
END $$;
CREATE INDEX IF NOT EXISTS idx_opportunities_open ON public.opportunities (status, deadline);

CREATE TABLE IF NOT EXISTS public.opportunity_selections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  opportunity_id uuid NOT NULL REFERENCES public.opportunities(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  status text NOT NULL CHECK (status IN ('selected', 'awarded', 'not_selected')),
  note text,
  decided_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (opportunity_id, user_id)
);
ALTER TABLE public.opportunity_selections ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.opportunity_selections FROM anon, authenticated;
GRANT SELECT ON public.opportunity_selections TO authenticated;
DROP POLICY IF EXISTS opportunity_selections_select_own ON public.opportunity_selections;
CREATE POLICY opportunity_selections_select_own ON public.opportunity_selections
  FOR SELECT TO authenticated USING (user_id = (SELECT auth.uid()));

-- ============ ACHIEVEMENTS ============
ALTER TABLE public.achievements
  ADD COLUMN IF NOT EXISTS code text,
  ADD COLUMN IF NOT EXISTS active boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS sort_order int NOT NULL DEFAULT 0;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'achievements_code_key') THEN
    ALTER TABLE public.achievements ADD CONSTRAINT achievements_code_key UNIQUE (code);
  END IF;
END $$;
-- Legacy demo achievements have no award rule: hide them.
UPDATE public.achievements SET active = false WHERE code IS NULL;

INSERT INTO public.achievements (code, name, description, icon, tier, threshold, metric, active, sort_order) VALUES
  ('first_session', 'First Session', 'Complete your first assessed study session.', 'footprints', 'bronze', 1, 'sessions', true, 1),
  ('first_perfect', 'Perfect Assessment', 'Answer every question in a session assessment correctly.', 'star', 'silver', 1, 'perfect_assessments', true, 2),
  ('streak_7', '7-Day Streak', 'Complete a session on seven consecutive days.', 'flame', 'silver', 7, 'streak', true, 3),
  ('questions_100', '100 Questions', 'Answer 100 assessment questions.', 'book-marked', 'silver', 100, 'questions', true, 4),
  ('first_competition', 'First Competition', 'Complete your first competition round.', 'trophy', 'bronze', 1, 'competition_rounds', true, 5),
  ('top10_national', 'Top 10 National', 'Reach the national top 10 (with more than 10 ranked students).', 'medal', 'gold', 10, 'national_rank', true, 6),
  ('top1000_global', 'Top 1,000 Global', 'Reach the global top 1,000 (with more than 1,000 ranked students).', 'crown', 'gold', 1000, 'global_rank', true, 7),
  ('season_qualifier', 'Season Qualifier', 'Qualify in a competition season.', 'award', 'platinum', 1, 'qualification', true, 8)
ON CONFLICT (code) DO UPDATE SET
  name = EXCLUDED.name, description = EXCLUDED.description, icon = EXCLUDED.icon, tier = EXCLUDED.tier,
  threshold = EXCLUDED.threshold, metric = EXCLUDED.metric, active = true, sort_order = EXCLUDED.sort_order;

CREATE UNIQUE INDEX IF NOT EXISTS student_achievements_user_achievement_key
  ON public.student_achievements (user_id, achievement_id) WHERE user_id IS NOT NULL;

-- ============ FRIENDS & CHALLENGES ============
CREATE TABLE IF NOT EXISTS public.friendships (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  requester_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  addressee_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'declined')),
  created_at timestamptz NOT NULL DEFAULT now(),
  responded_at timestamptz,
  CHECK (requester_id <> addressee_id)
);
CREATE UNIQUE INDEX IF NOT EXISTS friendships_pair_key
  ON public.friendships (LEAST(requester_id, addressee_id), GREATEST(requester_id, addressee_id));
CREATE INDEX IF NOT EXISTS idx_friendships_addressee ON public.friendships (addressee_id, status);
CREATE INDEX IF NOT EXISTS idx_friendships_requester ON public.friendships (requester_id, status);
ALTER TABLE public.friendships ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.friendships FROM anon, authenticated;

CREATE TABLE IF NOT EXISTS public.study_challenges (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  creator_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title text NOT NULL CHECK (char_length(btrim(title)) BETWEEN 1 AND 80),
  metric text NOT NULL CHECK (metric IN ('sessions', 'study_minutes', 'correct_answers')),
  target int NOT NULL CHECK (target BETWEEN 1 AND 10000),
  subject_id uuid REFERENCES public.subjects(id) ON DELETE SET NULL,
  starts_at timestamptz NOT NULL DEFAULT now(),
  ends_at timestamptz NOT NULL,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'finished', 'cancelled')),
  finished_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (ends_at > starts_at)
);
ALTER TABLE public.study_challenges ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.study_challenges FROM anon, authenticated;

CREATE TABLE IF NOT EXISTS public.study_challenge_participants (
  challenge_id uuid NOT NULL REFERENCES public.study_challenges(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'invited' CHECK (status IN ('invited', 'joined', 'declined')),
  joined_at timestamptz,
  PRIMARY KEY (challenge_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_challenge_participants_user ON public.study_challenge_participants (user_id);
ALTER TABLE public.study_challenge_participants ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.study_challenge_participants FROM anon, authenticated;

-- ============ INTERNAL HELPERS ============

CREATE OR REPLACE FUNCTION public.scholar_phase(p_status text, p_starts timestamptz, p_ends timestamptz)
RETURNS text
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT CASE
    WHEN p_status = 'draft' THEN 'draft'
    WHEN p_status = 'cancelled' THEN 'cancelled'
    WHEN p_status = 'finalized' THEN 'finalized'
    WHEN now() < p_starts THEN 'upcoming'
    WHEN now() >= p_ends THEN 'ended'
    ELSE 'active'
  END;
$$;

-- Season-eligible students ranked by the global ranking order.
CREATE OR REPLACE FUNCTION public.scholar_season_standing(p_season_id uuid)
RETURNS TABLE (user_id uuid, display_name text, country_code text, scholar_score numeric, season_rank bigint)
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT r.user_id, r.display_name, r.country_code, r.scholar_score,
         row_number() OVER (ORDER BY r.global_rank)
  FROM public.scholar_ranked_students() r
  JOIN public.season_participants sp ON sp.user_id = r.user_id AND sp.season_id = p_season_id
  JOIN public.competition_seasons cs ON cs.id = p_season_id
  WHERE sp.sessions_count >= cs.min_season_sessions
    AND (cs.eligible_stages IS NULL OR r.educational_stage = ANY (cs.eligible_stages))
    AND (cs.eligible_countries IS NULL OR r.country_code = ANY (cs.eligible_countries));
$$;

-- A student's live (or final) status in a season.
CREATE OR REPLACE FUNCTION public.scholar_season_status(p_season_id uuid, p_user uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SET search_path = ''
AS $$
DECLARE
  v_season public.competition_seasons;
  v_phase text;
  v_sessions int;
  v_profile public.student_profiles;
  v_stats public.student_stats;
  v_ranked boolean;
  v_rank bigint;
  v_field bigint;
  v_cutoff_score numeric;
  v_qual public.season_qualifications;
  v_status text;
  v_reason text;
BEGIN
  SELECT * INTO v_season FROM public.competition_seasons WHERE id = p_season_id;
  v_phase := public.scholar_phase(v_season.status, v_season.starts_at, v_season.ends_at);
  SELECT COALESCE(sessions_count, 0) INTO v_sessions
  FROM public.season_participants WHERE season_id = p_season_id AND user_id = p_user;
  v_sessions := COALESCE(v_sessions, 0);
  SELECT * INTO v_profile FROM public.student_profiles WHERE user_id = p_user;
  SELECT * INTO v_stats FROM public.student_stats WHERE user_id = p_user;
  SELECT count(*) INTO v_field FROM public.scholar_season_standing(p_season_id);
  SELECT season_rank INTO v_rank FROM public.scholar_season_standing(p_season_id) WHERE user_id = p_user;
  SELECT scholar_score INTO v_cutoff_score FROM public.scholar_season_standing(p_season_id)
  WHERE season_rank = v_season.qualification_cutoff_rank;
  v_ranked := EXISTS (SELECT 1 FROM public.scholar_ranked_students() r WHERE r.user_id = p_user);

  IF v_phase = 'finalized' THEN
    SELECT * INTO v_qual FROM public.season_qualifications WHERE season_id = p_season_id AND user_id = p_user;
    v_status := COALESCE(v_qual.status, 'did_not_participate');
    v_rank := v_qual.final_rank;
    v_field := COALESCE(v_qual.field_size, v_field);
  ELSIF v_phase IN ('upcoming', 'cancelled') THEN
    v_status := v_phase;
  ELSIF v_phase = 'ended' THEN
    v_status := 'awaiting_results';
  ELSIF v_profile.account_status <> 'active' THEN
    v_status := 'not_eligible'; v_reason := 'Your account is not eligible to compete.';
  ELSIF NOT v_profile.show_on_leaderboards THEN
    v_status := 'not_eligible'; v_reason := 'Turn on leaderboard visibility to compete.';
  ELSIF v_season.eligible_stages IS NOT NULL AND NOT (v_profile.educational_stage = ANY (v_season.eligible_stages)) THEN
    v_status := 'not_eligible'; v_reason := 'This season is not open to your education stage.';
  ELSIF v_season.eligible_countries IS NOT NULL AND NOT (v_profile.country_code = ANY (v_season.eligible_countries)) THEN
    v_status := 'not_eligible'; v_reason := 'This season is not open to your country.';
  ELSIF v_sessions < v_season.min_season_sessions OR NOT v_ranked THEN
    v_status := 'building_eligibility';
    v_reason := format('Complete %s more session(s) this season to enter the rankings.',
                       GREATEST(v_season.min_season_sessions - v_sessions, 1));
  ELSIF COALESCE(v_stats.scholar_score, 0) < v_season.min_qualifying_score THEN
    v_status := 'below_minimum';
    v_reason := format('Qualifying requires a Scholar Score of at least %s.', v_season.min_qualifying_score);
  ELSIF v_field < v_season.qualification_cutoff_rank THEN
    v_status := 'forming';
  ELSIF v_rank <= v_season.qualification_cutoff_rank THEN
    v_status := 'qualifying';
  ELSE
    v_status := 'outside_cutoff';
  END IF;

  RETURN jsonb_build_object(
    'status', v_status,
    'reason', v_reason,
    'season_sessions', v_sessions,
    'season_rank', v_rank,
    'field_size', v_field,
    'cutoff_score', v_cutoff_score,
    'points_to_cutoff', CASE
      WHEN v_status = 'outside_cutoff' AND v_cutoff_score IS NOT NULL
        THEN GREATEST(round(v_cutoff_score - COALESCE(v_stats.scholar_score, 0) + 0.1, 1), 0.1)
    END
  );
END;
$$;

-- Returns NULL when the student may enter the round, otherwise the reason.
CREATE OR REPLACE FUNCTION public.scholar_round_block_reason(p_round_id uuid, p_user uuid)
RETURNS text
LANGUAGE plpgsql
STABLE
SET search_path = ''
AS $$
DECLARE
  v_round public.competition_rounds;
  v_season public.competition_seasons;
  v_phase text;
BEGIN
  SELECT * INTO v_round FROM public.competition_rounds WHERE id = p_round_id;
  IF NOT FOUND OR v_round.status = 'draft' THEN
    RETURN 'This round does not exist.';
  END IF;
  SELECT * INTO v_season FROM public.competition_seasons WHERE id = v_round.season_id;
  IF v_season.status IN ('cancelled', 'draft') THEN
    RETURN 'This season is not running.';
  END IF;
  v_phase := public.scholar_phase(v_round.status, v_round.starts_at, v_round.ends_at);
  IF v_phase = 'upcoming' THEN RETURN 'This round has not opened yet.'; END IF;
  IF v_phase <> 'active' THEN RETURN 'This round is closed.'; END IF;
  IF (SELECT account_status FROM public.student_profiles WHERE user_id = p_user) <> 'active' THEN
    RETURN 'Your account is not eligible to compete.';
  END IF;

  IF v_round.entry_rule = 'season_eligible' THEN
    IF NOT EXISTS (SELECT 1 FROM public.scholar_season_standing(v_season.id) WHERE user_id = p_user) THEN
      RETURN 'Only students ranked in this season can enter. Complete the required study sessions first.';
    END IF;
  ELSIF v_round.entry_rule = 'season_qualified' THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.season_qualifications
      WHERE season_id = v_season.id AND user_id = p_user AND status = 'qualified'
    ) THEN
      RETURN 'Only season qualifiers can enter this round.';
    END IF;
  ELSE
    IF NOT EXISTS (
      SELECT 1 FROM public.competition_entries e
      JOIN public.competition_rounds r ON r.id = e.round_id
      WHERE r.season_id = v_round.season_id AND r.stage_order = v_round.stage_order - 1
        AND e.user_id = p_user AND e.advanced
    ) THEN
      RETURN 'Only students who advanced from the previous round can enter.';
    END IF;
  END IF;
  RETURN NULL;
END;
$$;

-- Random option order (display → canonical) for each question.
CREATE OR REPLACE FUNCTION public.scholar_random_option_orders(p_ids text[])
RETURNS jsonb
LANGUAGE sql
VOLATILE
SET search_path = ''
AS $$
  SELECT COALESCE(jsonb_agg(
           (SELECT jsonb_agg(g ORDER BY random()) FROM generate_series(0, cardinality(q.options) - 1) AS g)
           ORDER BY ids.ord), '[]'::jsonb)
  FROM unnest(p_ids) WITH ORDINALITY AS ids(id, ord)
  JOIN public.question_bank q ON q.id = ids.id;
$$;

-- Questions as shown to the student (no answer key).
CREATE OR REPLACE FUNCTION public.scholar_present_questions(p_ids text[], p_orders jsonb)
RETURNS jsonb
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
           'id', q.id,
           'topic', q.topic,
           'question', q.question,
           'difficulty', q.difficulty,
           'options', (SELECT jsonb_agg(q.options[(o.value)::int + 1] ORDER BY o.ordinality)
                       FROM jsonb_array_elements_text(p_orders -> (ids.ord::int - 1)) WITH ORDINALITY AS o(value, ordinality))
         ) ORDER BY ids.ord), '[]'::jsonb)
  FROM unnest(p_ids) WITH ORDINALITY AS ids(id, ord)
  JOIN public.question_bank q ON q.id = ids.id;
$$;

-- Grades chosen display options against question_bank (same rules as grade_assessment).
CREATE OR REPLACE FUNCTION public.scholar_grade_responses(p_ids text[], p_orders jsonb, p_responses jsonb)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SET search_path = ''
AS $$
DECLARE
  v_total int := cardinality(p_ids);
  v_resp jsonb;
  v_q public.question_bank;
  v_order jsonb;
  v_display int;
  v_canonical int;
  v_correct int := 0;
  v_weight int := 0;
  v_earned int := 0;
  v_graded jsonb := '[]'::jsonb;
  i int;
BEGIN
  IF p_responses IS NULL OR jsonb_typeof(p_responses) <> 'array'
     OR jsonb_array_length(p_responses) <> v_total
     OR (SELECT count(DISTINCT r ->> 'question_id') FROM jsonb_array_elements(p_responses) r) <> v_total THEN
    RAISE EXCEPTION 'Answer every question exactly once before submitting' USING ERRCODE = '22023';
  END IF;
  FOR i IN 1 .. v_total LOOP
    v_resp := NULL;
    SELECT r INTO v_resp FROM jsonb_array_elements(p_responses) r WHERE r ->> 'question_id' = p_ids[i];
    IF v_resp IS NULL THEN
      RAISE EXCEPTION 'Answer every question exactly once before submitting' USING ERRCODE = '22023';
    END IF;
    SELECT * INTO v_q FROM public.question_bank WHERE id = p_ids[i];
    v_order := p_orders -> (i - 1);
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
    v_graded := v_graded || jsonb_build_array(jsonb_build_object('question_id', v_q.id, 'chosen_index', v_canonical));
  END LOOP;
  RETURN jsonb_build_object(
    'graded', v_graded,
    'correct', v_correct,
    'total', v_total,
    'accuracy_pct', round(v_correct::numeric / GREATEST(v_total, 1) * 100, 1),
    'mastery_pct', round(v_earned::numeric / GREATEST(v_weight, 1) * 100, 1)
  );
END;
$$;

-- Awards achievements whose server-side conditions hold. Idempotent.
CREATE OR REPLACE FUNCTION public.scholar_award_achievements(p_user uuid)
RETURNS void
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_codes text[] := ARRAY[]::text[];
  v_stats public.student_stats;
  v_global_rank bigint;
  v_national_rank bigint;
  v_country text;
  v_global_field bigint;
  v_national_field bigint;
BEGIN
  SELECT * INTO v_stats FROM public.student_stats WHERE user_id = p_user;
  IF COALESCE(v_stats.total_sessions, 0) >= 1 THEN v_codes := array_append(v_codes, 'first_session'); END IF;
  IF EXISTS (
    SELECT 1 FROM public.study_sessions
    WHERE user_id = p_user AND engine_version >= 2 AND completed
      AND assessment_total > 0 AND assessment_correct = assessment_total
  ) THEN v_codes := array_append(v_codes, 'first_perfect'); END IF;
  IF COALESCE(v_stats.streak, 0) >= 7 THEN v_codes := array_append(v_codes, 'streak_7'); END IF;
  IF (SELECT count(*) FROM public.assessment_answers WHERE user_id = p_user) >= 100 THEN
    v_codes := array_append(v_codes, 'questions_100');
  END IF;
  IF EXISTS (SELECT 1 FROM public.competition_entries WHERE user_id = p_user AND status = 'submitted') THEN
    v_codes := array_append(v_codes, 'first_competition');
  END IF;
  IF EXISTS (SELECT 1 FROM public.season_qualifications WHERE user_id = p_user AND status = 'qualified') THEN
    v_codes := array_append(v_codes, 'season_qualifier');
  END IF;

  SELECT r.global_rank, r.national_rank, r.country_code INTO v_global_rank, v_national_rank, v_country
  FROM public.scholar_ranked_students() r WHERE r.user_id = p_user;
  IF v_global_rank IS NOT NULL THEN
    SELECT count(*) INTO v_global_field FROM public.scholar_ranked_students();
    IF v_global_rank <= 1000 AND v_global_field > 1000 THEN v_codes := array_append(v_codes, 'top1000_global'); END IF;
    IF v_national_rank IS NOT NULL THEN
      SELECT count(*) INTO v_national_field FROM public.scholar_ranked_students() r WHERE r.country_code = v_country;
      IF v_national_rank <= 10 AND v_national_field > 10 THEN v_codes := array_append(v_codes, 'top10_national'); END IF;
    END IF;
  END IF;

  INSERT INTO public.student_achievements (achievement_id, user_id, earned_at)
  SELECT a.id, p_user, now()
  FROM public.achievements a
  WHERE a.code = ANY (v_codes) AND a.active
  ON CONFLICT (user_id, achievement_id) WHERE user_id IS NOT NULL DO NOTHING;
END;
$$;

-- Called by record_study_session after the stats refresh.
CREATE OR REPLACE FUNCTION public.scholar_after_session(p_user uuid, p_completed boolean, p_at timestamptz)
RETURNS void
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF p_completed THEN
    INSERT INTO public.season_participants (season_id, user_id, sessions_count, first_session_at, last_session_at)
    SELECT s.id, p_user, 1, p_at, p_at
    FROM public.competition_seasons s
    WHERE s.status = 'published' AND p_at >= s.starts_at AND p_at < s.ends_at
    ON CONFLICT (season_id, user_id) DO UPDATE
      SET sessions_count = public.season_participants.sessions_count + 1,
          last_session_at = EXCLUDED.last_session_at;
  END IF;
  PERFORM public.scholar_award_achievements(p_user);
END;
$$;

-- Progress of one participant in a study challenge.
CREATE OR REPLACE FUNCTION public.scholar_challenge_progress(p_challenge_id uuid, p_user uuid)
RETURNS int
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT COALESCE(CASE c.metric
      WHEN 'sessions' THEN count(s.id)::int
      WHEN 'study_minutes' THEN floor(COALESCE(sum(s.actual_duration_sec), 0) / 60.0)::int
      WHEN 'correct_answers' THEN COALESCE(sum(s.assessment_correct), 0)::int
    END, 0)
  FROM public.study_challenges c
  LEFT JOIN public.study_sessions s
    ON s.user_id = p_user
   AND s.engine_version >= 2
   AND s.completed
   AND s.ended_at >= c.starts_at
   AND s.ended_at < LEAST(c.ends_at, COALESCE(c.finished_at, 'infinity'::timestamptz))
   AND (c.subject_id IS NULL OR s.subject_id = c.subject_id)
  WHERE c.id = p_challenge_id
  GROUP BY c.metric;
$$;

DO $$
DECLARE
  f text;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'public.scholar_phase(text, timestamptz, timestamptz)',
    'public.scholar_season_standing(uuid)',
    'public.scholar_season_status(uuid, uuid)',
    'public.scholar_round_block_reason(uuid, uuid)',
    'public.scholar_random_option_orders(text[])',
    'public.scholar_present_questions(text[], jsonb)',
    'public.scholar_grade_responses(text[], jsonb, jsonb)',
    'public.scholar_award_achievements(uuid)',
    'public.scholar_after_session(uuid, boolean, timestamptz)',
    'public.scholar_challenge_progress(uuid, uuid)'
  ]
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f);
  END LOOP;
END $$;

-- ============ record_study_session (Phase 2 + seasons/achievements hook) ============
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
  -- Phase 3: season participation and achievements (server-side conditions only).
  PERFORM public.scholar_after_session(v_user, v_completed, v_now);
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

-- ============ RPC: leaderboards ============
-- p_scope: 'global' | 'national' | 'friends'. Returns public fields only.
CREATE OR REPLACE FUNCTION public.get_leaderboard(p_scope text, p_limit int DEFAULT 50)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_limit int := LEAST(GREATEST(COALESCE(p_limit, 50), 1), 100);
  v_country text;
  v_rows jsonb;
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'Not authenticated' USING ERRCODE = '42501';
  END IF;

  IF p_scope = 'global' THEN
    SELECT COALESCE(jsonb_agg(row ORDER BY (row ->> 'rank')::int), '[]'::jsonb) INTO v_rows
    FROM (
      SELECT jsonb_build_object(
        'rank', r.global_rank, 'display_name', r.display_name, 'country', r.country,
        'country_code', r.country_code, 'scholar_score', r.scholar_score,
        'sessions', r.total_sessions, 'is_me', r.user_id = v_user) AS row
      FROM public.scholar_ranked_students() r
      WHERE r.global_rank <= v_limit OR r.user_id = v_user
    ) t;
  ELSIF p_scope = 'national' THEN
    SELECT country_code INTO v_country FROM public.student_profiles WHERE user_id = v_user;
    IF COALESCE(v_country, '') = '' THEN
      RAISE EXCEPTION 'Set your country in your profile to see the national leaderboard' USING ERRCODE = '22023';
    END IF;
    SELECT COALESCE(jsonb_agg(row ORDER BY (row ->> 'rank')::int), '[]'::jsonb) INTO v_rows
    FROM (
      SELECT jsonb_build_object(
        'rank', r.national_rank, 'display_name', r.display_name, 'country', r.country,
        'country_code', r.country_code, 'scholar_score', r.scholar_score,
        'sessions', r.total_sessions, 'is_me', r.user_id = v_user) AS row
      FROM public.scholar_ranked_students() r
      WHERE r.country_code = v_country AND (r.national_rank <= v_limit OR r.user_id = v_user)
    ) t;
  ELSIF p_scope = 'friends' THEN
    -- Accepted friends and the student, ranked among themselves.
    SELECT COALESCE(jsonb_agg(row ORDER BY (row ->> 'rank')::int), '[]'::jsonb) INTO v_rows
    FROM (
      SELECT jsonb_build_object(
        'rank', row_number() OVER (
          ORDER BY s.scholar_score DESC, s.total_sessions DESC, s.scholar_score_changed_at ASC NULLS LAST, p.user_id),
        'display_name', p.display_name, 'country', p.country, 'country_code', p.country_code,
        'scholar_score', s.scholar_score, 'sessions', s.total_sessions, 'is_me', p.user_id = v_user) AS row
      FROM public.student_profiles p
      JOIN public.student_stats s ON s.user_id = p.user_id
      WHERE p.user_id = v_user
         OR p.user_id IN (
           SELECT CASE WHEN f.requester_id = v_user THEN f.addressee_id ELSE f.requester_id END
           FROM public.friendships f
           WHERE f.status = 'accepted' AND (f.requester_id = v_user OR f.addressee_id = v_user)
         )
      LIMIT 101
    ) t;
  ELSE
    RAISE EXCEPTION 'Unknown leaderboard scope' USING ERRCODE = '22023';
  END IF;

  RETURN v_rows;
END;
$$;

-- ============ RPC: competition overview (standing, season, rounds) ============
CREATE OR REPLACE FUNCTION public.get_competition_overview()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_profile public.student_profiles;
  v_stats public.student_stats;
  v_rank record;
  v_global_field bigint;
  v_national_field bigint;
  v_reason text;
  v_season public.competition_seasons;
  v_season_json jsonb;
  v_rounds jsonb := '[]'::jsonb;
  r public.competition_rounds;
  v_entry public.competition_entries;
  v_entry_json jsonb;
  v_block text;
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'Not authenticated' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_profile FROM public.student_profiles WHERE user_id = v_user;
  SELECT * INTO v_stats FROM public.student_stats WHERE user_id = v_user;
  SELECT rs.global_rank, rs.national_rank INTO v_rank
  FROM public.scholar_ranked_students() rs WHERE rs.user_id = v_user;
  SELECT count(*) INTO v_global_field FROM public.scholar_ranked_students();
  SELECT count(*) INTO v_national_field FROM public.scholar_ranked_students() rs
  WHERE rs.country_code <> '' AND rs.country_code = v_profile.country_code;

  v_reason := CASE
    WHEN v_profile.account_status <> 'active' THEN 'Your account is not eligible for leaderboards.'
    WHEN NOT v_profile.show_on_leaderboards THEN 'You have chosen not to appear on leaderboards.'
    WHEN COALESCE(v_stats.total_sessions, 0) = 0 THEN 'Complete an assessed study session to be ranked.'
  END;

  -- Current season: active (latest start), else next upcoming, else most recent.
  SELECT * INTO v_season FROM public.competition_seasons s
  WHERE s.status NOT IN ('draft', 'cancelled')
  ORDER BY
    CASE public.scholar_phase(s.status, s.starts_at, s.ends_at)
      WHEN 'active' THEN 0 WHEN 'upcoming' THEN 1 ELSE 2 END,
    CASE WHEN public.scholar_phase(s.status, s.starts_at, s.ends_at) = 'upcoming' THEN s.starts_at END ASC,
    s.starts_at DESC
  LIMIT 1;

  IF FOUND THEN
    FOR r IN
      SELECT * FROM public.competition_rounds
      WHERE season_id = v_season.id AND status <> 'draft'
      ORDER BY stage_order
    LOOP
      SELECT * INTO v_entry FROM public.competition_entries WHERE round_id = r.id AND user_id = v_user;
      IF FOUND THEN
        v_entry_json := jsonb_build_object(
          'status', v_entry.status,
          'score', v_entry.score,
          'correct', v_entry.correct,
          'total', v_entry.total,
          'time_taken_sec', v_entry.time_taken_sec,
          'final_rank', v_entry.final_rank,
          'advanced', v_entry.advanced,
          'deadline_at', v_entry.deadline_at,
          'provisional_rank', CASE WHEN v_entry.status = 'submitted' THEN (
            SELECT count(*) + 1 FROM public.competition_entries o
            WHERE o.round_id = r.id AND o.status = 'submitted' AND o.user_id <> v_user
              AND (o.score > v_entry.score
                   OR (o.score = v_entry.score AND o.time_taken_sec < v_entry.time_taken_sec)
                   OR (o.score = v_entry.score AND o.time_taken_sec = v_entry.time_taken_sec AND o.submitted_at < v_entry.submitted_at))
          ) END
        );
      ELSE
        v_entry_json := NULL;
      END IF;
      v_block := CASE WHEN v_entry_json IS NULL THEN public.scholar_round_block_reason(r.id, v_user) END;
      v_rounds := v_rounds || jsonb_build_array(jsonb_build_object(
        'id', r.id,
        'name', r.name,
        'description', r.description,
        'stage_order', r.stage_order,
        'entry_rule', r.entry_rule,
        'starts_at', r.starts_at,
        'ends_at', r.ends_at,
        'phase', public.scholar_phase(r.status, r.starts_at, r.ends_at),
        'subject', r.subject,
        'question_count', r.question_count,
        'time_limit_sec', r.time_limit_sec,
        'advance_top_n', r.advance_top_n,
        'participants', (SELECT count(*) FROM public.competition_entries e WHERE e.round_id = r.id AND e.status = 'submitted'),
        'my_entry', v_entry_json,
        'can_enter', COALESCE(
          (v_entry_json IS NULL AND v_block IS NULL)
          OR (v_entry.status = 'in_progress' AND v_entry.deadline_at > now()), false),
        'block_reason', v_block
      ));
    END LOOP;

    v_season_json := jsonb_build_object(
      'id', v_season.id,
      'name', v_season.name,
      'description', v_season.description,
      'starts_at', v_season.starts_at,
      'ends_at', v_season.ends_at,
      'phase', public.scholar_phase(v_season.status, v_season.starts_at, v_season.ends_at),
      'qualification_cutoff_rank', v_season.qualification_cutoff_rank,
      'min_qualifying_score', v_season.min_qualifying_score,
      'min_season_sessions', v_season.min_season_sessions,
      'is_demo', v_season.is_demo,
      'my', public.scholar_season_status(v_season.id, v_user)
    );
  END IF;

  RETURN jsonb_build_object(
    'standing', jsonb_build_object(
      'ranked', v_rank.global_rank IS NOT NULL,
      'not_ranked_reason', CASE WHEN v_rank.global_rank IS NULL THEN v_reason END,
      'scholar_score', COALESCE(v_stats.scholar_score, 0),
      'performance_score', COALESCE(v_stats.performance_score, 0),
      'evidence_sessions', COALESCE(v_stats.evidence_sessions, 0),
      'evidence_required', 5,
      'global_rank', v_rank.global_rank,
      'global_field', v_global_field,
      'national_rank', v_rank.national_rank,
      'national_field', CASE WHEN v_profile.country_code <> '' THEN v_national_field END,
      'country_code', v_profile.country_code
    ),
    'season', v_season_json,
    'rounds', v_rounds
  );
END;
$$;

-- ============ RPC: competition rounds ============
CREATE OR REPLACE FUNCTION public.start_competition_round(p_round_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_round public.competition_rounds;
  v_entry public.competition_entries;
  v_block text;
  v_ids text[];
  v_orders jsonb;
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'Not authenticated' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_round FROM public.competition_rounds WHERE id = p_round_id AND status <> 'draft';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'This round does not exist' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_entry FROM public.competition_entries
  WHERE round_id = p_round_id AND user_id = v_user FOR UPDATE;
  IF FOUND THEN
    IF v_entry.status = 'in_progress' AND v_entry.deadline_at > now() THEN
      -- Resume the same attempt (same questions, same order).
      RETURN jsonb_build_object(
        'entry_id', v_entry.id, 'round_id', v_round.id, 'round_name', v_round.name,
        'deadline_at', v_entry.deadline_at, 'resumed', true,
        'questions', public.scholar_present_questions(v_entry.question_ids, v_entry.option_orders));
    END IF;
    RAISE EXCEPTION 'You have already taken part in this round' USING ERRCODE = '22023';
  END IF;

  v_block := public.scholar_round_block_reason(p_round_id, v_user);
  IF v_block IS NOT NULL THEN
    RAISE EXCEPTION '%', v_block USING ERRCODE = '22023';
  END IF;

  v_ids := ARRAY(
    SELECT q.id FROM public.question_bank q
    WHERE q.active AND (v_round.subject IS NULL OR lower(q.subject) = lower(v_round.subject))
    ORDER BY random()
    LIMIT v_round.question_count
  );
  IF cardinality(v_ids) = 0 THEN
    RAISE EXCEPTION 'No questions are available for this round' USING ERRCODE = '22023';
  END IF;
  v_orders := public.scholar_random_option_orders(v_ids);

  INSERT INTO public.competition_entries (round_id, user_id, question_ids, option_orders, deadline_at)
  VALUES (v_round.id, v_user, v_ids, v_orders,
          LEAST(now() + make_interval(secs => v_round.time_limit_sec), v_round.ends_at))
  RETURNING * INTO v_entry;

  RETURN jsonb_build_object(
    'entry_id', v_entry.id, 'round_id', v_round.id, 'round_name', v_round.name,
    'deadline_at', v_entry.deadline_at, 'resumed', false,
    'questions', public.scholar_present_questions(v_ids, v_orders));
END;
$$;

-- p_responses: [{ "question_id": text, "chosen_display_index": int }]
CREATE OR REPLACE FUNCTION public.submit_competition_round(p_round_id uuid, p_responses jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_entry public.competition_entries;
  v_graded jsonb;
  v_now timestamptz := clock_timestamp();
  v_rank bigint;
  v_participants bigint;
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'Not authenticated' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_entry FROM public.competition_entries
  WHERE round_id = p_round_id AND user_id = v_user FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Start the round before submitting' USING ERRCODE = '22023';
  END IF;

  IF v_entry.status = 'in_progress' THEN
    IF v_now > v_entry.deadline_at + interval '30 seconds' THEN
      UPDATE public.competition_entries SET status = 'expired' WHERE id = v_entry.id;
      RETURN jsonb_build_object('status', 'expired');
    END IF;
    v_graded := public.scholar_grade_responses(v_entry.question_ids, v_entry.option_orders, p_responses);
    UPDATE public.competition_entries
    SET status = 'submitted',
        submitted_at = v_now,
        responses = v_graded -> 'graded',
        correct = (v_graded ->> 'correct')::int,
        total = (v_graded ->> 'total')::int,
        score = (v_graded ->> 'mastery_pct')::numeric,
        time_taken_sec = GREATEST(0, round(extract(epoch FROM v_now - v_entry.started_at)))::int
    WHERE id = v_entry.id
    RETURNING * INTO v_entry;
    PERFORM public.scholar_award_achievements(v_user);
  ELSIF v_entry.status = 'expired' THEN
    RETURN jsonb_build_object('status', 'expired');
  END IF;

  -- Submitted (now or earlier): duplicate submissions return the stored result.
  SELECT count(*) + 1 INTO v_rank FROM public.competition_entries o
  WHERE o.round_id = p_round_id AND o.status = 'submitted' AND o.user_id <> v_user
    AND (o.score > v_entry.score
         OR (o.score = v_entry.score AND o.time_taken_sec < v_entry.time_taken_sec)
         OR (o.score = v_entry.score AND o.time_taken_sec = v_entry.time_taken_sec AND o.submitted_at < v_entry.submitted_at));
  SELECT count(*) INTO v_participants FROM public.competition_entries
  WHERE round_id = p_round_id AND status = 'submitted';

  RETURN jsonb_build_object(
    'status', 'submitted',
    'score', v_entry.score,
    'correct', v_entry.correct,
    'total', v_entry.total,
    'time_taken_sec', v_entry.time_taken_sec,
    'provisional_rank', v_rank,
    'participants', v_participants
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.get_round_leaderboard(p_round_id uuid, p_limit int DEFAULT 50)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_rows jsonb;
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'Not authenticated' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.competition_rounds WHERE id = p_round_id AND status <> 'draft') THEN
    RAISE EXCEPTION 'This round does not exist' USING ERRCODE = '22023';
  END IF;
  SELECT COALESCE(jsonb_agg(row ORDER BY (row ->> 'rank')::int), '[]'::jsonb) INTO v_rows
  FROM (
    SELECT jsonb_build_object(
      'rank', ranked.rnk, 'display_name', ranked.display_name, 'country_code', ranked.country_code,
      'score', ranked.score, 'time_taken_sec', ranked.time_taken_sec,
      'advanced', ranked.advanced, 'is_me', ranked.user_id = v_user) AS row
    FROM (
      SELECT e.user_id, e.score, e.time_taken_sec, e.advanced, p.display_name, p.country_code, p.show_on_leaderboards,
             COALESCE(e.final_rank, row_number() OVER (
               ORDER BY e.score DESC, e.time_taken_sec ASC, e.submitted_at ASC, e.user_id)) AS rnk
      FROM public.competition_entries e
      JOIN public.student_profiles p ON p.user_id = e.user_id
      WHERE e.round_id = p_round_id AND e.status = 'submitted'
    ) ranked
    WHERE (ranked.show_on_leaderboards AND ranked.rnk <= LEAST(GREATEST(COALESCE(p_limit, 50), 1), 100))
       OR ranked.user_id = v_user
  ) t;
  RETURN v_rows;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_my_competition_history()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT jsonb_build_object(
    'entries', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'season_name', s.name, 'round_name', r.name, 'stage_order', r.stage_order,
        'status', e.status, 'score', e.score, 'correct', e.correct, 'total', e.total,
        'final_rank', e.final_rank, 'advanced', e.advanced, 'submitted_at', e.submitted_at,
        'round_phase', public.scholar_phase(r.status, r.starts_at, r.ends_at)
      ) ORDER BY e.started_at DESC)
      FROM public.competition_entries e
      JOIN public.competition_rounds r ON r.id = e.round_id
      JOIN public.competition_seasons s ON s.id = r.season_id
      WHERE e.user_id = auth.uid()), '[]'::jsonb),
    'qualifications', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'season_name', s.name, 'status', q.status, 'final_rank', q.final_rank,
        'field_size', q.field_size, 'final_scholar_score', q.final_scholar_score, 'decided_at', q.decided_at
      ) ORDER BY q.decided_at DESC)
      FROM public.season_qualifications q
      JOIN public.competition_seasons s ON s.id = q.season_id
      WHERE q.user_id = auth.uid()), '[]'::jsonb),
    'selections', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'opportunity_title', o.title, 'provider', o.provider, 'status', os.status, 'decided_at', os.decided_at
      ) ORDER BY os.decided_at DESC)
      FROM public.opportunity_selections os
      JOIN public.opportunities o ON o.id = os.opportunity_id
      WHERE os.user_id = auth.uid()), '[]'::jsonb)
  )
  WHERE auth.uid() IS NOT NULL;
$$;

-- ============ RPC: opportunity eligibility ============
CREATE OR REPLACE FUNCTION public.get_my_opportunities()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_profile public.student_profiles;
  v_stats public.student_stats;
  o public.opportunities;
  v_checks jsonb;
  v_out jsonb := '[]'::jsonb;
  v_eligibility text;
  v_qual text;
  v_season_phase text;
  v_selection text;
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'Not authenticated' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_profile FROM public.student_profiles WHERE user_id = v_user;
  SELECT * INTO v_stats FROM public.student_stats WHERE user_id = v_user;

  FOR o IN
    SELECT * FROM public.opportunities
    WHERE status = 'open' AND (deadline IS NULL OR deadline >= current_date)
    ORDER BY deadline ASC NULLS LAST, title
  LOOP
    v_checks := '[]'::jsonb;

    IF COALESCE(o.educational_stage, '') <> '' THEN
      v_checks := v_checks || jsonb_build_array(jsonb_build_object(
        'criterion', 'stage',
        'status', CASE WHEN v_profile.educational_stage = o.educational_stage THEN 'met' ELSE 'not_met' END,
        'required', o.educational_stage));
    END IF;

    IF o.countries IS NOT NULL AND cardinality(o.countries) > 0 AND NOT ('Global' = ANY (o.countries)) THEN
      v_checks := v_checks || jsonb_build_array(jsonb_build_object(
        'criterion', 'country',
        'status', CASE
          WHEN v_profile.country = '' AND v_profile.country_code = '' THEN 'unknown'
          WHEN EXISTS (SELECT 1 FROM unnest(o.countries) c
                       WHERE lower(c) IN (lower(v_profile.country), lower(v_profile.country_code))) THEN 'met'
          ELSE 'not_met' END,
        'required', array_to_string(o.countries, ', ')));
    END IF;

    IF COALESCE(o.min_scholar_score, 0) > 0 THEN
      v_checks := v_checks || jsonb_build_array(jsonb_build_object(
        'criterion', 'scholar_score',
        'status', CASE WHEN COALESCE(v_stats.scholar_score, 0) >= o.min_scholar_score THEN 'met' ELSE 'not_met' END,
        'required', o.min_scholar_score, 'actual', COALESCE(v_stats.scholar_score, 0)));
    END IF;

    IF COALESCE(o.min_mastery, 0) > 0 THEN
      v_checks := v_checks || jsonb_build_array(jsonb_build_object(
        'criterion', 'mastery',
        'status', CASE WHEN COALESCE(v_stats.avg_mastery, 0) >= o.min_mastery THEN 'met' ELSE 'not_met' END,
        'required', o.min_mastery, 'actual', COALESCE(v_stats.avg_mastery, 0)));
    END IF;

    IF o.subjects IS NOT NULL AND cardinality(o.subjects) > 0 THEN
      v_checks := v_checks || jsonb_build_array(jsonb_build_object(
        'criterion', 'subjects',
        'status', CASE WHEN EXISTS (
            SELECT 1 FROM public.study_sessions s
            WHERE s.user_id = v_user AND s.engine_version >= 2 AND s.completed
              AND lower(s.subject_name) IN (SELECT lower(x) FROM unnest(o.subjects) x)
          ) THEN 'met' ELSE 'unknown' END,
        'required', array_to_string(o.subjects, ', ')));
    END IF;

    IF o.required_season_id IS NOT NULL THEN
      SELECT status INTO v_qual FROM public.season_qualifications
      WHERE season_id = o.required_season_id AND user_id = v_user;
      SELECT public.scholar_phase(status, starts_at, ends_at) INTO v_season_phase
      FROM public.competition_seasons WHERE id = o.required_season_id;
      v_checks := v_checks || jsonb_build_array(jsonb_build_object(
        'criterion', 'qualification',
        'status', CASE
          WHEN v_qual = 'qualified' THEN 'met'
          WHEN v_season_phase IN ('finalized', 'cancelled') THEN 'not_met'
          ELSE 'unknown' END,
        'required', (SELECT name FROM public.competition_seasons WHERE id = o.required_season_id)));
    END IF;

    v_eligibility := CASE
      WHEN EXISTS (SELECT 1 FROM jsonb_array_elements(v_checks) c WHERE c ->> 'status' = 'not_met') THEN 'not_eligible'
      WHEN EXISTS (SELECT 1 FROM jsonb_array_elements(v_checks) c WHERE c ->> 'status' = 'unknown') THEN 'may_be_eligible'
      ELSE 'eligible' END;
    SELECT status INTO v_selection FROM public.opportunity_selections
    WHERE opportunity_id = o.id AND user_id = v_user;

    v_out := v_out || jsonb_build_array(jsonb_build_object(
      'id', o.id, 'title', o.title, 'provider', o.provider, 'provider_type', o.provider_type,
      'is_scholar_funded', o.provider_type = 'scholar_funded',
      'opportunity_type', o.opportunity_type, 'description', o.description,
      'educational_stage', o.educational_stage, 'countries', o.countries, 'subjects', o.subjects,
      'min_scholar_score', o.min_scholar_score, 'min_mastery', o.min_mastery,
      'deadline', o.deadline, 'available_awards', o.available_awards, 'funding_benefit', o.funding_benefit,
      'funding_type', o.funding_type, 'application_url', o.application_url,
      'application_instructions', o.application_instructions, 'is_demo', o.is_demo, 'logo_color', o.logo_color,
      'eligibility', v_eligibility, 'checks', v_checks, 'selection_status', v_selection));
    v_qual := NULL;
    v_selection := NULL;
  END LOOP;
  RETURN v_out;
END;
$$;

-- ============ RPC: friends ============
CREATE OR REPLACE FUNCTION public.send_friend_request(p_friend_code text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_target uuid;
  v_existing public.friendships;
  v_new_id uuid;
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'Not authenticated' USING ERRCODE = '42501';
  END IF;
  SELECT user_id INTO v_target FROM public.student_profiles
  WHERE friend_code = upper(btrim(COALESCE(p_friend_code, '')));
  IF v_target IS NULL THEN
    RAISE EXCEPTION 'No student found with that friend code' USING ERRCODE = '22023';
  END IF;
  IF v_target = v_user THEN
    RAISE EXCEPTION 'That is your own friend code' USING ERRCODE = '22023';
  END IF;
  IF (SELECT count(*) FROM public.friendships WHERE requester_id = v_user AND status = 'pending') >= 50 THEN
    RAISE EXCEPTION 'You have too many pending friend requests' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_existing FROM public.friendships
  WHERE LEAST(requester_id, addressee_id) = LEAST(v_user, v_target)
    AND GREATEST(requester_id, addressee_id) = GREATEST(v_user, v_target)
  FOR UPDATE;
  IF FOUND THEN
    IF v_existing.status = 'accepted' THEN
      RAISE EXCEPTION 'You are already friends' USING ERRCODE = '22023';
    ELSIF v_existing.status = 'pending' THEN
      RAISE EXCEPTION 'A friend request is already pending' USING ERRCODE = '22023';
    END IF;
    UPDATE public.friendships
    SET requester_id = v_user, addressee_id = v_target, status = 'pending', created_at = now(), responded_at = NULL
    WHERE id = v_existing.id;
    RETURN jsonb_build_object('friendship_id', v_existing.id, 'status', 'pending');
  END IF;

  INSERT INTO public.friendships (requester_id, addressee_id) VALUES (v_user, v_target)
  RETURNING id INTO v_new_id;
  RETURN jsonb_build_object('friendship_id', v_new_id, 'status', 'pending');
END;
$$;

CREATE OR REPLACE FUNCTION public.respond_friend_request(p_friendship_id uuid, p_accept boolean)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Not authenticated' USING ERRCODE = '42501';
  END IF;
  UPDATE public.friendships
  SET status = CASE WHEN p_accept THEN 'accepted' ELSE 'declined' END, responded_at = now()
  WHERE id = p_friendship_id AND addressee_id = auth.uid() AND status = 'pending';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Friend request not found' USING ERRCODE = '22023';
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.remove_friend(p_friendship_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Not authenticated' USING ERRCODE = '42501';
  END IF;
  DELETE FROM public.friendships
  WHERE id = p_friendship_id AND (requester_id = auth.uid() OR addressee_id = auth.uid());
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Friend not found' USING ERRCODE = '22023';
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_friends()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
      'friendship_id', f.id,
      'display_name', p.display_name,
      'country_code', p.country_code,
      'status', f.status,
      'direction', CASE
        WHEN f.status = 'accepted' THEN 'friends'
        WHEN f.requester_id = auth.uid() THEN 'outgoing'
        ELSE 'incoming' END,
      'scholar_score', CASE WHEN f.status = 'accepted' THEN s.scholar_score END,
      'streak', CASE WHEN f.status = 'accepted' THEN s.streak END
    ) ORDER BY (f.status = 'accepted') DESC, p.display_name), '[]'::jsonb)
  FROM public.friendships f
  JOIN public.student_profiles p
    ON p.user_id = CASE WHEN f.requester_id = auth.uid() THEN f.addressee_id ELSE f.requester_id END
  LEFT JOIN public.student_stats s ON s.user_id = p.user_id
  WHERE auth.uid() IS NOT NULL
    AND (f.requester_id = auth.uid() OR f.addressee_id = auth.uid())
    AND f.status IN ('pending', 'accepted');
$$;

-- ============ RPC: study challenges ============
CREATE OR REPLACE FUNCTION public.create_study_challenge(
  p_title text,
  p_metric text,
  p_target int,
  p_subject_id uuid,
  p_duration_days int,
  p_invite_friendship_ids uuid[]
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_id uuid;
  v_invitees uuid[];
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'Not authenticated' USING ERRCODE = '42501';
  END IF;
  IF p_duration_days IS NULL OR p_duration_days < 1 OR p_duration_days > 60 THEN
    RAISE EXCEPTION 'Challenges last between 1 and 60 days' USING ERRCODE = '22023';
  END IF;
  IF (SELECT count(*) FROM public.study_challenges WHERE creator_id = v_user AND status = 'active' AND ends_at > now()) >= 10 THEN
    RAISE EXCEPTION 'You already have 10 active challenges' USING ERRCODE = '22023';
  END IF;
  -- Invitees must be accepted friends (ids are resolved server-side).
  v_invitees := ARRAY(
    SELECT CASE WHEN f.requester_id = v_user THEN f.addressee_id ELSE f.requester_id END
    FROM public.friendships f
    WHERE f.id = ANY (COALESCE(p_invite_friendship_ids, ARRAY[]::uuid[]))
      AND f.status = 'accepted' AND (f.requester_id = v_user OR f.addressee_id = v_user)
  );
  IF cardinality(v_invitees) <> cardinality(COALESCE(p_invite_friendship_ids, ARRAY[]::uuid[])) THEN
    RAISE EXCEPTION 'You can only invite your friends' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.study_challenges (creator_id, title, metric, target, subject_id, ends_at)
  VALUES (v_user, btrim(p_title), p_metric, p_target, p_subject_id, now() + make_interval(days => p_duration_days))
  RETURNING id INTO v_id;
  INSERT INTO public.study_challenge_participants (challenge_id, user_id, status, joined_at)
  VALUES (v_id, v_user, 'joined', now());
  INSERT INTO public.study_challenge_participants (challenge_id, user_id, status)
  SELECT v_id, u, 'invited' FROM unnest(v_invitees) AS u
  ON CONFLICT DO NOTHING;
  RETURN jsonb_build_object('challenge_id', v_id);
END;
$$;

CREATE OR REPLACE FUNCTION public.respond_study_challenge(p_challenge_id uuid, p_accept boolean)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Not authenticated' USING ERRCODE = '42501';
  END IF;
  UPDATE public.study_challenge_participants
  SET status = CASE WHEN p_accept THEN 'joined' ELSE 'declined' END,
      joined_at = CASE WHEN p_accept THEN now() END
  WHERE challenge_id = p_challenge_id AND user_id = auth.uid() AND status = 'invited'
    AND EXISTS (SELECT 1 FROM public.study_challenges c
                WHERE c.id = p_challenge_id AND c.status = 'active' AND c.ends_at > now());
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Challenge invitation not found' USING ERRCODE = '22023';
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.finish_study_challenge(p_challenge_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Not authenticated' USING ERRCODE = '42501';
  END IF;
  UPDATE public.study_challenges
  SET status = 'finished', finished_at = now()
  WHERE id = p_challenge_id AND creator_id = auth.uid() AND status = 'active';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Only the creator can finish an active challenge' USING ERRCODE = '22023';
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_my_challenges()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
      'id', c.id,
      'title', c.title,
      'metric', c.metric,
      'target', c.target,
      'subject', (SELECT name FROM public.subjects WHERE id = c.subject_id),
      'starts_at', c.starts_at,
      'ends_at', c.ends_at,
      'state', CASE
        WHEN c.status <> 'active' THEN c.status
        WHEN c.ends_at <= now() THEN 'ended'
        ELSE 'active' END,
      'is_creator', c.creator_id = auth.uid(),
      'my_status', me.status,
      'participants', (
        SELECT jsonb_agg(jsonb_build_object(
            'display_name', p.display_name,
            'status', cp.status,
            'is_me', cp.user_id = auth.uid(),
            'progress', CASE WHEN cp.status = 'joined' THEN public.scholar_challenge_progress(c.id, cp.user_id) END,
            'reached', CASE WHEN cp.status = 'joined'
              THEN public.scholar_challenge_progress(c.id, cp.user_id) >= c.target END
          ) ORDER BY cp.status, p.display_name)
        FROM public.study_challenge_participants cp
        JOIN public.student_profiles p ON p.user_id = cp.user_id
        WHERE cp.challenge_id = c.id AND cp.status <> 'declined')
    ) ORDER BY c.created_at DESC), '[]'::jsonb)
  FROM public.study_challenges c
  JOIN public.study_challenge_participants me
    ON me.challenge_id = c.id AND me.user_id = auth.uid() AND me.status IN ('invited', 'joined')
  WHERE auth.uid() IS NOT NULL AND c.status <> 'cancelled';
$$;

-- ============ ADMIN (service_role only) ============
CREATE OR REPLACE FUNCTION public.finalize_competition_season(p_season_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_season public.competition_seasons;
  v_field int;
  v_qualified int;
  r record;
BEGIN
  SELECT * INTO v_season FROM public.competition_seasons WHERE id = p_season_id FOR UPDATE;
  IF NOT FOUND OR v_season.status <> 'published' THEN
    RAISE EXCEPTION 'Only a published season can be finalized' USING ERRCODE = '22023';
  END IF;
  IF now() < v_season.ends_at THEN
    RAISE EXCEPTION 'The season has not ended yet' USING ERRCODE = '22023';
  END IF;
  SELECT count(*) INTO v_field FROM public.scholar_season_standing(p_season_id);
  INSERT INTO public.season_qualifications (season_id, user_id, final_rank, field_size, final_scholar_score, status)
  SELECT p_season_id, st.user_id, st.season_rank, v_field, st.scholar_score,
         CASE WHEN st.season_rank <= v_season.qualification_cutoff_rank
                   AND st.scholar_score >= v_season.min_qualifying_score
              THEN 'qualified' ELSE 'not_qualified' END
  FROM public.scholar_season_standing(p_season_id) st
  ON CONFLICT (season_id, user_id) DO NOTHING;
  UPDATE public.competition_seasons SET status = 'finalized', finalized_at = now() WHERE id = p_season_id;
  FOR r IN SELECT user_id FROM public.season_qualifications WHERE season_id = p_season_id AND status = 'qualified' LOOP
    PERFORM public.scholar_award_achievements(r.user_id);
  END LOOP;
  SELECT count(*) INTO v_qualified FROM public.season_qualifications WHERE season_id = p_season_id AND status = 'qualified';
  RETURN jsonb_build_object('field_size', v_field, 'qualified', v_qualified);
END;
$$;

CREATE OR REPLACE FUNCTION public.finalize_competition_round(p_round_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_round public.competition_rounds;
  v_count int;
BEGIN
  SELECT * INTO v_round FROM public.competition_rounds WHERE id = p_round_id FOR UPDATE;
  IF NOT FOUND OR v_round.status <> 'published' THEN
    RAISE EXCEPTION 'Only a published round can be finalized' USING ERRCODE = '22023';
  END IF;
  IF now() < v_round.ends_at THEN
    RAISE EXCEPTION 'The round has not ended yet' USING ERRCODE = '22023';
  END IF;
  UPDATE public.competition_entries SET status = 'expired'
  WHERE round_id = p_round_id AND status = 'in_progress';
  WITH ranked AS (
    SELECT id, row_number() OVER (ORDER BY score DESC, time_taken_sec ASC, submitted_at ASC, user_id) AS rnk
    FROM public.competition_entries
    WHERE round_id = p_round_id AND status = 'submitted'
  )
  UPDATE public.competition_entries e
  SET final_rank = ranked.rnk,
      advanced = v_round.advance_top_n IS NOT NULL AND ranked.rnk <= v_round.advance_top_n
  FROM ranked
  WHERE e.id = ranked.id;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  UPDATE public.competition_rounds SET status = 'finalized', finalized_at = now() WHERE id = p_round_id;
  RETURN jsonb_build_object('ranked', v_count);
END;
$$;

-- ============ FUNCTION PRIVILEGES ============
DO $$
DECLARE
  f text;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'public.get_leaderboard(text, int)',
    'public.get_competition_overview()',
    'public.start_competition_round(uuid)',
    'public.submit_competition_round(uuid, jsonb)',
    'public.get_round_leaderboard(uuid, int)',
    'public.get_my_competition_history()',
    'public.get_my_opportunities()',
    'public.send_friend_request(text)',
    'public.respond_friend_request(uuid, boolean)',
    'public.remove_friend(uuid)',
    'public.get_friends()',
    'public.create_study_challenge(text, text, int, uuid, int, uuid[])',
    'public.respond_study_challenge(uuid, boolean)',
    'public.finish_study_challenge(uuid)',
    'public.get_my_challenges()'
  ]
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', f);
  END LOOP;

  FOREACH f IN ARRAY ARRAY[
    'public.finalize_competition_season(uuid)',
    'public.finalize_competition_round(uuid)'
  ]
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f);
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f);
    END IF;
  END LOOP;
END $$;

NOTIFY pgrst, 'reload schema';

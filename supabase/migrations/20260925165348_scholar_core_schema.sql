/*
# SCHOLAR Core Schema

## Overview
Creates the core data model for SCHOLAR — a global academic progression platform.
Single-tenant MVP (no auth required). All data is accessible by the anon client.

## Tables
1. subjects — academic subjects (Mathematics, Physics, Chemistry, etc.)
2. topics — topics within subjects (e.g. Electromagnetism)
3. study_sessions — each study session with focus/mastery scores
4. assessment_answers — individual question answers within session assessments
5. mastery_records — per-subject mastery percentages, updated as sessions complete
6. achievements — badge/achievement definitions
7. student_achievements — achievements earned by the student
8. leaderboard_entries — global/national leaderboard rows for the demo student + competitors
9. opportunities — partner/external/demo opportunities with eligibility rules
10. friends — friend connections for social/competitive features
11. challenges — study challenges between friends
12. competitions — seasonal competition definitions
13. competition_results — student results within competitions
14. app_settings — key/value store for app-level settings (pro status, prefs)

## Security
- RLS enabled on all tables.
- All policies use TO anon, authenticated (no-auth MVP, shared demo data).
*/

-- ============ SUBJECTS ============
CREATE TABLE IF NOT EXISTS subjects (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  icon text DEFAULT 'book-open',
  color text DEFAULT '#3b82f6',
  sort_order int DEFAULT 0,
  created_at timestamptz DEFAULT now()
);
ALTER TABLE subjects ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "anon_crud_subjects" ON subjects;
CREATE POLICY "anon_crud_subjects" ON subjects FOR SELECT TO anon, authenticated USING (true);
DROP POLICY IF EXISTS "anon_ins_subjects" ON subjects;
CREATE POLICY "anon_ins_subjects" ON subjects FOR INSERT TO anon, authenticated WITH CHECK (true);
DROP POLICY IF EXISTS "anon_upd_subjects" ON subjects;
CREATE POLICY "anon_upd_subjects" ON subjects FOR UPDATE TO anon, authenticated USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "anon_del_subjects" ON subjects;
CREATE POLICY "anon_del_subjects" ON subjects FOR DELETE TO anon, authenticated USING (true);

-- ============ TOPICS ============
CREATE TABLE IF NOT EXISTS topics (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  subject_id uuid NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
  name text NOT NULL,
  description text,
  difficulty int DEFAULT 2,
  created_at timestamptz DEFAULT now()
);
ALTER TABLE topics ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "anon_crud_topics" ON topics;
CREATE POLICY "anon_crud_topics" ON topics FOR SELECT TO anon, authenticated USING (true);
DROP POLICY IF EXISTS "anon_ins_topics" ON topics;
CREATE POLICY "anon_ins_topics" ON topics FOR INSERT TO anon, authenticated WITH CHECK (true);
DROP POLICY IF EXISTS "anon_upd_topics" ON topics;
CREATE POLICY "anon_upd_topics" ON topics FOR UPDATE TO anon, authenticated USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "anon_del_topics" ON topics;
CREATE POLICY "anon_del_topics" ON topics FOR DELETE TO anon, authenticated USING (true);

-- ============ STUDY SESSIONS ============
CREATE TABLE IF NOT EXISTS study_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  subject_id uuid NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
  topic_id uuid REFERENCES topics(id) ON DELETE SET NULL,
  subject_name text NOT NULL,
  topic_name text,
  study_mode text DEFAULT 'pomodoro',
  planned_duration_min int NOT NULL,
  actual_duration_sec int DEFAULT 0,
  focus_score numeric DEFAULT 0,
  mastery_score numeric DEFAULT 0,
  session_score numeric DEFAULT 0,
  assessment_accuracy numeric DEFAULT 0,
  assessment_total int DEFAULT 0,
  assessment_correct int DEFAULT 0,
  focus_component numeric DEFAULT 0,
  mastery_component numeric DEFAULT 0,
  retention_label text DEFAULT 'Strong',
  completed boolean DEFAULT false,
  started_at timestamptz DEFAULT now(),
  completed_at timestamptz,
  created_at timestamptz DEFAULT now()
);
ALTER TABLE study_sessions ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "anon_crud_sessions" ON study_sessions;
CREATE POLICY "anon_crud_sessions" ON study_sessions FOR SELECT TO anon, authenticated USING (true);
DROP POLICY IF EXISTS "anon_ins_sessions" ON study_sessions;
CREATE POLICY "anon_ins_sessions" ON study_sessions FOR INSERT TO anon, authenticated WITH CHECK (true);
DROP POLICY IF EXISTS "anon_upd_sessions" ON study_sessions;
CREATE POLICY "anon_upd_sessions" ON study_sessions FOR UPDATE TO anon, authenticated USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "anon_del_sessions" ON study_sessions;
CREATE POLICY "anon_del_sessions" ON study_sessions FOR DELETE TO anon, authenticated USING (true);
CREATE INDEX IF NOT EXISTS idx_sessions_created ON study_sessions(created_at DESC);

-- ============ ASSESSMENT ANSWERS ============
CREATE TABLE IF NOT EXISTS assessment_answers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id uuid NOT NULL REFERENCES study_sessions(id) ON DELETE CASCADE,
  question_text text NOT NULL,
  options text[] NOT NULL,
  correct_index int NOT NULL,
  chosen_index int,
  difficulty int DEFAULT 2,
  is_correct boolean DEFAULT false,
  time_spent_sec int DEFAULT 0,
  created_at timestamptz DEFAULT now()
);
ALTER TABLE assessment_answers ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "anon_crud_answers" ON assessment_answers;
CREATE POLICY "anon_crud_answers" ON assessment_answers FOR SELECT TO anon, authenticated USING (true);
DROP POLICY IF EXISTS "anon_ins_answers" ON assessment_answers;
CREATE POLICY "anon_ins_answers" ON assessment_answers FOR INSERT TO anon, authenticated WITH CHECK (true);
DROP POLICY IF EXISTS "anon_upd_answers" ON assessment_answers;
CREATE POLICY "anon_upd_answers" ON assessment_answers FOR UPDATE TO anon, authenticated USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "anon_del_answers" ON assessment_answers;
CREATE POLICY "anon_del_answers" ON assessment_answers FOR DELETE TO anon, authenticated USING (true);

-- ============ MASTERY RECORDS ============
CREATE TABLE IF NOT EXISTS mastery_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  subject_id uuid NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
  subject_name text NOT NULL,
  mastery_pct numeric DEFAULT 0,
  total_sessions int DEFAULT 0,
  total_study_time_sec int DEFAULT 0,
  avg_accuracy numeric DEFAULT 0,
  updated_at timestamptz DEFAULT now()
);
ALTER TABLE mastery_records ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "anon_crud_mastery" ON mastery_records;
CREATE POLICY "anon_crud_mastery" ON mastery_records FOR SELECT TO anon, authenticated USING (true);
DROP POLICY IF EXISTS "anon_ins_mastery" ON mastery_records;
CREATE POLICY "anon_ins_mastery" ON mastery_records FOR INSERT TO anon, authenticated WITH CHECK (true);
DROP POLICY IF EXISTS "anon_upd_mastery" ON mastery_records;
CREATE POLICY "anon_upd_mastery" ON mastery_records FOR UPDATE TO anon, authenticated USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "anon_del_mastery" ON mastery_records;
CREATE POLICY "anon_del_mastery" ON mastery_records FOR DELETE TO anon, authenticated USING (true);

-- ============ ACHIEVEMENTS ============
CREATE TABLE IF NOT EXISTS achievements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  description text,
  icon text DEFAULT 'award',
  tier text DEFAULT 'bronze',
  threshold int DEFAULT 1,
  metric text DEFAULT 'sessions',
  created_at timestamptz DEFAULT now()
);
ALTER TABLE achievements ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "anon_crud_achievements" ON achievements;
CREATE POLICY "anon_crud_achievements" ON achievements FOR SELECT TO anon, authenticated USING (true);
DROP POLICY IF EXISTS "anon_ins_achievements" ON achievements;
CREATE POLICY "anon_ins_achievements" ON achievements FOR INSERT TO anon, authenticated WITH CHECK (true);
DROP POLICY IF EXISTS "anon_upd_achievements" ON achievements;
CREATE POLICY "anon_upd_achievements" ON achievements FOR UPDATE TO anon, authenticated USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "anon_del_achievements" ON achievements;
CREATE POLICY "anon_del_achievements" ON achievements FOR DELETE TO anon, authenticated USING (true);

CREATE TABLE IF NOT EXISTS student_achievements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  achievement_id uuid NOT NULL REFERENCES achievements(id) ON DELETE CASCADE,
  earned_at timestamptz DEFAULT now()
);
ALTER TABLE student_achievements ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "anon_crud_student_ach" ON student_achievements;
CREATE POLICY "anon_crud_student_ach" ON student_achievements FOR SELECT TO anon, authenticated USING (true);
DROP POLICY IF EXISTS "anon_ins_student_ach" ON student_achievements;
CREATE POLICY "anon_ins_student_ach" ON student_achievements FOR INSERT TO anon, authenticated WITH CHECK (true);
DROP POLICY IF EXISTS "anon_upd_student_ach" ON student_achievements;
CREATE POLICY "anon_upd_student_ach" ON student_achievements FOR UPDATE TO anon, authenticated USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "anon_del_student_ach" ON student_achievements;
CREATE POLICY "anon_del_student_ach" ON student_achievements FOR DELETE TO anon, authenticated USING (true);

-- ============ LEADERBOARD ============
CREATE TABLE IF NOT EXISTS leaderboard_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  student_name text NOT NULL,
  country text,
  country_code text,
  scholar_score numeric NOT NULL DEFAULT 0,
  focus_score numeric DEFAULT 0,
  mastery_score numeric DEFAULT 0,
  sessions int DEFAULT 0,
  streak int DEFAULT 0,
  scope text DEFAULT 'global',
  is_current_student boolean DEFAULT false,
  created_at timestamptz DEFAULT now()
);
ALTER TABLE leaderboard_entries ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "anon_crud_leaderboard" ON leaderboard_entries;
CREATE POLICY "anon_crud_leaderboard" ON leaderboard_entries FOR SELECT TO anon, authenticated USING (true);
DROP POLICY IF EXISTS "anon_ins_leaderboard" ON leaderboard_entries;
CREATE POLICY "anon_ins_leaderboard" ON leaderboard_entries FOR INSERT TO anon, authenticated WITH CHECK (true);
DROP POLICY IF EXISTS "anon_upd_leaderboard" ON leaderboard_entries;
CREATE POLICY "anon_upd_leaderboard" ON leaderboard_entries FOR UPDATE TO anon, authenticated USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "anon_del_leaderboard" ON leaderboard_entries;
CREATE POLICY "anon_del_leaderboard" ON leaderboard_entries FOR DELETE TO anon, authenticated USING (true);
CREATE INDEX IF NOT EXISTS idx_lb_score ON leaderboard_entries(scholar_score DESC);

-- ============ OPPORTUNITIES ============
CREATE TABLE IF NOT EXISTS opportunities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL,
  provider text NOT NULL,
  provider_type text DEFAULT 'partner',
  opportunity_type text NOT NULL,
  description text,
  educational_stage text,
  countries text[],
  subjects text[],
  min_scholar_score numeric DEFAULT 0,
  min_mastery numeric DEFAULT 0,
  deadline date,
  available_awards int DEFAULT 1,
  funding_benefit text,
  application_url text,
  application_instructions text,
  is_demo boolean DEFAULT true,
  logo_color text DEFAULT '#3b82f6',
  created_at timestamptz DEFAULT now()
);
ALTER TABLE opportunities ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "anon_crud_opportunities" ON opportunities;
CREATE POLICY "anon_crud_opportunities" ON opportunities FOR SELECT TO anon, authenticated USING (true);
DROP POLICY IF EXISTS "anon_ins_opportunities" ON opportunities;
CREATE POLICY "anon_ins_opportunities" ON opportunities FOR INSERT TO anon, authenticated WITH CHECK (true);
DROP POLICY IF EXISTS "anon_upd_opportunities" ON opportunities;
CREATE POLICY "anon_upd_opportunities" ON opportunities FOR UPDATE TO anon, authenticated USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "anon_del_opportunities" ON opportunities;
CREATE POLICY "anon_del_opportunities" ON opportunities FOR DELETE TO anon, authenticated USING (true);

-- ============ FRIENDS ============
CREATE TABLE IF NOT EXISTS friends (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  country text,
  country_code text,
  scholar_score numeric DEFAULT 0,
  streak int DEFAULT 0,
  sessions int DEFAULT 0,
  status text DEFAULT 'accepted',
  created_at timestamptz DEFAULT now()
);
ALTER TABLE friends ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "anon_crud_friends" ON friends;
CREATE POLICY "anon_crud_friends" ON friends FOR SELECT TO anon, authenticated USING (true);
DROP POLICY IF EXISTS "anon_ins_friends" ON friends;
CREATE POLICY "anon_ins_friends" ON friends FOR INSERT TO anon, authenticated WITH CHECK (true);
DROP POLICY IF EXISTS "anon_upd_friends" ON friends;
CREATE POLICY "anon_upd_friends" ON friends FOR UPDATE TO anon, authenticated USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "anon_del_friends" ON friends;
CREATE POLICY "anon_del_friends" ON friends FOR DELETE TO anon, authenticated USING (true);

-- ============ CHALLENGES ============
CREATE TABLE IF NOT EXISTS challenges (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  friend_name text NOT NULL,
  subject_name text,
  target_score numeric DEFAULT 80,
  my_score numeric DEFAULT 0,
  friend_score numeric DEFAULT 0,
  status text DEFAULT 'active',
  deadline timestamptz,
  winner text,
  created_at timestamptz DEFAULT now()
);
ALTER TABLE challenges ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "anon_crud_challenges" ON challenges;
CREATE POLICY "anon_crud_challenges" ON challenges FOR SELECT TO anon, authenticated USING (true);
DROP POLICY IF EXISTS "anon_ins_challenges" ON challenges;
CREATE POLICY "anon_ins_challenges" ON challenges FOR INSERT TO anon, authenticated WITH CHECK (true);
DROP POLICY IF EXISTS "anon_upd_challenges" ON challenges;
CREATE POLICY "anon_upd_challenges" ON challenges FOR UPDATE TO anon, authenticated USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "anon_del_challenges" ON challenges;
CREATE POLICY "anon_del_challenges" ON challenges FOR DELETE TO anon, authenticated USING (true);

-- ============ COMPETITIONS ============
CREATE TABLE IF NOT EXISTS competitions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  season text,
  description text,
  total_participants int DEFAULT 0,
  qualification_pool int DEFAULT 5000,
  status text DEFAULT 'active',
  is_demo boolean DEFAULT true,
  created_at timestamptz DEFAULT now()
);
ALTER TABLE competitions ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "anon_crud_competitions" ON competitions;
CREATE POLICY "anon_crud_competitions" ON competitions FOR SELECT TO anon, authenticated USING (true);
DROP POLICY IF EXISTS "anon_ins_competitions" ON competitions;
CREATE POLICY "anon_ins_competitions" ON competitions FOR INSERT TO anon, authenticated WITH CHECK (true);
DROP POLICY IF EXISTS "anon_upd_competitions" ON competitions;
CREATE POLICY "anon_upd_competitions" ON competitions FOR UPDATE TO anon, authenticated USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "anon_del_competitions" ON competitions;
CREATE POLICY "anon_del_competitions" ON competitions FOR DELETE TO anon, authenticated USING (true);

CREATE TABLE IF NOT EXISTS competition_results (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  competition_id uuid NOT NULL REFERENCES competitions(id) ON DELETE CASCADE,
  student_name text NOT NULL,
  rank int NOT NULL,
  scholar_score numeric NOT NULL,
  qualified boolean DEFAULT false,
  is_current_student boolean DEFAULT false,
  created_at timestamptz DEFAULT now()
);
ALTER TABLE competition_results ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "anon_crud_comp_results" ON competition_results;
CREATE POLICY "anon_crud_comp_results" ON competition_results FOR SELECT TO anon, authenticated USING (true);
DROP POLICY IF EXISTS "anon_ins_comp_results" ON competition_results;
CREATE POLICY "anon_ins_comp_results" ON competition_results FOR INSERT TO anon, authenticated WITH CHECK (true);
DROP POLICY IF EXISTS "anon_upd_comp_results" ON competition_results;
CREATE POLICY "anon_upd_comp_results" ON competition_results FOR UPDATE TO anon, authenticated USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "anon_del_comp_results" ON competition_results;
CREATE POLICY "anon_del_comp_results" ON competition_results FOR DELETE TO anon, authenticated USING (true);

-- ============ APP SETTINGS ============
CREATE TABLE IF NOT EXISTS app_settings (
  key text PRIMARY KEY,
  value text NOT NULL,
  updated_at timestamptz DEFAULT now()
);
ALTER TABLE app_settings ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "anon_crud_settings" ON app_settings;
CREATE POLICY "anon_crud_settings" ON app_settings FOR SELECT TO anon, authenticated USING (true);
DROP POLICY IF EXISTS "anon_ins_settings" ON app_settings;
CREATE POLICY "anon_ins_settings" ON app_settings FOR INSERT TO anon, authenticated WITH CHECK (true);
DROP POLICY IF EXISTS "anon_upd_settings" ON app_settings;
CREATE POLICY "anon_upd_settings" ON app_settings FOR UPDATE TO anon, authenticated USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "anon_del_settings" ON app_settings;
CREATE POLICY "anon_del_settings" ON app_settings FOR DELETE TO anon, authenticated USING (true);

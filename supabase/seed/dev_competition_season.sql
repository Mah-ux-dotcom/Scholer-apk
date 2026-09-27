/*
# OPTIONAL development seed — NOT a migration

Creates an example competition season with two rounds and one example
opportunity, all marked is_demo = true so the app labels them DEMO.
Run manually in a development project (SQL editor / psql). Do not run in
production. Seasons are configuration: real seasons should be created by an
administrator with real dates and rules.
*/

-- Safety guard: refuse to run unless explicitly enabled for this session:
--   SET scholar.allow_demo_seed = 'on';
DO $$
BEGIN
  IF current_setting('scholar.allow_demo_seed', true) IS DISTINCT FROM 'on' THEN
    RAISE EXCEPTION 'DEMO seed refused: run "SET scholar.allow_demo_seed = ''on'';" first, and never in production';
  END IF;
END $$;

WITH season AS (
  INSERT INTO public.competition_seasons
    (name, description, starts_at, ends_at, status, qualification_cutoff_rank,
     min_qualifying_score, min_season_sessions, is_demo)
  VALUES
    ('SCHOLAR Global Academic Season (Demo)',
     'Build your Scholar Score through assessed study sessions. The Top 5,000 qualify for the next competition stage.',
     now() - interval '1 day', now() + interval '60 days', 'published', 5000, 0, 3, true)
  RETURNING id
), rounds AS (
  INSERT INTO public.competition_rounds
    (season_id, stage_order, name, description, entry_rule, starts_at, ends_at, status,
     subject, question_count, time_limit_sec, advance_top_n)
  SELECT id, 1, 'Qualification Round', 'Open to students ranked this season.', 'season_eligible',
         now(), now() + interval '30 days', 'published', NULL, 10, 900, 1000
  FROM season
  UNION ALL
  SELECT id, 2, 'Final', 'For students who advance from the Qualification Round.', 'advanced_from_previous',
         now() + interval '31 days', now() + interval '45 days', 'published', NULL, 15, 1200, NULL
  FROM season
  RETURNING season_id
)
INSERT INTO public.opportunities
  (title, provider, provider_type, opportunity_type, description, educational_stage, countries,
   min_scholar_score, min_mastery, deadline, available_awards, status, required_season_id, is_demo)
SELECT DISTINCT 'Example Qualifier Fellowship (Demo)', 'Example Foundation', 'partner', 'Fellowship',
       'Example opportunity for season qualifiers. Not a real offer.', NULL::text, NULL::text[],
       60, 60, (now() + interval '90 days')::date, 10, 'open', season_id, true
FROM rounds;

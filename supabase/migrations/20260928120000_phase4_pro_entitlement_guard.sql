/*
  # Phase 4 — SCHOLAR Pro: entitlement guard

  RevenueCat is the only source of truth for SCHOLAR Pro (entitlement
  `scholar_pro`). The app reads the entitlement from the RevenueCat SDK,
  bound to the Supabase auth user id as the RevenueCat App User ID.

  Phase 4 deliberately adds NO subscription table and NO server-side Pro
  flag:
    - Pro features (Study Insights) are computed on the device from data the
      student can already read, so no server data is gated on Pro.
    - The Scholar Score, leaderboards, qualification, round grading and
      achievements are computed by server functions that therefore have no
      subscription state to read. Pro structurally cannot affect them.
    - A copy of billing state in Postgres would be redundant and could drift
      from RevenueCat.
  If a later phase needs server-side Pro (e.g. server-gated content), add a
  RevenueCat webhook → service-role-only table; never a client-writable flag.

  ## Changes
  1. `student_profiles.is_pro` (a Phase 2 legacy column that nothing sets or
     reads) is pinned to false with a CHECK constraint, so no path —
     client, SECURITY DEFINER bug, or a future migration — can mark a
     student as Pro in the database. Students already had no UPDATE/INSERT
     privilege on it (Phase 2 column grants); this is defence in depth.
  2. The legacy `app_settings.is_pro` demo key is removed (app_settings is
     already inaccessible to clients since Phase 2).
*/

UPDATE public.student_profiles SET is_pro = false WHERE is_pro IS DISTINCT FROM false;

ALTER TABLE public.student_profiles DROP CONSTRAINT IF EXISTS student_profiles_is_pro_unused;
ALTER TABLE public.student_profiles
  ADD CONSTRAINT student_profiles_is_pro_unused CHECK (is_pro = false);

COMMENT ON COLUMN public.student_profiles.is_pro IS
  'DEPRECATED (Phase 4): always false. SCHOLAR Pro is determined only by the RevenueCat scholar_pro entitlement; never read or write this column.';

DELETE FROM public.app_settings WHERE key = 'is_pro';

-- Re-assert (idempotently) that clients hold no write privilege on profiles
-- beyond the Phase 3 identity/preference columns.
REVOKE INSERT, UPDATE, DELETE ON public.student_profiles FROM anon, authenticated;
GRANT UPDATE (
  display_name, country, country_code, educational_stage,
  next_goal_score, target_opportunity, target_required_score,
  show_on_leaderboards
) ON public.student_profiles TO authenticated;

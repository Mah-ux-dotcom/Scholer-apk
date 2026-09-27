/*
  # Launch readiness

  1. Account deletion (App Store 5.1.1(v) / Google Play account-deletion policy).
     `delete_my_account('DELETE')` deletes the CALLER's auth user (identity from
     auth.uid(), never a parameter). Every student-owned table references
     auth.users ON DELETE CASCADE, so profile, stats, study sessions, runs,
     assessments, mastery, achievements, season/competition data, friendships,
     challenges, cart, resource access and reviews are removed. Marketplace
     orders are kept for accounting with user_id set to NULL (they contain no
     personal data: status, amounts, resource titles). Store subscriptions
     (SCHOLAR Pro) are NOT cancelled by this — the app tells the student to
     cancel in App Store / Google Play settings.

  2. Demo opportunities. The legacy `opportunities.is_demo` column defaulted to
     true (Bolt demo data), and Phase 3 gave existing rows status 'open', so
     leftover demo opportunities would be shown to real students and any new
     row inserted without is_demo would be labelled DEMO. The default becomes
     false and existing demo rows are moved to 'draft' (hidden, not deleted).
*/

-- ============ OPPORTUNITIES: no demo data in production views ============
ALTER TABLE public.opportunities ALTER COLUMN is_demo SET DEFAULT false;
UPDATE public.opportunities SET status = 'draft' WHERE is_demo IS TRUE AND status = 'open';

-- ============ ACCOUNT DELETION ============
CREATE OR REPLACE FUNCTION public.delete_my_account(p_confirm text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user uuid := auth.uid();
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'Not authenticated' USING ERRCODE = '42501';
  END IF;
  IF p_confirm IS DISTINCT FROM 'DELETE' THEN
    RAISE EXCEPTION 'Type DELETE to confirm account deletion' USING ERRCODE = '22023';
  END IF;
  DELETE FROM auth.users WHERE id = v_user;
  RETURN jsonb_build_object('deleted', true);
END;
$$;

REVOKE ALL ON FUNCTION public.delete_my_account(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.delete_my_account(text) TO authenticated;

NOTIFY pgrst, 'reload schema';

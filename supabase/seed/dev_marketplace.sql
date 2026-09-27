/*
  DEVELOPMENT ONLY — DEMO marketplace data. NOT a migration; never run in production.

  Creates one DEMO provider and a few DEMO resources so the Marketplace
  screens can be exercised locally. Everything is flagged is_demo = true and
  titled "[DEMO] …" (the app shows a DEMO badge). The provider is approved
  but NOT verified. No reviews, orders, purchases or ratings are created:
  those only ever come from real student activity.

  Delivery uses https://example.com placeholder links (no files are uploaded).
  Run with the service role / SQL editor:  \i supabase/seed/dev_marketplace.sql
*/

-- Safety guard: refuse to run unless explicitly enabled for this session:
--   SET scholar.allow_demo_seed = 'on';
DO $$
BEGIN
  IF current_setting('scholar.allow_demo_seed', true) IS DISTINCT FROM 'on' THEN
    RAISE EXCEPTION 'DEMO seed refused: run "SET scholar.allow_demo_seed = ''on'';" first, and never in production';
  END IF;
END $$;

WITH provider AS (
  INSERT INTO public.resource_providers (display_name, description, kind, status, is_demo, admin_note)
  VALUES ('SCHOLAR Demo Provider (DEMO)', 'Placeholder provider for development. Not a real organisation.',
          'scholar', 'approved', true, 'DEMO seed')
  RETURNING id
)
INSERT INTO public.marketplace_resources (
  provider_id, title, description, category, subject_id, stages, author, format, delivery, external_url,
  pricing, price_minor, currency, license_type, rights_holder, license_details,
  distribution_permission_confirmed, rights_reviewed_at, status, is_demo)
SELECT provider.id, r.title, r.description, r.category,
       (SELECT id FROM public.subjects WHERE name = r.subject LIMIT 1),
       r.stages, 'DEMO', r.format, 'external_url', 'https://example.com/scholar-demo',
       r.pricing, r.price_minor, r.currency, 'other', 'DEMO — placeholder, no real content',
       'Development placeholder. Not a licensed work.', true, now(), 'published', true
FROM provider, (VALUES
  ('[DEMO] Algebra Practice Set', 'Placeholder practice resource for testing the marketplace screens.',
   'practice', 'Mathematics', ARRAY['junior', 'high_school'], 'pdf', 'free', 0::bigint, NULL::text),
  ('[DEMO] Physics Past Papers', 'Placeholder past-paper resource for testing paid checkout states.',
   'past_paper', 'Physics', ARRAY['high_school'], 'pdf', 'paid', 150000::bigint, 'NGN'),
  ('[DEMO] Biology Revision Notes', 'Placeholder revision notes for testing filters and search.',
   'revision_notes', 'Biology', ARRAY['high_school', 'university'], 'pdf', 'paid', 99900::bigint, 'NGN')
) AS r(title, description, category, subject, stages, format, pricing, price_minor, currency);

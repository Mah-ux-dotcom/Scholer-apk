/*
  # Phase 5 — SCHOLAR Marketplace & study resource ecosystem

  Learning MATERIAL, never academic PERFORMANCE. No function in this
  migration reads or writes study sessions, stats, mastery, streaks,
  leaderboards, competition entries, qualifications or achievements, and no
  academic function reads marketplace tables (enforced by tests).

  ## Tables (all RLS-enabled)
  | table                          | client access                                        |
  |--------------------------------|------------------------------------------------------|
  | marketplace_currencies         | SELECT (reference data: ISO code + minor unit)       |
  | resource_providers             | SELECT public columns of approved providers          |
  | resource_provider_members      | none (server-only; provider submission rights)       |
  | marketplace_resources          | none — catalog/detail only through RPCs (private     |
  |                                | columns: storage_path, external_url, review data)    |
  | marketplace_cart_items         | SELECT own                                           |
  | marketplace_orders             | SELECT own (payment reference column not granted)    |
  | marketplace_order_items        | SELECT own (immutable price history)                 |
  | marketplace_payment_events     | none (server/webhook audit log)                      |
  | resource_access                | SELECT own                                           |
  | resource_reviews               | SELECT own; public reviews through an RPC            |
  No client INSERT/UPDATE/DELETE anywhere: every mutation is a
  SECURITY DEFINER function (search_path = '', auth.uid() identity).

  ## Lifecycle
  Resources: draft → pending_review → published → suspended / archived.
  Only `published` resources are visible or openable. Provider submissions
  start as pending_review; only the service role publishes (trigger-validated:
  approved provider, rights attestation + admin rights review, delivery set).

  Orders: unpaid → checkout_started → pending → paid | failed | cancelled;
  paid → refunded. Only the service role (payment-provider webhook) records
  checkout_started/pending/paid/failed/refunded, and `paid` requires the
  confirmed amount and currency to equal the order total. Only `paid` creates
  purchase access; `refunded` revokes it. Order items snapshot title and price
  at checkout and can never be updated.

  ## Payment boundary
  No payment provider is connected in this phase (see README). Checkout
  creates an `unpaid` order; the app never marks anything paid.

  ## Storage
  Private bucket `marketplace-resources`; clients may only SELECT an object
  (needed to create a short-lived signed URL) when the object is the file of
  a published resource that is free or to which they hold active access.
  No client uploads.
*/

-- ============ REFERENCE: CURRENCIES ============
CREATE TABLE IF NOT EXISTS public.marketplace_currencies (
  code text PRIMARY KEY CHECK (code ~ '^[A-Z]{3}$'),
  minor_unit smallint NOT NULL CHECK (minor_unit BETWEEN 0 AND 3),
  name text NOT NULL
);
INSERT INTO public.marketplace_currencies (code, minor_unit, name) VALUES
  ('NGN', 2, 'Nigerian naira'), ('GHS', 2, 'Ghanaian cedi'), ('KES', 2, 'Kenyan shilling'),
  ('ZAR', 2, 'South African rand'), ('EGP', 2, 'Egyptian pound'), ('USD', 2, 'US dollar'),
  ('EUR', 2, 'Euro'), ('GBP', 2, 'Pound sterling'), ('INR', 2, 'Indian rupee'),
  ('CAD', 2, 'Canadian dollar'), ('AUD', 2, 'Australian dollar'), ('JPY', 0, 'Japanese yen')
ON CONFLICT (code) DO NOTHING;

-- ============ PROVIDERS ============
CREATE TABLE IF NOT EXISTS public.resource_providers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  display_name text NOT NULL CHECK (length(btrim(display_name)) BETWEEN 2 AND 120),
  description text NOT NULL DEFAULT '' CHECK (length(description) <= 2000),
  kind text NOT NULL CHECK (kind IN ('publisher', 'organization', 'teacher', 'university', 'school', 'independent_educator', 'scholar')),
  logo_url text CHECK (logo_url IS NULL OR logo_url ~ '^https://'),
  website_url text CHECK (website_url IS NULL OR website_url ~ '^https://'),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'suspended', 'rejected')),
  -- Verified only when an administrator records it; never implied.
  verified_at timestamptz,
  -- Private administration fields (not granted to clients).
  contact_email text,
  admin_note text,
  is_demo boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (verified_at IS NULL OR status = 'approved')
);

CREATE TABLE IF NOT EXISTS public.resource_provider_members (
  provider_id uuid NOT NULL REFERENCES public.resource_providers(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role text NOT NULL DEFAULT 'editor' CHECK (role IN ('owner', 'editor')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (provider_id, user_id)
);
CREATE INDEX IF NOT EXISTS resource_provider_members_user_idx ON public.resource_provider_members (user_id);

-- ============ RESOURCES ============
CREATE TABLE IF NOT EXISTS public.marketplace_resources (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  provider_id uuid NOT NULL REFERENCES public.resource_providers(id) ON DELETE RESTRICT,
  title text NOT NULL CHECK (length(btrim(title)) BETWEEN 3 AND 200),
  description text NOT NULL CHECK (length(btrim(description)) BETWEEN 20 AND 5000),
  category text NOT NULL CHECK (category IN (
    'textbook', 'past_paper', 'study_guide', 'revision_notes', 'question_bank', 'course', 'practice', 'other')),
  subject_id uuid REFERENCES public.subjects(id) ON DELETE RESTRICT,
  -- SCHOLAR education stages (same values as student_profiles.educational_stage).
  stages text[] NOT NULL CHECK (
    cardinality(stages) >= 1
    AND stages <@ ARRAY['primary', 'junior', 'high_school', 'university', 'masters', 'doctoral']::text[]),
  -- NULL = applicable everywhere; else ISO 3166-1 alpha-2 codes.
  country_codes text[] CHECK (
    country_codes IS NULL
    OR (cardinality(country_codes) >= 1 AND array_to_string(country_codes, ',') ~ '^[A-Z]{2}(,[A-Z]{2})*$')),
  author text NOT NULL DEFAULT '' CHECK (length(author) <= 200),
  language text NOT NULL DEFAULT 'en' CHECK (language ~ '^[a-z]{2}$'),
  format text NOT NULL CHECK (format IN ('pdf', 'epub', 'video', 'audio', 'interactive', 'web', 'other')),
  details jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(details) = 'object' AND length(details::text) <= 4000),
  cover_url text CHECK (cover_url IS NULL OR cover_url ~ '^https://'),
  -- Delivery (private: only revealed to students with access).
  delivery text NOT NULL CHECK (delivery IN ('storage_file', 'external_url')),
  storage_path text CHECK (storage_path IS NULL OR (storage_path ~ '^[A-Za-z0-9][A-Za-z0-9/_.-]*$' AND storage_path !~ '\.\.')),
  external_url text CHECK (external_url IS NULL OR external_url ~ '^https://'),
  -- Price in minor units of `currency`. Free resources have no currency.
  pricing text NOT NULL CHECK (pricing IN ('free', 'paid')),
  price_minor bigint NOT NULL DEFAULT 0 CHECK (price_minor >= 0),
  currency text REFERENCES public.marketplace_currencies(code),
  -- Rights / licensing. SCHOLAR does not verify copyright automatically:
  -- the provider attests permission and an administrator reviews it.
  license_type text NOT NULL CHECK (license_type IN (
    'provider_owned', 'licensed_to_provider', 'creative_commons', 'public_domain', 'other')),
  rights_holder text NOT NULL CHECK (length(btrim(rights_holder)) >= 2),
  license_details text NOT NULL DEFAULT '' CHECK (length(license_details) <= 2000),
  distribution_permission_confirmed boolean NOT NULL DEFAULT false,
  rights_reviewed_at timestamptz,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'pending_review', 'published', 'suspended', 'archived')),
  submitted_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  review_note text,
  published_at timestamptz,
  is_demo boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  search_vector tsvector GENERATED ALWAYS AS (
    to_tsvector('simple', coalesce(title, '') || ' ' || coalesce(author, '') || ' ' || coalesce(description, ''))
  ) STORED,
  CHECK (
    (pricing = 'free' AND price_minor = 0 AND currency IS NULL)
    OR (pricing = 'paid' AND price_minor > 0 AND currency IS NOT NULL)
  )
);

-- Catalog queries always filter status = 'published' (partial indexes).
CREATE INDEX IF NOT EXISTS marketplace_resources_published_idx
  ON public.marketplace_resources (published_at DESC) WHERE status = 'published';
CREATE INDEX IF NOT EXISTS marketplace_resources_category_idx
  ON public.marketplace_resources (category, published_at DESC) WHERE status = 'published';
CREATE INDEX IF NOT EXISTS marketplace_resources_subject_idx
  ON public.marketplace_resources (subject_id) WHERE status = 'published';
CREATE INDEX IF NOT EXISTS marketplace_resources_provider_idx
  ON public.marketplace_resources (provider_id);
CREATE INDEX IF NOT EXISTS marketplace_resources_stages_idx
  ON public.marketplace_resources USING gin (stages) WHERE status = 'published';
CREATE INDEX IF NOT EXISTS marketplace_resources_search_idx
  ON public.marketplace_resources USING gin (search_vector) WHERE status = 'published';
CREATE UNIQUE INDEX IF NOT EXISTS marketplace_resources_storage_path_key
  ON public.marketplace_resources (storage_path) WHERE storage_path IS NOT NULL;

-- Validation beyond column constraints (publication requirements).
CREATE OR REPLACE FUNCTION public.scholar_validate_resource()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_provider_status text;
BEGIN
  NEW.updated_at := now();
  IF NEW.status = 'published' THEN
    SELECT status INTO v_provider_status FROM public.resource_providers WHERE id = NEW.provider_id;
    IF v_provider_status IS DISTINCT FROM 'approved' THEN
      RAISE EXCEPTION 'Only resources of approved providers can be published' USING ERRCODE = '23514';
    END IF;
    IF NOT NEW.distribution_permission_confirmed OR NEW.rights_reviewed_at IS NULL THEN
      RAISE EXCEPTION 'Publishing requires the provider''s distribution permission and an administrator rights review'
        USING ERRCODE = '23514';
    END IF;
    IF (NEW.delivery = 'storage_file' AND NEW.storage_path IS NULL)
       OR (NEW.delivery = 'external_url' AND NEW.external_url IS NULL) THEN
      RAISE EXCEPTION 'Publishing requires the resource file or link' USING ERRCODE = '23514';
    END IF;
    IF TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM 'published' THEN
      NEW.published_at := COALESCE(NEW.published_at, now());
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS marketplace_resources_validate ON public.marketplace_resources;
CREATE TRIGGER marketplace_resources_validate
  BEFORE INSERT OR UPDATE ON public.marketplace_resources
  FOR EACH ROW EXECUTE FUNCTION public.scholar_validate_resource();

-- ============ CART ============
CREATE TABLE IF NOT EXISTS public.marketplace_cart_items (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  resource_id uuid NOT NULL REFERENCES public.marketplace_resources(id) ON DELETE CASCADE,
  added_at timestamptz NOT NULL DEFAULT now(),
  -- One copy of a digital resource per student.
  PRIMARY KEY (user_id, resource_id)
);

-- ============ ORDERS ============
CREATE TABLE IF NOT EXISTS public.marketplace_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  -- Kept (nulled) if the account is deleted, so accounting records survive.
  user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'unpaid' CHECK (status IN (
    'unpaid', 'checkout_started', 'pending', 'paid', 'failed', 'cancelled', 'refunded')),
  currency text NOT NULL REFERENCES public.marketplace_currencies(code),
  subtotal_minor bigint NOT NULL CHECK (subtotal_minor > 0),
  discount_minor bigint NOT NULL DEFAULT 0 CHECK (discount_minor >= 0),
  total_minor bigint NOT NULL CHECK (total_minor > 0),
  payment_provider text,
  payment_reference text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  paid_at timestamptz,
  cancelled_at timestamptz,
  refunded_at timestamptz,
  CHECK (total_minor = subtotal_minor - discount_minor)
);
CREATE INDEX IF NOT EXISTS marketplace_orders_user_idx ON public.marketplace_orders (user_id, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS marketplace_orders_payment_ref_key
  ON public.marketplace_orders (payment_provider, payment_reference) WHERE payment_reference IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.marketplace_order_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES public.marketplace_orders(id) ON DELETE CASCADE,
  resource_id uuid NOT NULL REFERENCES public.marketplace_resources(id) ON DELETE RESTRICT,
  -- Snapshot at checkout: later price/title changes never rewrite history.
  title_at_purchase text NOT NULL,
  unit_price_minor bigint NOT NULL CHECK (unit_price_minor > 0),
  currency text NOT NULL REFERENCES public.marketplace_currencies(code),
  quantity int NOT NULL DEFAULT 1 CHECK (quantity = 1),
  UNIQUE (order_id, resource_id)
);
CREATE INDEX IF NOT EXISTS marketplace_order_items_resource_idx ON public.marketplace_order_items (resource_id);

CREATE TABLE IF NOT EXISTS public.marketplace_payment_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES public.marketplace_orders(id) ON DELETE CASCADE,
  event text NOT NULL CHECK (event IN ('checkout_started', 'pending', 'paid', 'failed', 'cancelled', 'refunded')),
  provider text NOT NULL,
  reference text,
  amount_minor bigint,
  currency text,
  outcome text NOT NULL DEFAULT 'applied',
  received_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS marketplace_payment_events_order_idx ON public.marketplace_payment_events (order_id);

-- Order items are immutable; orders' money/ownership columns are immutable.
CREATE OR REPLACE FUNCTION public.scholar_order_items_immutable()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  RAISE EXCEPTION 'Order items are immutable (historical prices)' USING ERRCODE = '42501';
END;
$$;
DROP TRIGGER IF EXISTS marketplace_order_items_immutable ON public.marketplace_order_items;
CREATE TRIGGER marketplace_order_items_immutable
  BEFORE UPDATE ON public.marketplace_order_items
  FOR EACH ROW EXECUTE FUNCTION public.scholar_order_items_immutable();

CREATE OR REPLACE FUNCTION public.scholar_orders_guard()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF NEW.user_id IS DISTINCT FROM OLD.user_id AND NEW.user_id IS NOT NULL THEN
    RAISE EXCEPTION 'Order owner cannot change' USING ERRCODE = '42501';
  END IF;
  IF NEW.currency <> OLD.currency OR NEW.subtotal_minor <> OLD.subtotal_minor
     OR NEW.discount_minor <> OLD.discount_minor OR NEW.total_minor <> OLD.total_minor THEN
    RAISE EXCEPTION 'Order amounts are immutable' USING ERRCODE = '42501';
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS marketplace_orders_guard ON public.marketplace_orders;
CREATE TRIGGER marketplace_orders_guard
  BEFORE UPDATE ON public.marketplace_orders
  FOR EACH ROW EXECUTE FUNCTION public.scholar_orders_guard();

-- ============ ACCESS ============
CREATE TABLE IF NOT EXISTS public.resource_access (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  resource_id uuid NOT NULL REFERENCES public.marketplace_resources(id) ON DELETE CASCADE,
  -- free_claim ≠ purchase: free access is recorded but is never a purchase.
  source text NOT NULL CHECK (source IN ('free_claim', 'purchase', 'admin_grant')),
  order_id uuid REFERENCES public.marketplace_orders(id) ON DELETE RESTRICT,
  granted_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz,
  revoked_at timestamptz,
  revoke_reason text CHECK (revoke_reason IS NULL OR revoke_reason IN ('refunded', 'admin_revoked')),
  UNIQUE (user_id, resource_id),
  CHECK ((source = 'purchase') = (order_id IS NOT NULL)),
  CHECK ((revoked_at IS NULL) = (revoke_reason IS NULL))
);
CREATE INDEX IF NOT EXISTS resource_access_resource_idx ON public.resource_access (resource_id);

-- ============ REVIEWS ============
CREATE TABLE IF NOT EXISTS public.resource_reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  resource_id uuid NOT NULL REFERENCES public.marketplace_resources(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  rating smallint NOT NULL CHECK (rating BETWEEN 1 AND 5),
  body text NOT NULL DEFAULT '' CHECK (length(body) <= 2000),
  status text NOT NULL DEFAULT 'visible' CHECK (status IN ('visible', 'hidden')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (resource_id, user_id)
);
CREATE INDEX IF NOT EXISTS resource_reviews_resource_idx ON public.resource_reviews (resource_id) WHERE status = 'visible';

-- ============ PRIVILEGES / RLS ============
ALTER TABLE public.marketplace_currencies ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.resource_providers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.resource_provider_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.marketplace_resources ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.marketplace_cart_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.marketplace_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.marketplace_order_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.marketplace_payment_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.resource_access ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.resource_reviews ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON
  public.marketplace_currencies, public.resource_providers, public.resource_provider_members,
  public.marketplace_resources, public.marketplace_cart_items, public.marketplace_orders,
  public.marketplace_order_items, public.marketplace_payment_events, public.resource_access,
  public.resource_reviews
FROM PUBLIC, anon, authenticated;

GRANT SELECT ON public.marketplace_currencies TO authenticated;
DROP POLICY IF EXISTS marketplace_currencies_read ON public.marketplace_currencies;
CREATE POLICY marketplace_currencies_read ON public.marketplace_currencies FOR SELECT TO authenticated USING (true);

GRANT SELECT (id, display_name, description, kind, logo_url, website_url, verified_at, created_at)
  ON public.resource_providers TO authenticated;
DROP POLICY IF EXISTS resource_providers_read_approved ON public.resource_providers;
CREATE POLICY resource_providers_read_approved ON public.resource_providers
  FOR SELECT TO authenticated USING (status = 'approved');

GRANT SELECT ON public.marketplace_cart_items TO authenticated;
DROP POLICY IF EXISTS marketplace_cart_items_read_own ON public.marketplace_cart_items;
CREATE POLICY marketplace_cart_items_read_own ON public.marketplace_cart_items
  FOR SELECT TO authenticated USING (user_id = (SELECT auth.uid()));

GRANT SELECT (id, user_id, status, currency, subtotal_minor, discount_minor, total_minor,
  created_at, updated_at, paid_at, cancelled_at, refunded_at)
  ON public.marketplace_orders TO authenticated;
DROP POLICY IF EXISTS marketplace_orders_read_own ON public.marketplace_orders;
CREATE POLICY marketplace_orders_read_own ON public.marketplace_orders
  FOR SELECT TO authenticated USING (user_id = (SELECT auth.uid()));

GRANT SELECT ON public.marketplace_order_items TO authenticated;
DROP POLICY IF EXISTS marketplace_order_items_read_own ON public.marketplace_order_items;
CREATE POLICY marketplace_order_items_read_own ON public.marketplace_order_items
  FOR SELECT TO authenticated USING (
    EXISTS (SELECT 1 FROM public.marketplace_orders o
            WHERE o.id = order_id AND o.user_id = (SELECT auth.uid())));

GRANT SELECT ON public.resource_access TO authenticated;
DROP POLICY IF EXISTS resource_access_read_own ON public.resource_access;
CREATE POLICY resource_access_read_own ON public.resource_access
  FOR SELECT TO authenticated USING (user_id = (SELECT auth.uid()));

GRANT SELECT ON public.resource_reviews TO authenticated;
DROP POLICY IF EXISTS resource_reviews_read_own ON public.resource_reviews;
CREATE POLICY resource_reviews_read_own ON public.resource_reviews
  FOR SELECT TO authenticated USING (user_id = (SELECT auth.uid()));

-- ============ INTERNAL HELPERS ============
-- Access state of one student for one resource: active | expired | revoked | none.
CREATE OR REPLACE FUNCTION public.scholar_resource_access_state(p_resource_id uuid, p_user_id uuid)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT COALESCE((
    SELECT CASE
      WHEN a.revoked_at IS NOT NULL THEN 'revoked'
      WHEN a.expires_at IS NOT NULL AND a.expires_at <= now() THEN 'expired'
      ELSE 'active' END
    FROM public.resource_access a
    WHERE a.resource_id = p_resource_id AND a.user_id = p_user_id
  ), 'none');
$$;

-- Public catalog fields of one resource (no private delivery/review data).
CREATE OR REPLACE FUNCTION public.scholar_resource_public_json(p_resource_id uuid, p_user_id uuid)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT jsonb_build_object(
    'id', r.id,
    'title', r.title,
    'description', r.description,
    'category', r.category,
    'subject_id', r.subject_id,
    'subject_name', s.name,
    'stages', to_jsonb(r.stages),
    'country_codes', to_jsonb(r.country_codes),
    'author', r.author,
    'language', r.language,
    'format', r.format,
    'details', r.details,
    'cover_url', r.cover_url,
    'pricing', r.pricing,
    'price_minor', r.price_minor,
    'currency', r.currency,
    'minor_unit', c.minor_unit,
    'license_type', r.license_type,
    'rights_holder', r.rights_holder,
    'is_demo', r.is_demo OR p.is_demo,
    'published_at', r.published_at,
    'provider', jsonb_build_object(
      'id', p.id, 'name', p.display_name, 'kind', p.kind, 'verified', p.verified_at IS NOT NULL),
    'rating_avg', (SELECT round(avg(v.rating)::numeric, 1) FROM public.resource_reviews v
                   WHERE v.resource_id = r.id AND v.status = 'visible'),
    'rating_count', (SELECT count(*) FROM public.resource_reviews v
                     WHERE v.resource_id = r.id AND v.status = 'visible'),
    'access', public.scholar_resource_access_state(r.id, p_user_id),
    'in_cart', EXISTS (SELECT 1 FROM public.marketplace_cart_items ci
                       WHERE ci.user_id = p_user_id AND ci.resource_id = r.id)
  )
  FROM public.marketplace_resources r
  JOIN public.resource_providers p ON p.id = r.provider_id
  LEFT JOIN public.subjects s ON s.id = r.subject_id
  LEFT JOIN public.marketplace_currencies c ON c.code = r.currency
  WHERE r.id = p_resource_id;
$$;

-- Open (unpaid/checkout_started/pending) order of the student containing the resource.
CREATE OR REPLACE FUNCTION public.scholar_open_order_for(p_resource_id uuid, p_user_id uuid)
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT o.id FROM public.marketplace_orders o
  JOIN public.marketplace_order_items i ON i.order_id = o.id
  WHERE o.user_id = p_user_id AND i.resource_id = p_resource_id
    AND o.status IN ('unpaid', 'checkout_started', 'pending')
  ORDER BY o.created_at DESC
  LIMIT 1;
$$;

-- Storage policy check: may the current student read this object?
CREATE OR REPLACE FUNCTION public.scholar_can_read_resource_object(p_name text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT auth.uid() IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.marketplace_resources r
    WHERE r.storage_path = p_name
      AND r.delivery = 'storage_file'
      AND r.status = 'published'
      AND (
        public.scholar_resource_access_state(r.id, auth.uid()) = 'active'
        OR (r.pricing = 'free'
            AND public.scholar_resource_access_state(r.id, auth.uid()) NOT IN ('revoked'))
      )
  );
$$;

-- ============ CATALOG ============
CREATE OR REPLACE FUNCTION public.search_marketplace(
  p_query text DEFAULT NULL,
  p_category text DEFAULT NULL,
  p_subject_id uuid DEFAULT NULL,
  p_stage text DEFAULT NULL,
  p_pricing text DEFAULT NULL,
  p_provider_id uuid DEFAULT NULL,
  p_sort text DEFAULT 'newest',
  p_limit int DEFAULT 20,
  p_offset int DEFAULT 0
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_q text := NULLIF(btrim(COALESCE(p_query, '')), '');
  v_tsq tsquery;
  v_like text;
  v_sort text := COALESCE(p_sort, 'newest');
  v_limit int := LEAST(GREATEST(COALESCE(p_limit, 20), 1), 50);
  v_offset int := GREATEST(COALESCE(p_offset, 0), 0);
  v_total int;
  v_items jsonb;
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'Not authenticated' USING ERRCODE = '42501';
  END IF;
  IF v_sort NOT IN ('relevance', 'newest', 'price_asc', 'price_desc', 'rating') THEN
    RAISE EXCEPTION 'Unknown sort' USING ERRCODE = '22023';
  END IF;
  IF p_pricing IS NOT NULL AND p_pricing NOT IN ('free', 'paid') THEN
    RAISE EXCEPTION 'Unknown price filter' USING ERRCODE = '22023';
  END IF;
  IF v_q IS NOT NULL THEN
    IF length(v_q) > 100 THEN
      RAISE EXCEPTION 'Search is too long' USING ERRCODE = '22023';
    END IF;
    v_tsq := websearch_to_tsquery('simple', v_q);
    v_like := replace(replace(replace(v_q, '\', '\\'), '%', '\%'), '_', '\_');
  ELSIF v_sort = 'relevance' THEN
    v_sort := 'newest';
  END IF;

  WITH matched AS (
    SELECT r.id, r.published_at, r.pricing, r.currency, r.price_minor,
           CASE WHEN v_q IS NULL THEN 0 ELSE ts_rank(r.search_vector, v_tsq) END AS rank,
           (SELECT avg(v.rating) FROM public.resource_reviews v WHERE v.resource_id = r.id AND v.status = 'visible') AS rating_avg,
           (SELECT count(*) FROM public.resource_reviews v WHERE v.resource_id = r.id AND v.status = 'visible') AS rating_count
    FROM public.marketplace_resources r
    JOIN public.resource_providers p ON p.id = r.provider_id AND p.status = 'approved'
    WHERE r.status = 'published'
      AND (v_q IS NULL OR r.search_vector @@ v_tsq OR r.title ILIKE '%' || v_like || '%')
      AND (p_category IS NULL OR r.category = p_category)
      AND (p_subject_id IS NULL OR r.subject_id = p_subject_id)
      AND (p_stage IS NULL OR r.stages @> ARRAY[p_stage])
      AND (p_pricing IS NULL OR r.pricing = p_pricing)
      AND (p_provider_id IS NULL OR r.provider_id = p_provider_id)
  ),
  counted AS (SELECT count(*)::int AS n FROM matched),
  page AS (
    SELECT m.id, row_number() OVER (ORDER BY
      CASE WHEN v_sort = 'relevance' THEN m.rank END DESC NULLS LAST,
      -- Price sorts: free first, then by currency, then amount (no FX conversion).
      CASE WHEN v_sort IN ('price_asc', 'price_desc') THEN (m.pricing = 'paid') END ASC,
      CASE WHEN v_sort IN ('price_asc', 'price_desc') THEN m.currency END ASC,
      CASE WHEN v_sort = 'price_asc' THEN m.price_minor END ASC,
      CASE WHEN v_sort = 'price_desc' THEN m.price_minor END DESC,
      -- Rating sort: only resources with real reviews are ordered by rating.
      CASE WHEN v_sort = 'rating' THEN (m.rating_count > 0) END DESC,
      CASE WHEN v_sort = 'rating' THEN m.rating_avg END DESC NULLS LAST,
      CASE WHEN v_sort = 'rating' THEN m.rating_count END DESC,
      m.published_at DESC,
      m.id) AS ord
    FROM matched m
  )
  SELECT (SELECT n FROM counted),
         COALESCE(jsonb_agg(public.scholar_resource_public_json(pg.id, v_user) - 'description'
                            ORDER BY pg.ord), '[]'::jsonb)
  INTO v_total, v_items
  FROM (SELECT * FROM page ORDER BY ord LIMIT v_limit OFFSET v_offset) pg;

  RETURN jsonb_build_object('items', v_items, 'total', COALESCE(v_total, 0), 'limit', v_limit, 'offset', v_offset);
END;
$$;

CREATE OR REPLACE FUNCTION public.list_marketplace_providers()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT CASE WHEN auth.uid() IS NULL THEN NULL ELSE COALESCE(jsonb_agg(x ORDER BY x->>'name'), '[]'::jsonb) END
  FROM (
    SELECT jsonb_build_object(
      'id', p.id, 'name', p.display_name, 'kind', p.kind, 'description', p.description,
      'logo_url', p.logo_url, 'verified', p.verified_at IS NOT NULL,
      'resource_count', (SELECT count(*) FROM public.marketplace_resources r
                         WHERE r.provider_id = p.id AND r.status = 'published')) AS x
    FROM public.resource_providers p
    WHERE p.status = 'approved'
      AND EXISTS (SELECT 1 FROM public.marketplace_resources r WHERE r.provider_id = p.id AND r.status = 'published')
  ) t;
$$;

CREATE OR REPLACE FUNCTION public.get_marketplace_resource(p_resource_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_json jsonb;
  v_order uuid;
  v_review jsonb;
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'Not authenticated' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.marketplace_resources r
    JOIN public.resource_providers p ON p.id = r.provider_id AND p.status = 'approved'
    WHERE r.id = p_resource_id AND r.status = 'published'
  ) THEN
    RAISE EXCEPTION 'Resource not found' USING ERRCODE = 'P0002';
  END IF;
  v_json := public.scholar_resource_public_json(p_resource_id, v_user);
  v_order := public.scholar_open_order_for(p_resource_id, v_user);
  SELECT jsonb_build_object('rating', rating, 'body', body, 'status', status, 'updated_at', updated_at)
    INTO v_review
  FROM public.resource_reviews WHERE resource_id = p_resource_id AND user_id = v_user;
  RETURN v_json || jsonb_build_object(
    'open_order', CASE WHEN v_order IS NULL THEN NULL ELSE (
      SELECT jsonb_build_object('id', o.id, 'status', o.status) FROM public.marketplace_orders o WHERE o.id = v_order) END,
    'my_review', v_review,
    'can_review', public.scholar_resource_access_state(p_resource_id, v_user) = 'active'
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.get_resource_reviews(p_resource_id uuid, p_limit int DEFAULT 20, p_offset int DEFAULT 0)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user uuid := auth.uid();
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'Not authenticated' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.marketplace_resources WHERE id = p_resource_id AND status = 'published') THEN
    RAISE EXCEPTION 'Resource not found' USING ERRCODE = 'P0002';
  END IF;
  RETURN COALESCE((
    SELECT jsonb_agg(x ORDER BY x->>'updated_at' DESC)
    FROM (
      SELECT jsonb_build_object(
        'rating', v.rating,
        'body', v.body,
        'reviewer', COALESCE(NULLIF(split_part(sp.display_name, ' ', 1), ''), 'Student'),
        'updated_at', v.updated_at,
        'is_mine', v.user_id = v_user) AS x
      FROM public.resource_reviews v
      LEFT JOIN public.student_profiles sp ON sp.user_id = v.user_id
      WHERE v.resource_id = p_resource_id AND v.status = 'visible'
      ORDER BY v.updated_at DESC
      LIMIT LEAST(GREATEST(COALESCE(p_limit, 20), 1), 50) OFFSET GREATEST(COALESCE(p_offset, 0), 0)
    ) t
  ), '[]'::jsonb);
END;
$$;

-- ============ FREE RESOURCES ============
CREATE OR REPLACE FUNCTION public.claim_free_resource(p_resource_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_res public.marketplace_resources;
  v_access public.resource_access;
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'Not authenticated' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_res FROM public.marketplace_resources WHERE id = p_resource_id AND status = 'published';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Resource not found' USING ERRCODE = 'P0002';
  END IF;
  SELECT * INTO v_access FROM public.resource_access
  WHERE user_id = v_user AND resource_id = p_resource_id FOR UPDATE;
  IF FOUND THEN
    IF v_access.revoke_reason = 'admin_revoked' THEN
      RAISE EXCEPTION 'Your access to this resource was removed' USING ERRCODE = '42501';
    END IF;
    IF public.scholar_resource_access_state(p_resource_id, v_user) = 'active' THEN
      RETURN jsonb_build_object('access', 'active', 'source', v_access.source);
    END IF;
  END IF;
  IF v_res.pricing <> 'free' THEN
    RAISE EXCEPTION 'This resource is not free' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.resource_access (user_id, resource_id, source)
  VALUES (v_user, p_resource_id, 'free_claim')
  ON CONFLICT (user_id, resource_id) DO UPDATE
    SET source = 'free_claim', order_id = NULL, granted_at = now(), expires_at = NULL,
        revoked_at = NULL, revoke_reason = NULL;
  RETURN jsonb_build_object('access', 'active', 'source', 'free_claim');
END;
$$;

-- ============ CART ============
CREATE OR REPLACE FUNCTION public.get_marketplace_cart()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_items jsonb;
  v_currency text;
  v_subtotal bigint;
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'Not authenticated' USING ERRCODE = '42501';
  END IF;
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
           'resource_id', r.id, 'title', r.title, 'category', r.category,
           'provider', p.display_name, 'price_minor', r.price_minor, 'currency', r.currency,
           'available', r.status = 'published' AND p.status = 'approved' AND r.pricing = 'paid'
                        AND public.scholar_resource_access_state(r.id, v_user) <> 'active'
                        AND public.scholar_open_order_for(r.id, v_user) IS NULL)
           ORDER BY ci.added_at), '[]'::jsonb),
         min(r.currency),
         COALESCE(sum(r.price_minor), 0)
    INTO v_items, v_currency, v_subtotal
  FROM public.marketplace_cart_items ci
  JOIN public.marketplace_resources r ON r.id = ci.resource_id
  JOIN public.resource_providers p ON p.id = r.provider_id
  WHERE ci.user_id = v_user;
  RETURN jsonb_build_object(
    'items', v_items,
    'currency', v_currency,
    'minor_unit', (SELECT minor_unit FROM public.marketplace_currencies WHERE code = v_currency),
    'subtotal_minor', v_subtotal,
    'discount_minor', 0,
    'total_minor', v_subtotal);
END;
$$;

CREATE OR REPLACE FUNCTION public.add_to_marketplace_cart(p_resource_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_res public.marketplace_resources;
  v_cart_currency text;
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'Not authenticated' USING ERRCODE = '42501';
  END IF;
  SELECT r.* INTO v_res FROM public.marketplace_resources r
  JOIN public.resource_providers p ON p.id = r.provider_id AND p.status = 'approved'
  WHERE r.id = p_resource_id AND r.status = 'published';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Resource not found' USING ERRCODE = 'P0002';
  END IF;
  IF v_res.pricing <> 'paid' THEN
    RAISE EXCEPTION 'Free resources don''t need a cart — use Get resource' USING ERRCODE = '22023';
  END IF;
  IF public.scholar_resource_access_state(p_resource_id, v_user) = 'active' THEN
    RAISE EXCEPTION 'You already have this resource' USING ERRCODE = '22023';
  END IF;
  IF public.scholar_open_order_for(p_resource_id, v_user) IS NOT NULL THEN
    RAISE EXCEPTION 'This resource is already in an order awaiting payment' USING ERRCODE = '22023';
  END IF;
  -- Serialize cart edits per student.
  PERFORM pg_advisory_xact_lock(hashtextextended('scholar_cart:' || v_user::text, 0));
  SELECT min(r.currency) INTO v_cart_currency
  FROM public.marketplace_cart_items ci JOIN public.marketplace_resources r ON r.id = ci.resource_id
  WHERE ci.user_id = v_user AND ci.resource_id <> p_resource_id;
  IF v_cart_currency IS NOT NULL AND v_cart_currency <> v_res.currency THEN
    RAISE EXCEPTION 'Your cart has % items. Check out or clear your cart before adding % items.',
      v_cart_currency, v_res.currency USING ERRCODE = '22023';
  END IF;
  IF (SELECT count(*) FROM public.marketplace_cart_items WHERE user_id = v_user) >= 50 THEN
    RAISE EXCEPTION 'Your cart is full' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.marketplace_cart_items (user_id, resource_id)
  VALUES (v_user, p_resource_id)
  ON CONFLICT (user_id, resource_id) DO NOTHING;
  RETURN public.get_marketplace_cart();
END;
$$;

CREATE OR REPLACE FUNCTION public.remove_from_marketplace_cart(p_resource_id uuid)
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
  DELETE FROM public.marketplace_cart_items WHERE user_id = v_user AND resource_id = p_resource_id;
  RETURN public.get_marketplace_cart();
END;
$$;

-- ============ CHECKOUT / ORDERS ============
CREATE OR REPLACE FUNCTION public.scholar_order_json(p_order_id uuid)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT jsonb_build_object(
    'id', o.id, 'status', o.status, 'currency', o.currency,
    'minor_unit', c.minor_unit,
    'subtotal_minor', o.subtotal_minor, 'discount_minor', o.discount_minor, 'total_minor', o.total_minor,
    'created_at', o.created_at, 'updated_at', o.updated_at,
    'paid_at', o.paid_at, 'cancelled_at', o.cancelled_at, 'refunded_at', o.refunded_at,
    'items', (SELECT COALESCE(jsonb_agg(jsonb_build_object(
                'resource_id', i.resource_id, 'title', i.title_at_purchase,
                'unit_price_minor', i.unit_price_minor, 'currency', i.currency, 'quantity', i.quantity)
                ORDER BY i.title_at_purchase), '[]'::jsonb)
              FROM public.marketplace_order_items i WHERE i.order_id = o.id))
  FROM public.marketplace_orders o
  JOIN public.marketplace_currencies c ON c.code = o.currency
  WHERE o.id = p_order_id;
$$;

CREATE OR REPLACE FUNCTION public.checkout_marketplace_cart()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_bad int;
  v_currencies int;
  v_currency text;
  v_subtotal bigint;
  v_order_id uuid;
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'Not authenticated' USING ERRCODE = '42501';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('scholar_cart:' || v_user::text, 0));
  IF NOT EXISTS (SELECT 1 FROM public.marketplace_cart_items WHERE user_id = v_user) THEN
    RAISE EXCEPTION 'Your cart is empty' USING ERRCODE = '22023';
  END IF;
  IF (SELECT count(*) FROM public.marketplace_orders
      WHERE user_id = v_user AND status IN ('unpaid', 'checkout_started', 'pending')) >= 10 THEN
    RAISE EXCEPTION 'You have too many orders awaiting payment. Cancel one first.' USING ERRCODE = '22023';
  END IF;

  SELECT count(*) INTO v_bad
  FROM public.marketplace_cart_items ci
  JOIN public.marketplace_resources r ON r.id = ci.resource_id
  JOIN public.resource_providers p ON p.id = r.provider_id
  WHERE ci.user_id = v_user
    AND NOT (r.status = 'published' AND p.status = 'approved' AND r.pricing = 'paid'
             AND public.scholar_resource_access_state(r.id, v_user) <> 'active'
             AND public.scholar_open_order_for(r.id, v_user) IS NULL);
  IF v_bad > 0 THEN
    RAISE EXCEPTION 'Some items in your cart are no longer available. Remove them and try again.' USING ERRCODE = '22023';
  END IF;

  -- Prices come from the catalog now, never from the client.
  SELECT count(DISTINCT r.currency), min(r.currency), sum(r.price_minor)
    INTO v_currencies, v_currency, v_subtotal
  FROM public.marketplace_cart_items ci
  JOIN public.marketplace_resources r ON r.id = ci.resource_id
  WHERE ci.user_id = v_user;
  IF v_currencies <> 1 THEN
    RAISE EXCEPTION 'All items in an order must use the same currency' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.marketplace_orders (user_id, status, currency, subtotal_minor, discount_minor, total_minor)
  VALUES (v_user, 'unpaid', v_currency, v_subtotal, 0, v_subtotal)
  RETURNING id INTO v_order_id;

  INSERT INTO public.marketplace_order_items (order_id, resource_id, title_at_purchase, unit_price_minor, currency, quantity)
  SELECT v_order_id, r.id, r.title, r.price_minor, r.currency, 1
  FROM public.marketplace_cart_items ci
  JOIN public.marketplace_resources r ON r.id = ci.resource_id
  WHERE ci.user_id = v_user;

  DELETE FROM public.marketplace_cart_items WHERE user_id = v_user;
  RETURN public.scholar_order_json(v_order_id);
END;
$$;

CREATE OR REPLACE FUNCTION public.get_my_marketplace_orders()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT CASE WHEN auth.uid() IS NULL THEN NULL ELSE COALESCE((
    SELECT jsonb_agg(public.scholar_order_json(o.id) ORDER BY o.created_at DESC)
    FROM public.marketplace_orders o WHERE o.user_id = auth.uid()
  ), '[]'::jsonb) END;
$$;

CREATE OR REPLACE FUNCTION public.get_my_marketplace_order(p_order_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Not authenticated' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.marketplace_orders WHERE id = p_order_id AND user_id = auth.uid()) THEN
    RAISE EXCEPTION 'Order not found' USING ERRCODE = 'P0002';
  END IF;
  RETURN public.scholar_order_json(p_order_id);
END;
$$;

CREATE OR REPLACE FUNCTION public.cancel_marketplace_order(p_order_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_status text;
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'Not authenticated' USING ERRCODE = '42501';
  END IF;
  SELECT status INTO v_status FROM public.marketplace_orders
  WHERE id = p_order_id AND user_id = v_user FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found' USING ERRCODE = 'P0002';
  END IF;
  IF v_status NOT IN ('unpaid', 'checkout_started') THEN
    RAISE EXCEPTION 'This order can no longer be cancelled (status: %)', v_status USING ERRCODE = '22023';
  END IF;
  UPDATE public.marketplace_orders SET status = 'cancelled', cancelled_at = now() WHERE id = p_order_id;
  RETURN public.scholar_order_json(p_order_id);
END;
$$;

-- ============ LIBRARY / DELIVERY ============
CREATE OR REPLACE FUNCTION public.get_my_library()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT CASE WHEN auth.uid() IS NULL THEN NULL ELSE COALESCE((
    SELECT jsonb_agg(jsonb_build_object(
      'resource_id', r.id,
      'title', r.title,
      'category', r.category,
      'format', r.format,
      'provider', p.display_name,
      'source', a.source,
      'granted_at', a.granted_at,
      'expires_at', a.expires_at,
      'purchased_at', o.paid_at,
      'paid_minor', (SELECT i.unit_price_minor FROM public.marketplace_order_items i
                     WHERE i.order_id = a.order_id AND i.resource_id = r.id),
      'currency', o.currency,
      'minor_unit', c.minor_unit,
      'status', CASE
        WHEN a.revoke_reason = 'refunded' THEN 'refunded'
        WHEN a.revoked_at IS NOT NULL THEN 'revoked'
        WHEN a.expires_at IS NOT NULL AND a.expires_at <= now() THEN 'expired'
        WHEN r.status <> 'published' OR p.status <> 'approved' THEN 'unavailable'
        ELSE 'active' END
    ) ORDER BY a.granted_at DESC)
    FROM public.resource_access a
    JOIN public.marketplace_resources r ON r.id = a.resource_id
    JOIN public.resource_providers p ON p.id = r.provider_id
    LEFT JOIN public.marketplace_orders o ON o.id = a.order_id
    LEFT JOIN public.marketplace_currencies c ON c.code = o.currency
    WHERE a.user_id = auth.uid()
  ), '[]'::jsonb) END;
$$;

-- Returns how to open a resource, after verifying: authenticated, exists,
-- published (approved provider), and free or active access. Free resources
-- are recorded as free_claim access on first open.
CREATE OR REPLACE FUNCTION public.open_marketplace_resource(p_resource_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_res public.marketplace_resources;
  v_state text;
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'Not authenticated' USING ERRCODE = '42501';
  END IF;
  SELECT r.* INTO v_res FROM public.marketplace_resources r
  JOIN public.resource_providers p ON p.id = r.provider_id AND p.status = 'approved'
  WHERE r.id = p_resource_id AND r.status = 'published';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Resource not available' USING ERRCODE = 'P0002';
  END IF;
  v_state := public.scholar_resource_access_state(p_resource_id, v_user);
  IF v_state <> 'active' THEN
    IF v_res.pricing = 'free' AND v_state <> 'revoked' THEN
      PERFORM public.claim_free_resource(p_resource_id);
    ELSE
      RAISE EXCEPTION 'You do not have access to this resource' USING ERRCODE = '42501';
    END IF;
  END IF;
  IF v_res.delivery = 'storage_file' THEN
    RETURN jsonb_build_object('delivery', 'storage_file', 'bucket', 'marketplace-resources',
                              'path', v_res.storage_path, 'expires_in', 300);
  END IF;
  RETURN jsonb_build_object('delivery', 'external_url', 'url', v_res.external_url);
END;
$$;

-- ============ REVIEWS ============
CREATE OR REPLACE FUNCTION public.upsert_resource_review(p_resource_id uuid, p_rating int, p_body text DEFAULT '')
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_body text := btrim(COALESCE(p_body, ''));
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'Not authenticated' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.marketplace_resources WHERE id = p_resource_id AND status = 'published') THEN
    RAISE EXCEPTION 'Resource not found' USING ERRCODE = 'P0002';
  END IF;
  IF public.scholar_resource_access_state(p_resource_id, v_user) <> 'active' THEN
    RAISE EXCEPTION 'You can only review resources you have access to' USING ERRCODE = '42501';
  END IF;
  -- Provider members cannot review their own providers' resources.
  IF EXISTS (SELECT 1 FROM public.resource_provider_members m
             JOIN public.marketplace_resources r ON r.provider_id = m.provider_id
             WHERE r.id = p_resource_id AND m.user_id = v_user) THEN
    RAISE EXCEPTION 'Providers cannot review their own resources' USING ERRCODE = '42501';
  END IF;
  IF p_rating IS NULL OR p_rating < 1 OR p_rating > 5 THEN
    RAISE EXCEPTION 'Rating must be between 1 and 5' USING ERRCODE = '22023';
  END IF;
  IF length(v_body) > 2000 THEN
    RAISE EXCEPTION 'Review is too long (2000 characters max)' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.resource_reviews (resource_id, user_id, rating, body)
  VALUES (p_resource_id, v_user, p_rating, v_body)
  ON CONFLICT (resource_id, user_id) DO UPDATE
    SET rating = EXCLUDED.rating, body = EXCLUDED.body, updated_at = now();
  RETURN jsonb_build_object('rating', p_rating, 'body', v_body);
END;
$$;

CREATE OR REPLACE FUNCTION public.delete_my_resource_review(p_resource_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Not authenticated' USING ERRCODE = '42501';
  END IF;
  DELETE FROM public.resource_reviews WHERE resource_id = p_resource_id AND user_id = auth.uid();
END;
$$;

-- ============ PROVIDER SUBMISSIONS ============
-- Members of an APPROVED provider (added by an administrator) may submit
-- resources. Submissions always start as pending_review; publication and the
-- rights review are administrator actions.
CREATE OR REPLACE FUNCTION public.submit_provider_resource(p_provider_id uuid, p_resource jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_id uuid;
  v_pricing text := COALESCE(p_resource->>'pricing', '');
  v_price bigint;
  v_stages text[];
  v_countries text[];
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'Not authenticated' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.resource_provider_members m
    JOIN public.resource_providers p ON p.id = m.provider_id AND p.status = 'approved'
    WHERE m.provider_id = p_provider_id AND m.user_id = v_user
  ) THEN
    RAISE EXCEPTION 'Only members of an approved provider can submit resources' USING ERRCODE = '42501';
  END IF;
  IF jsonb_typeof(p_resource) IS DISTINCT FROM 'object' THEN
    RAISE EXCEPTION 'Invalid resource' USING ERRCODE = '22023';
  END IF;
  IF (p_resource->>'distribution_permission_confirmed')::boolean IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'You must confirm you have permission to distribute this resource' USING ERRCODE = '22023';
  END IF;
  IF jsonb_typeof(p_resource->'stages') IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'Education stages are required' USING ERRCODE = '22023';
  END IF;
  v_stages := ARRAY(SELECT jsonb_array_elements_text(p_resource->'stages'));
  IF jsonb_typeof(p_resource->'country_codes') = 'array' THEN
    v_countries := ARRAY(SELECT jsonb_array_elements_text(p_resource->'country_codes'));
  END IF;
  v_price := CASE WHEN v_pricing = 'paid' THEN (p_resource->>'price_minor')::bigint ELSE 0 END;

  INSERT INTO public.marketplace_resources (
    provider_id, title, description, category, subject_id, stages, country_codes, author, language,
    format, details, cover_url, delivery, external_url, pricing, price_minor, currency,
    license_type, rights_holder, license_details, distribution_permission_confirmed,
    status, submitted_by)
  VALUES (
    p_provider_id,
    btrim(COALESCE(p_resource->>'title', '')),
    btrim(COALESCE(p_resource->>'description', '')),
    p_resource->>'category',
    NULLIF(p_resource->>'subject_id', '')::uuid,
    v_stages,
    v_countries,
    btrim(COALESCE(p_resource->>'author', '')),
    COALESCE(NULLIF(p_resource->>'language', ''), 'en'),
    p_resource->>'format',
    COALESCE(p_resource->'details', '{}'::jsonb),
    NULLIF(p_resource->>'cover_url', ''),
    COALESCE(p_resource->>'delivery', 'storage_file'),
    NULLIF(p_resource->>'external_url', ''),
    v_pricing,
    v_price,
    CASE WHEN v_pricing = 'paid' THEN upper(p_resource->>'currency') END,
    p_resource->>'license_type',
    btrim(COALESCE(p_resource->>'rights_holder', '')),
    btrim(COALESCE(p_resource->>'license_details', '')),
    true,
    'pending_review',   -- never published by a submission
    v_user)
  RETURNING id INTO v_id;
  RETURN jsonb_build_object('id', v_id, 'status', 'pending_review');
END;
$$;

CREATE OR REPLACE FUNCTION public.get_my_provider_submissions()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT CASE WHEN auth.uid() IS NULL THEN NULL ELSE COALESCE((
    SELECT jsonb_agg(jsonb_build_object(
      'id', r.id, 'provider', p.display_name, 'title', r.title, 'status', r.status,
      'review_note', r.review_note, 'updated_at', r.updated_at) ORDER BY r.updated_at DESC)
    FROM public.marketplace_resources r
    JOIN public.resource_providers p ON p.id = r.provider_id
    WHERE r.provider_id IN (SELECT m.provider_id FROM public.resource_provider_members m WHERE m.user_id = auth.uid())
  ), '[]'::jsonb) END;
$$;

CREATE OR REPLACE FUNCTION public.withdraw_provider_submission(p_resource_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Not authenticated' USING ERRCODE = '42501';
  END IF;
  UPDATE public.marketplace_resources r SET status = 'draft'
  WHERE r.id = p_resource_id AND r.status = 'pending_review'
    AND r.provider_id IN (SELECT m.provider_id FROM public.resource_provider_members m WHERE m.user_id = auth.uid());
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Submission not found or not pending review' USING ERRCODE = 'P0002';
  END IF;
  RETURN jsonb_build_object('id', p_resource_id, 'status', 'draft');
END;
$$;

-- ============ ADMINISTRATION (service_role only) ============
CREATE OR REPLACE FUNCTION public.admin_set_provider_status(p_provider_id uuid, p_status text, p_verified boolean, p_note text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF p_status NOT IN ('pending', 'approved', 'suspended', 'rejected') THEN
    RAISE EXCEPTION 'Unknown provider status' USING ERRCODE = '22023';
  END IF;
  UPDATE public.resource_providers
  SET status = p_status,
      verified_at = CASE WHEN p_status = 'approved' AND p_verified THEN COALESCE(verified_at, now()) ELSE NULL END,
      admin_note = COALESCE(p_note, admin_note),
      updated_at = now()
  WHERE id = p_provider_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Provider not found' USING ERRCODE = 'P0002';
  END IF;
  RETURN jsonb_build_object('id', p_provider_id, 'status', p_status, 'verified', p_status = 'approved' AND p_verified);
END;
$$;

-- decision: publish (records the rights review) | reject (back to draft) |
-- suspend | archive
CREATE OR REPLACE FUNCTION public.admin_review_resource(p_resource_id uuid, p_decision text, p_note text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_status text;
BEGIN
  SELECT status INTO v_status FROM public.marketplace_resources WHERE id = p_resource_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Resource not found' USING ERRCODE = 'P0002';
  END IF;
  IF p_decision = 'publish' THEN
    IF v_status NOT IN ('pending_review', 'suspended', 'draft') THEN
      RAISE EXCEPTION 'Cannot publish from status %', v_status USING ERRCODE = '22023';
    END IF;
    UPDATE public.marketplace_resources
    SET status = 'published', rights_reviewed_at = COALESCE(rights_reviewed_at, now()), review_note = p_note
    WHERE id = p_resource_id;
  ELSIF p_decision = 'reject' THEN
    UPDATE public.marketplace_resources SET status = 'draft', review_note = p_note WHERE id = p_resource_id;
  ELSIF p_decision = 'suspend' THEN
    UPDATE public.marketplace_resources SET status = 'suspended', review_note = p_note WHERE id = p_resource_id;
  ELSIF p_decision = 'archive' THEN
    UPDATE public.marketplace_resources SET status = 'archived', review_note = p_note WHERE id = p_resource_id;
  ELSE
    RAISE EXCEPTION 'Unknown decision' USING ERRCODE = '22023';
  END IF;
  RETURN jsonb_build_object('id', p_resource_id,
    'status', (SELECT status FROM public.marketplace_resources WHERE id = p_resource_id));
END;
$$;

-- Called by the payment provider integration (server/webhook) with VERIFIED
-- provider data. Transitions are validated; `paid` requires the confirmed
-- amount and currency to equal the order total, and grants purchase access;
-- `refunded` revokes it. Idempotent for repeated webhook deliveries.
CREATE OR REPLACE FUNCTION public.record_marketplace_payment_event(
  p_order_id uuid,
  p_event text,
  p_provider text,
  p_reference text,
  p_amount_minor bigint DEFAULT NULL,
  p_currency text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_order public.marketplace_orders;
  v_allowed text[];
BEGIN
  IF p_event NOT IN ('checkout_started', 'pending', 'paid', 'failed', 'cancelled', 'refunded') THEN
    RAISE EXCEPTION 'Unknown payment event' USING ERRCODE = '22023';
  END IF;
  IF COALESCE(btrim(p_provider), '') = '' THEN
    RAISE EXCEPTION 'Payment provider is required' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO v_order FROM public.marketplace_orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found' USING ERRCODE = 'P0002';
  END IF;
  IF v_order.payment_reference IS NOT NULL AND p_reference IS DISTINCT FROM v_order.payment_reference THEN
    RAISE EXCEPTION 'Payment reference does not match this order' USING ERRCODE = '22023';
  END IF;

  -- Rejections raise (the webhook layer logs them and answers non-2xx);
  -- only applied events are recorded below. Idempotent redelivery:
  IF v_order.status = p_event THEN
    RETURN public.scholar_order_json(p_order_id);
  END IF;

  v_allowed := CASE p_event
    WHEN 'checkout_started' THEN ARRAY['unpaid', 'failed']
    WHEN 'pending'          THEN ARRAY['unpaid', 'checkout_started']
    WHEN 'paid'             THEN ARRAY['unpaid', 'checkout_started', 'pending', 'failed', 'cancelled']
    WHEN 'failed'           THEN ARRAY['unpaid', 'checkout_started', 'pending']
    WHEN 'cancelled'        THEN ARRAY['unpaid', 'checkout_started', 'pending']
    WHEN 'refunded'         THEN ARRAY['paid']
  END;
  IF NOT (v_order.status = ANY (v_allowed)) THEN
    RAISE EXCEPTION 'Invalid payment transition % → %', v_order.status, p_event USING ERRCODE = '22023';
  END IF;

  IF p_event IN ('paid', 'refunded')
     AND (p_amount_minor IS DISTINCT FROM v_order.total_minor OR upper(p_currency) IS DISTINCT FROM v_order.currency) THEN
    RAISE EXCEPTION 'Confirmed amount does not match the order total' USING ERRCODE = '22023';
  END IF;

  UPDATE public.marketplace_orders
  SET status = p_event,
      payment_provider = COALESCE(payment_provider, p_provider),
      payment_reference = COALESCE(payment_reference, p_reference),
      paid_at = CASE WHEN p_event = 'paid' THEN now() ELSE paid_at END,
      cancelled_at = CASE WHEN p_event = 'cancelled' THEN now() ELSE cancelled_at END,
      refunded_at = CASE WHEN p_event = 'refunded' THEN now() ELSE refunded_at END
  WHERE id = p_order_id;

  IF p_event = 'paid' AND v_order.user_id IS NOT NULL THEN
    INSERT INTO public.resource_access AS ra (user_id, resource_id, source, order_id)
    SELECT v_order.user_id, i.resource_id, 'purchase', p_order_id
    FROM public.marketplace_order_items i WHERE i.order_id = p_order_id
    ON CONFLICT (user_id, resource_id) DO UPDATE
      SET source = 'purchase', order_id = EXCLUDED.order_id, granted_at = now(), expires_at = NULL,
          revoked_at = NULL, revoke_reason = NULL
      -- Never replace an active purchase from another order.
      WHERE ra.revoked_at IS NOT NULL OR ra.source <> 'purchase';
  ELSIF p_event = 'refunded' THEN
    UPDATE public.resource_access
    SET revoked_at = now(), revoke_reason = 'refunded'
    WHERE order_id = p_order_id AND revoked_at IS NULL;
  END IF;

  INSERT INTO public.marketplace_payment_events (order_id, event, provider, reference, amount_minor, currency, outcome)
  VALUES (p_order_id, p_event, p_provider, p_reference, p_amount_minor, p_currency, 'applied');
  RETURN public.scholar_order_json(p_order_id);
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_revoke_resource_access(p_user_id uuid, p_resource_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  UPDATE public.resource_access SET revoked_at = now(), revoke_reason = 'admin_revoked'
  WHERE user_id = p_user_id AND resource_id = p_resource_id AND revoked_at IS NULL;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_set_review_status(p_review_id uuid, p_status text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF p_status NOT IN ('visible', 'hidden') THEN
    RAISE EXCEPTION 'Unknown review status' USING ERRCODE = '22023';
  END IF;
  UPDATE public.resource_reviews SET status = p_status WHERE id = p_review_id;
END;
$$;

-- ============ STORAGE ============
DO $$
BEGIN
  IF to_regclass('storage.buckets') IS NOT NULL THEN
    INSERT INTO storage.buckets (id, name, public)
    VALUES ('marketplace-resources', 'marketplace-resources', false)
    ON CONFLICT (id) DO UPDATE SET public = false;

    EXECUTE 'DROP POLICY IF EXISTS scholar_marketplace_read ON storage.objects';
    EXECUTE $p$
      CREATE POLICY scholar_marketplace_read ON storage.objects
        FOR SELECT TO authenticated
        USING (bucket_id = 'marketplace-resources' AND public.scholar_can_read_resource_object(name))
    $p$;
    -- No INSERT/UPDATE/DELETE policies for this bucket: only the service role
    -- (which bypasses RLS) uploads or replaces resource files.
  END IF;
END $$;

-- ============ FUNCTION PRIVILEGES ============
DO $$
DECLARE
  f text;
BEGIN
  -- Internal helpers and triggers: nobody calls them directly.
  FOREACH f IN ARRAY ARRAY[
    'public.scholar_validate_resource()',
    'public.scholar_order_items_immutable()',
    'public.scholar_orders_guard()',
    'public.scholar_resource_access_state(uuid, uuid)',
    'public.scholar_resource_public_json(uuid, uuid)',
    'public.scholar_open_order_for(uuid, uuid)',
    'public.scholar_order_json(uuid)'
  ]
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f);
  END LOOP;

  -- Storage policy predicate: evaluated as the requesting student.
  EXECUTE 'REVOKE ALL ON FUNCTION public.scholar_can_read_resource_object(text) FROM PUBLIC, anon, authenticated';
  EXECUTE 'GRANT EXECUTE ON FUNCTION public.scholar_can_read_resource_object(text) TO authenticated';

  FOREACH f IN ARRAY ARRAY[
    'public.search_marketplace(text, text, uuid, text, text, uuid, text, int, int)',
    'public.list_marketplace_providers()',
    'public.get_marketplace_resource(uuid)',
    'public.get_resource_reviews(uuid, int, int)',
    'public.claim_free_resource(uuid)',
    'public.get_marketplace_cart()',
    'public.add_to_marketplace_cart(uuid)',
    'public.remove_from_marketplace_cart(uuid)',
    'public.checkout_marketplace_cart()',
    'public.get_my_marketplace_orders()',
    'public.get_my_marketplace_order(uuid)',
    'public.cancel_marketplace_order(uuid)',
    'public.get_my_library()',
    'public.open_marketplace_resource(uuid)',
    'public.upsert_resource_review(uuid, int, text)',
    'public.delete_my_resource_review(uuid)',
    'public.submit_provider_resource(uuid, jsonb)',
    'public.get_my_provider_submissions()',
    'public.withdraw_provider_submission(uuid)'
  ]
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', f);
  END LOOP;

  FOREACH f IN ARRAY ARRAY[
    'public.admin_set_provider_status(uuid, text, boolean, text)',
    'public.admin_review_resource(uuid, text, text)',
    'public.record_marketplace_payment_event(uuid, text, text, text, bigint, text)',
    'public.admin_revoke_resource_access(uuid, uuid)',
    'public.admin_set_review_status(uuid, text)'
  ]
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f);
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f);
    END IF;
  END LOOP;
END $$;

NOTIFY pgrst, 'reload schema';

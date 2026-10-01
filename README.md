# Scholer-apk

[![Open in Bolt](https://bolt.new/static/open-in-bolt.svg)](https://bolt.new/~/sb1-8ntfdmeh)

## Development

```bash
npm install
npm run dev
```

Environment (`.env`, not committed):

```
EXPO_PUBLIC_SUPABASE_URL=https://<project>.supabase.co
EXPO_PUBLIC_SUPABASE_ANON_KEY=<anon key>
# SCHOLAR Pro (Phase 4) — RevenueCat PUBLIC platform SDK keys only
EXPO_PUBLIC_REVENUECAT_IOS_API_KEY=appl_...
EXPO_PUBLIC_REVENUECAT_ANDROID_API_KEY=goog_...
# Shown on the paywall when set (required by the stores)
EXPO_PUBLIC_TERMS_URL=https://...
EXPO_PUBLIC_PRIVACY_URL=https://...
```

Never put a RevenueCat secret key (`sk_...`), App Store Connect key, Google
service-account JSON or Supabase service-role key in `.env` / the app.

Launch status, fixes and the external setup still required are tracked in
[`docs/LAUNCH_READINESS.md`](docs/LAUNCH_READINESS.md). The dev seeds in
`supabase/seed/` refuse to run unless `SET scholar.allow_demo_seed = 'on';`
is issued first — never in production.

### Database

Apply the migrations in `supabase/migrations` in filename order. Phase 2
(`*_phase2_auth_security.sql`, `*_phase2_question_bank_seed.sql`) adds
Supabase Auth–based profiles, Row Level Security and server-side scoring.

**If Compete, Resources, Opportunities or Profile say "SCHOLAR's database is
not fully set up"**, the connected Supabase project is missing migrations
(Phase 3+ functions such as `get_leaderboard` / `search_marketplace` don't
exist there). Apply them all, in order — every migration is safe to re-run:

- Supabase CLI: `supabase link --project-ref <ref>` then `supabase db push`, or
- SQL Editor: `npm run db:bundle`, then paste
  `supabase/.generated/scholar_all_migrations.sql` into Supabase → SQL Editor → Run.

Assessment content lives in `content/question-bank.json`. After editing it,
run `npm run generate:questions` to regenerate the seed migration.

### Tests

```bash
npm test            # unit tests + database/security tests (PGlite, no services needed)
npm run test:e2e    # builds the web app and drives it in Chromium (needs Playwright's Chromium)
```

### Competition seasons (Phase 3)

Seasons, rounds and opportunities are configuration created by an
administrator (service role / SQL editor): insert rows into
`competition_seasons`, `competition_rounds` and `opportunities` with
`status = 'published'` / `'open'`. When a season or round has ended, run
`select finalize_competition_season('<id>')` or
`select finalize_competition_round('<id>')` as the service role to fix final
ranks and qualifications. `supabase/seed/dev_competition_season.sql` creates
an example season marked DEMO for development only.


## PHASE 4 — SCHOLAR PRO

### Architecture

```
RevenueCat SDK (react-native-purchases ~10.10.2, native iOS/Android only)
   ↓  CustomerInfo (App User ID = Supabase auth.users.id)
lib/subscription/adapter.native.ts   ← the only file that imports the SDK
   ↓
lib/subscription/service.ts          ← identity switching, purchase/restore, offline rules
   ↓
lib/subscription/model.ts            ← CustomerInfo → state; entitlement "scholar_pro"
   ↓
lib/subscription/SubscriptionProvider.tsx → useSubscription() { state, isPro, … }
   ↓
app/pro.tsx (paywall) · components/ProStatusCard.tsx · app/insights.tsx (Pro feature)
```

- **Entitlement:** `scholar_pro` (the only one). Pro = an active, unexpired,
  not-verification-failed `scholar_pro` entitlement in CustomerInfo that was
  confirmed to belong to the signed-in student.
- **State:** `signed_out | loading | unavailable | error | free | pro`, plus an
  operation (`idle | purchasing | restoring`). Only `pro` unlocks features;
  loading, errors and unavailability fail closed.
- **Web** (`adapter.ts`): never loads the SDK; reports purchases as
  unavailable. **Expo Go**: reported as unavailable (the SDK would otherwise
  fall back to a browser/test mode). Only `appl_` (iOS) and `goog_` (Android)
  keys are accepted — Test Store (`test_`), Web Billing (`rcb_`) and secret
  keys are rejected, so no simulated store can stand in for real purchases.
- **Trusted entitlements:** configured with
  `entitlementVerificationMode: INFORMATIONAL`; a `FAILED` verification keeps
  Pro locked.

### Identity (Supabase ↔ RevenueCat)

- First sign-in on a device: `Purchases.configure({ appUserID: user.id })`
  (never anonymous). Later sign-ins: `Purchases.logIn(user.id)`. Sign-out:
  `Purchases.logOut()`.
- On any identity change the previous student's state is cleared
  synchronously, in-flight results are discarded, and state is only derived
  after `Purchases.getAppUserID()` equals the signed-in user's id.
- RevenueCat dashboard → Project settings → **Restore behavior: "Keep with
  original App User ID"** (recommended). Otherwise a shared Apple ID / Google
  account could move a subscription from student A to student B on restore.

### Products / packages

Configure in RevenueCat (prices come from the stores and are shown verbatim
via `product.priceString` — nothing is hardcoded or converted):

| RevenueCat | Value |
|---|---|
| Entitlement | `scholar_pro` |
| Current offering | contains the **Monthly** (`$rc_monthly`) and **Annual** (`$rc_annual`) packages |
| Products (suggested ids) | `scholar_pro_monthly`, `scholar_pro_annual` — auto-renewable, same subscription group (iOS) / base plans (Android) |

If the current offering has neither package, the paywall says no plans are
available.

### Free vs Pro

| Feature | Free | Pro |
|---|---|---|
| Study sessions, Prove It | ✓ | ✓ |
| Scholar Score, Academic Record | ✓ | ✓ |
| Leaderboards, seasons, rounds, qualification | ✓ | ✓ (identical — Pro gives no advantage) |
| Achievements, Opportunities, friends, challenges | ✓ | ✓ |
| Study Insights: 8-week study time, focus habits | — | ✓ |
| Best time to study (score by time of day) | — | ✓ |
| Subject mastery trends | — | ✓ |
| Weak-topic study plan (rule-based) | — | ✓ |

Pro features are computed on the device from the student's own records
(`lib/insights.ts`), read-only. The Pro gate is a product gate, not a data
boundary: the underlying data is the student's own and already readable.
The Scholar Score, rankings, qualification, round grading and achievements
are server-computed and cannot read subscription state (tested).

### Database

`20260928120000_phase4_pro_entitlement_guard.sql`: no subscription table is
created (RevenueCat is the source of truth). The legacy
`student_profiles.is_pro` column is pinned to `false` by a CHECK constraint
and documented as deprecated; the legacy `app_settings.is_pro` key is removed.

### Offline behaviour

The RevenueCat SDK caches CustomerInfo per App User ID on the device. If a
refresh fails, SCHOLAR keeps only the state last confirmed for the same
student in this app session and re-checks its expiration date; it never turns
Free into Pro and never reports a purchase that was not confirmed. The
entitlement is re-checked on app foreground and via SDK update listeners.

### Local development / native builds

Purchases need a **development build or store build** (not Expo Go, not web):

```bash
npx expo prebuild            # after setting ios.bundleIdentifier / android.package
npx expo run:ios --device    # or: npx expo run:android
# or EAS: eas build --profile development (add expo-dev-client for a dev client)
```

No config plugin is required (autolinking). Android: Billing permission is
added by the SDK. iOS: enable the In-App Purchase capability.

### Native test checklist (manual — sandbox)

1. Sign in. 2. Open the Pro paywall (Profile → SCHOLAR PRO). 3. Monthly shows
the store-localized price. 4. Annual shows the store-localized price.
5. Purchase with a sandbox/licence-test account. 6. Status becomes Active and
Study Insights unlocks. 7. Close and reopen the app. 8. Pro persists.
9. Restore Purchases → "Purchases restored". 10. Sign out. 11. Sign in as
another student. 12. Status is Free; Insights locked (no leak). 13. Cancel /
let the sandbox subscription expire. 14. Status returns to Free after expiry
(foreground the app). Also: cancel the store sheet → "Purchase cancelled";
airplane mode → network message, no Pro; Ask to Buy / pending → "pending".

### Web limitations

Browsers cannot make App Store / Google Play purchases, and the web build
does not query RevenueCat, so a subscriber sees "Not available here" on the
web (never "Free" or "Active"). Showing Pro on the web would need
RevenueCat's REST API from a server (secret key) or a webhook-synced table —
not implemented.

### Store configuration checklist (external)

- [ ] `app.json`: set `ios.bundleIdentifier` and `android.package` (currently
      missing) and a real URL `scheme` (currently `myapp`).
- [ ] App Store Connect: paid apps agreement, subscription group, monthly and
      annual auto-renewable products, localized prices, review screenshot.
- [ ] Google Play Console: subscription products with base plans, licence
      testers, app uploaded to a test track.
- [ ] RevenueCat: project, iOS app (App Store Connect in-app purchase key) and
      Android app (Google service-account credentials), entitlement
      `scholar_pro`, products attached, current offering with `$rc_monthly`
      and `$rc_annual`, restore behavior, public SDK keys → `.env` / EAS env.
- [ ] Terms of Use (EULA) and Privacy Policy URLs → `EXPO_PUBLIC_TERMS_URL`,
      `EXPO_PUBLIC_PRIVACY_URL`, and in store listings.
- [ ] Account deletion: not implemented in-app yet (App Store requirement);
      deleting a SCHOLAR account does not cancel a store subscription —
      the student must cancel in store settings (state this in the flow).

### Implemented / requires external configuration / not implemented

- **Implemented:** SDK integration, identity sync, entitlement state, paywall
  with localized packages, purchase, restore, manage-subscription link,
  Profile status, locked/unlocked Study Insights, DB guard, tests.
- **Requires external configuration:** everything in the store checklist;
  running the native checklist on devices.
- **Not implemented:** server-side entitlement sync (webhook), Pro on web,
  in-app account deletion, promotional offers/trials UI.

## PHASE 5 — SCHOLAR MARKETPLACE

Study resources (textbooks, past papers, study guides, revision notes,
question banks, courses, practice materials) from approved providers.
**Money never buys competitive advantage:** purchases give access to learning
material only. No marketplace function reads or writes study sessions, stats,
mastery, streaks, leaderboards, competition entries, qualifications or
achievements, and no academic function reads marketplace tables — both are
asserted by `tests/db/marketplace.test.mjs` (including a snapshot of every
academic table before/after a full buy → review → refund → re-buy cycle).

### Architecture

```
Resources tab (app/(tabs)/resources.tsx) ─┐   resource/[id] · cart · orders · library
lib/marketplace.ts (pure: money, totals, actions, labels)
lib/marketplaceApi.ts ── supabase.rpc(...) ── SECURITY DEFINER functions (search_path = '', auth.uid())
                      └─ supabase.storage.createSignedUrl ── private bucket + RLS policy
supabase/migrations/20260929120000_phase5_marketplace.sql
```

### Resource model (`marketplace_resources`)

title, description, category (`textbook | past_paper | study_guide |
revision_notes | question_bank | course | practice | other`), `subject_id` →
existing `subjects`, `stages` ⊆ existing SCHOLAR stages (`primary, junior,
high_school, university, masters, doctoral`), optional ISO `country_codes`,
author, language, format, `details` (jsonb), https cover, pricing
(`free` → price 0 and no currency; `paid` → price > 0 in integer **minor
units** + currency from `marketplace_currencies`), rights metadata
(`license_type`, `rights_holder`, `license_details`, provider's
`distribution_permission_confirmed`, admin `rights_reviewed_at`), lifecycle
`draft → pending_review → published → suspended | archived`, private delivery
(`storage_path` in the private bucket or an https `external_url`), `is_demo`.
Constraints reject missing/short title or description, unknown category or
stage, invalid subject/currency, negative prices, http URLs and path
traversal. A trigger refuses publication unless the provider is approved, the
rights attestation and admin rights review exist, and the file/link is set.
SCHOLAR does not verify copyright automatically.

### Provider model

`resource_providers` (display name, description, kind, logo, website, status
`pending | approved | suspended | rejected`, `verified_at`, private contact
and admin note). "Verified" is shown only when an administrator set
`verified_at`. `resource_provider_members` (admin-managed) lets members of an
approved provider call `submit_provider_resource` — submissions are always
`pending_review`, never published. There is no provider or admin UI.

### Catalog

`search_marketplace(query, category, subject, stage, pricing, provider, sort,
limit, offset)`: server-side filtering, full-text (`tsvector`, GIN) plus title
substring search, pagination (max 50), sorts `relevance | newest | price_asc |
price_desc | rating`. Price sorts put free first, then group by currency (no
FX conversion). Rating sort orders only resources with real reviews by rating;
unrated resources follow by newest. Responses contain only public fields —
no user ids, emails, file paths, external URLs, payment data or admin fields.
Partial indexes on published rows: published_at, category, subject, stages
(GIN), search vector (GIN); provider index; unique storage_path.

### Cart, orders and payment boundary

- **Cart** (`marketplace_cart_items`): one copy per resource (primary key),
  paid resources only, one currency per cart (mixing is refused), not for
  resources already owned or in an open order. Chosen over one-click purchase
  so a student can buy several resources in one payment.
- **Checkout** (`checkout_marketplace_cart`) prices items from the catalog on
  the server, snapshots `title_at_purchase` and `unit_price_minor` into
  `marketplace_order_items` (immutable by trigger) and creates an **unpaid**
  order (`subtotal`, `discount` = 0, `total`; amounts immutable by trigger).
- **States:** `unpaid → checkout_started → pending → paid | failed |
  cancelled`, `paid → refunded`. Students may only cancel `unpaid` /
  `checkout_started` orders. Everything else is
  `record_marketplace_payment_event(order, event, provider, reference, amount,
  currency)` — **service role only**, validated transitions, idempotent
  redelivery, reference pinning, and `paid`/`refunded` require the confirmed
  amount and currency to equal the order total. `paid` creates `purchase`
  access; `refunded` revokes it. Rejections raise (the webhook layer must log
  them and respond non-2xx); applied events are logged in
  `marketplace_payment_events`.
- **No payment provider is connected.** The app never starts a payment and
  shows orders as "Awaiting payment — you have not been charged".
  "Purchase confirmed — your resource is now in My Library." appears only
  when the server reports `paid`.

Why no provider: Apple (App Review 3.1.1) and Google Play require their own
in-app purchase systems for digital content consumed in the app, with
limited, region-specific exceptions for external links. Arbitrary provider
prices don't map to RevenueCat/StoreKit products without a product per
resource or price tier, and SCHOLAR Pro's RevenueCat entitlement must not be
reused for resources. The choice (store IAP consumables per price tier, or a
web checkout such as Stripe/Paystack/Flutterwave where store rules allow) is a
business/legal decision. Whichever is chosen, its server integration must
create the provider session, call `record_marketplace_payment_event` with
verified webhook data, and never trust the client.

### Access, library and delivery

`resource_access` (unique per student/resource): `source` =
`free_claim | purchase | admin_grant` (free access is recorded but never
counts as a purchase), `order_id` for purchases, `expires_at`,
`revoked_at` + `revoke_reason` (`refunded | admin_revoked`).
`open_marketplace_resource` verifies: signed in → resource exists →
published by an approved provider → free (not admin-revoked) or active access.
Then it returns the private storage path (or the external link). The client
asks Storage for a **5-minute signed URL**; Storage re-checks the same rule
through the RLS policy `scholar_marketplace_read` on `storage.objects` for
the private bucket `marketplace-resources`. There are no client
upload/update/delete policies. Suspended/archived resources, expired,
refunded and revoked access all stop delivery. `get_my_library` lists access
with status `active | expired | refunded | revoked | unavailable`.
A signed URL can be used by anyone holding it until it expires (standard
Supabase behaviour).

### Reviews

Only students with active access can rate (1–5) and review (≤ 2000 chars);
one review per student per resource (editing replaces it); students can
delete only their own; provider members cannot review their providers'
resources; admins can hide reviews. Ratings show "No reviews yet" when there
are none. The public reviewer label is the student's first name.

### SCHOLAR Pro relationship

None. Pro (RevenueCat `scholar_pro`, Phase 4) grants no resources and no
discounts; marketplace ownership does not grant Pro. The database has no Pro
state, and the marketplace functions contain no subscription logic (tested).

### Administration (service role / SQL editor)

```sql
-- provider
INSERT INTO resource_providers (display_name, description, kind, contact_email)
VALUES ('Example Press', '…', 'publisher', 'ops@example.org') RETURNING id;
SELECT admin_set_provider_status('<provider>', 'approved', true /* verified */, 'KYC done');
INSERT INTO resource_provider_members (provider_id, user_id, role) VALUES ('<provider>', '<auth user>', 'owner');
-- resource (or a member submits via submit_provider_resource → pending_review)
--   upload the file with the service role to bucket marketplace-resources, set storage_path
SELECT admin_review_resource('<resource>', 'publish', 'rights checked');  -- or reject | suspend | archive
-- payments (from the payment webhook, never the client)
SELECT record_marketplace_payment_event('<order>', 'paid', 'paystack', '<provider ref>', 150000, 'NGN');
SELECT record_marketplace_payment_event('<order>', 'refunded', 'paystack', '<provider ref>', 150000, 'NGN');
SELECT admin_revoke_resource_access('<user>', '<resource>');
SELECT admin_set_review_status('<review>', 'hidden');
```

`supabase/seed/dev_marketplace.sql` adds a DEMO provider and three
`[DEMO] …` resources (external placeholder links, no reviews or orders) for
development only.

### Tests

- Unit (`tests/unit/marketplace.test.mjs`): money formatting, currency
  validation, cart duplicate/currency rules, cart and historical order totals,
  free/paid/in-cart/awaiting-payment/refunded actions, Pro not granting
  access, paid-only confirmation, review validation, rating labels.
- Database (`tests/db/marketplace.test.mjs`, 17 tests): visibility,
  search/filters/sort/pagination, validation, publish/verify attempts,
  provider submissions, free claims, cart, checkout, self-payment/self-grant
  attempts, cross-student orders, payment boundary, Storage object access by
  owner vs others, historical prices, reviews, suspended/expired/refunded/
  revoked access, academic isolation, Pro independence, definer-function
  hardening. Mutation checks: weakening the order/access/Storage/review/
  catalog protections made 10 tests fail; a hidden score-reward trigger made
  the isolation test fail.
- Browser (`npm run test:e2e`): catalog, search, filters, free flow with
  signed-URL delivery, paid flow to "Awaiting payment", client self-pay/
  self-grant/sign attempts, the payment boundary simulated by the service
  role (clearly labelled), confirmation and library, review, unchanged
  academic data, and student B blocked from A's orders and files by id, path,
  public URL and A's signed token.

### Native / payment testing (manual — not run)

No payment provider exists, so no payment test has been executed. Once one is
integrated: browse → detail → add to cart → checkout → complete a sandbox
payment → webhook marks the order PAID → resource in My Library → open it →
sign out → sign in as another student → no leak → refund → access shows
Refunded and the file no longer opens. Also check file opening on iOS and
Android (signed URLs open in the system browser).

### Implemented / external configuration / manual testing / not implemented

- **Implemented:** schema, RLS, Storage policy, catalog/search, detail,
  cart, checkout, orders, payment-event boundary, access, library, delivery,
  reviews, provider submissions (database/RPC), admin functions, tests.
- **External configuration required:** choosing and integrating a payment
  method (store IAP or permitted web checkout) with a webhook calling
  `record_marketplace_payment_event`; creating providers and uploading files
  with the service role; content/rights review process; terms of sale and
  refund policy.
- **Manual testing required:** real payments, refunds and native file
  opening.
- **Not implemented:** payment provider integration, provider/admin UI,
  file-upload workflow for providers, Pro marketplace benefits, discounts,
  taxes/VAT, payouts to providers, receipts/invoices, review moderation
  tooling, downloadable offline copies.

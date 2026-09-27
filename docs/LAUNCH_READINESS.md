# SCHOLAR — Launch Readiness

Branch `claude/scholar-launch-readiness`, based on Phase 5 (`f2e0d30`).
Repository: `Mah-ux-dotcom/Scholer-apk`. Expo SDK 54, React Native 0.81.4
(New Architecture), Expo Router 6, Supabase JS 2, react-native-purchases 10.10.x.

Verdict: **code-ready for native / store testing. Not yet submittable**, because
the external items in section C (icon art, legal URLs, store/RevenueCat setup,
applying the migrations to production) are still to be done by the team.

---

## A. COMPLETED (verified in this repository)

Verified by automated tests on every run (see "Test results" below):

- **Academic engine (Phase 1–2):**
  - Study modes: Pomodoro, Deep Focus, Exam Sprint, Custom.
  - Prove It, with server-side question selection, option randomisation and grading. Answer keys are never sent to the client, and the bundle is checked.
  - Server-validated session duration.
  - 30/70 session score, Scholar Score (performance × evidence), streak and academic record.
- **Authentication and isolation:**
  - Sign-up, sign-in, sign-out, wrong password, persisted and expired/revoked sessions, protected routes.
  - Student A cannot read or modify B's sessions, assessments, scores, record, orders, resource access, files or Pro state (RLS and direct API attacks tested).
  - Switching accounts leaves no stale data.
- **Competition (Phase 3):**
  - Leaderboards, seasons, rounds with server grading, qualification, achievements, opportunities, friends and challenges.
  - No client write path exists to scores, rank, streak, qualification, achievements or competition entries.
  - A field smaller than a season's cutoff shows "forming", never a fake Top-N.
- **SCHOLAR Pro (Phase 4):**
  - RevenueCat is the only source of truth, with the `scholar_pro` entitlement and monthly/annual packages at store-localized prices.
  - The RevenueCat App User ID is the Supabase user id: configure/logIn on sign-in, logOut on sign-out.
  - A→B and B→A no-leak, the mid-switch race, expiry, missing entitlement, network failure, restore, and unavailable/web states are all covered by unit tests. All of them fail closed.
  - Only `appl_`/`goog_` public keys are accepted.
  - Web never loads the SDK (checked in the bundle).
  - The legacy `is_pro` column is pinned to `false`.
- **Marketplace (Phase 5):**
  - Free resources work.
  - Paid resources stay "Awaiting payment" until a service-role payment confirmation.
  - Prices come from the server and historical prices are immutable.
  - Clients cannot mark orders paid or grant access.
  - Files sit in a private bucket and are served through 5-minute signed URLs behind an RLS policy.
  - Reviews require access.
- **Isolation:** marketplace functions and academic functions share no tables, and purchases/refunds leave every academic table and the leaderboard byte-identical (tested). Pro state does not exist in the database, so it cannot influence ranking.
- **Security audit:**
  - Every SECURITY DEFINER function has `search_path = ''`.
  - No client-callable function takes a user id, status, amount or verification flag.
  - Admin and payment functions are service-role only.
  - No secrets exist in the source or git history, and no `.env` was ever committed.
  - The client bundles contain only public values: the Supabase URL and anon key, plus RevenueCat public keys.
- **Native bundling:** `expo export --platform ios --platform android` succeeds, and both bundles include the native RevenueCat module.

## B. FIXED in this pass

| # | Issue | Fix |
|---|---|---|
| 1 | **No account deletion** (App Store 5.1.1(v), Google Play policy) | Migration `20260930120000_launch_readiness.sql`: `delete_my_account('DELETE')`, a SECURITY DEFINER function that uses `auth.uid()` and takes no user id. All student data cascades; marketplace orders are kept anonymised (`user_id` NULL) for accounting. Profile → *Delete account*: explains what is deleted, warns that store subscriptions are not cancelled (with a Manage subscription link for Pro users) and requires typing DELETE. Tested in the database (only the caller is deleted, other students untouched, mutation-checked) and the browser. |
| 2 | **Legacy demo opportunities visible in production**: the original database's `is_demo` rows were `open`, and new rows defaulted to `is_demo = true` | Same migration: `is_demo` now defaults to `false`; existing demo rows are set to `draft` (hidden, not deleted). Tested and mutation-checked. |
| 3 | **Dev seed files could be run by accident**; the Phase 3 dev seed also failed (untyped `NULL`) | Both files in `supabase/seed/` refuse to run unless `SET scholar.allow_demo_seed = 'on'` is set first. The seed bug is fixed. Neither is a migration or `seed.sql`, so the Supabase CLI never runs them automatically. |
| 4 | **Raw database errors shown to students** (e.g. "permission denied for table …") | `lib/errors.ts`: SQL, PostgREST and stack-trace text becomes a generic message; network and session failures get plain explanations; server-raised messages are kept. Used by the data layer, the auth form and every screen that showed `e.message`. Unit-tested. |
| 5 | **A render crash would show a blank screen** | Root `ErrorBoundary` in `app/_layout.tsx` shows "Something went wrong" with *Try again*, and never the error details. |
| 6 | **No store identifiers; placeholder URL scheme `myapp`** | `app.json`: `ios.bundleIdentifier` and `android.package` = `com.mahux.scholar`, `buildNumber` 1, `versionCode` 1, scheme `scholar`, `ITSAppUsesNonExemptEncryption: false` (standard HTTPS only). |
| 7 | **Unused `expo-camera`** would ship camera native code with no camera usage description (App Store processing flags this) | Dependency removed; it was never imported. |
| 8 | `userInterfaceStyle: automatic` with a light-only UI (native chrome turns dark around light screens in system dark mode) | Set to `light`. |
| 9 | **No legal links outside the paywall** | `lib/legal.ts` (https-only `EXPO_PUBLIC_PRIVACY_URL` / `EXPO_PUBLIC_TERMS_URL`). Profile shows the links, or honestly shows "… link not configured". No URLs invented. |
| 10 | Opportunity Hub hard-coded "Top 5,000 Qualifiers" although each season sets its own cutoff | Text changed to "Season Qualifiers (Top-N set by each season)". |

The scoring model, competition logic, RevenueCat architecture and marketplace design are unchanged.

## C. MANUAL / EXTERNAL SETUP REQUIRED (not done — do not treat as complete)

**Supabase (dashboard / CLI)**
- Apply all migrations, in order, to the production project:
  1. core schema
  2. Phase 1
  3. Phase 2 (two files)
  4. Phase 3
  5. Phase 4
  6. Phase 5
  7. `20260930120000_launch_readiness`
- Enable the Email auth provider. Decide on email confirmation and set the Site URL and redirect URLs (scheme `scholar://`).
- Confirm that the `marketplace-resources` bucket exists and is **private** after migration. Upload files only with the service role.
- Confirm that `delete_my_account` can delete from `auth.users` in your project; `postgres` normally can. Run the smoke test below.
- Never run `supabase/seed/*` in production.

**Environment (EAS / `.env`, public values only)**
- `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_ANON_KEY`
- `EXPO_PUBLIC_REVENUECAT_IOS_API_KEY` (`appl_…`), `EXPO_PUBLIC_REVENUECAT_ANDROID_API_KEY` (`goog_…`)
- `EXPO_PUBLIC_PRIVACY_URL`, `EXPO_PUBLIC_TERMS_URL`: **real https URLs must be supplied.** Until then the app shows "link not configured".
- Never add a service-role key, a RevenueCat secret key (`sk_`) or store credentials to the app.

**Identifiers**
- `com.mahux.scholar` is set in code. Register exactly this id in App Store Connect, Google Play Console and RevenueCat, or change it now; it cannot change after the first store upload.

**App assets**
- `assets/images/icon.png` is the **Expo placeholder icon**. A real 1024×1024 SCHOLAR icon (no transparency) is required, plus an Android adaptive icon and splash artwork. No app artwork was created here.

**RevenueCat dashboard**
- Create the project and the iOS and Android apps; connect the App Store Connect IAP key and the Google service-account credentials.
- Create the entitlement `scholar_pro` and attach the monthly and annual products.
- Set up a current offering with `$rc_monthly` and `$rc_annual`.
- Set Restore behavior to **"Keep with original App User ID"**.
- Deleting a SCHOLAR account does not delete the RevenueCat customer; delete it through the RevenueCat REST API or dashboard if required.

**Apple Developer / App Store Connect**
- Paid Apps agreement, a subscription group with the two auto-renewable products, prices, and a review screenshot.
- Privacy "nutrition" labels: email, name, country, study/assessment data, purchases.
- Age rating; students may be minors, so review the kids/age requirements.
- In-app account deletion now exists.

**Google Play Console**
- Subscription products with base plans, licence testers, Data Safety form, target audience.
- The account-deletion web link Google requires. You must host this page or form yourself; the in-app flow exists.

**Marketplace**
- No payment provider is connected (by design). Paid resources cannot be bought until a store in-app purchase or a permitted web checkout is integrated with a webhook that calls `record_marketplace_payment_event`. Also required: terms of sale, a refund policy, and a provider/rights review process.

**Real-device smoke test (manual — not executed here)**

1. **New student:** sign up → sign in → Study (each mode) → complete a session → Prove It pass/fail → Academic Record → Scholar Score and streak → Compete → Opportunities → Profile → sign out.
2. **Subscription (development build via `npx expo run:ios|android` or EAS):**
   1. Sign in → open Pro → the offering loads.
   2. Monthly and annual show localized prices → sandbox purchase → Pro is Active.
   3. Restart the app → Pro is still active → Restore.
   4. Sign out → a different student signs in → **Free**.
   5. Let the sandbox subscription expire → Free.
3. **Marketplace:** browse → search → filter → free resource → Get → Access (the file opens) → My Library → paid resource → Purchase → Checkout → "Awaiting payment", with **no unlock**.
4. **Security:** student A → sign out → student B: none of A's sessions, scores, orders, library or Pro state is visible.
5. **Account deletion:** delete a test account → it cannot sign in again → other accounts unaffected.

## D. KNOWN LIMITATIONS

- **Marketplace payments:** paid marketplace resources cannot be purchased yet; no payment provider is connected.
- **Pro on the web:** Pro status cannot be shown on the web; the web app reports "Not available here".
- **Study timing:** study time is measured on the device. The server caps it at real elapsed time, but it is not tamper-proof.
- **Rate limiting:** none at the application level. Rely on Supabase platform limits.
- **Ranking at scale:** ranks are computed per request, so large-scale traffic will need materialised ranking.
- **Admin work:** seasons, rounds, opportunities, providers and resources are managed with SQL or the service role. There is no admin UI.
- **Signed file links:** anyone holding a link can use it until it expires (5 minutes).
- **Account deletion:** it does not cancel store subscriptions or delete RevenueCat customer records (see C).
- **Test environment:** automated tests run against PGlite with a Supabase emulator and Chromium (web export). No real device, store, RevenueCat sandbox or production Supabase project was available.

## Test results (this pass)

| Check | Result |
|---|---|
| Typecheck (`tsc --noEmit`) | pass |
| Unit tests | 49 / 49 |
| Database / security tests | 58 / 58 |
| Web build (`expo export --platform web`) | pass |
| Browser E2E (`npm run test:e2e`) | 40 / 40, 3 consecutive runs |
| Native JS bundles (iOS + Android export) | pass |
| Skipped tests | none |
| Native device / store / payment tests | not run (environment) |

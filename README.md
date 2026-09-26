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

### Database

Apply the migrations in `supabase/migrations` in filename order. Phase 2
(`*_phase2_auth_security.sql`, `*_phase2_question_bank_seed.sql`) adds
Supabase Auth–based profiles, Row Level Security and server-side scoring.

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

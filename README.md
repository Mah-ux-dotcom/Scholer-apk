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
```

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

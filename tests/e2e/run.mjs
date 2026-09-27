/**
 * Authenticated end-to-end test of the exported web app.
 *
 *   npm run test:e2e              (builds the web export first)
 *   E2E_SKIP_BUILD=1 npm run test:e2e
 *
 * Supabase is emulated by tests/helpers/fakeSupabase.mjs on top of the PGlite
 * test database, so every request runs through the real migrations, RLS
 * policies and scoring functions. Requires a Playwright Chromium install.
 */
import { chromium } from 'playwright';
import { execSync } from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { createTestDb } from '../helpers/testDb.mjs';
import { createFakeSupabase } from '../helpers/fakeSupabase.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const outDir = path.join(root, 'tests/e2e/artifacts/web');
const SUPABASE_URL = 'http://supabase.test';
const ANON_KEY = 'test-anon-key';
const STORAGE_KEY = 'sb-supabase-auth-token';

// ---------- build & serve ----------
if (!process.env.E2E_SKIP_BUILD || !fs.existsSync(outDir)) {
  console.log('Building web export...');
  execSync(`npx expo export --platform web --clear --output-dir ${JSON.stringify(outDir)}`, {
    cwd: root,
    stdio: 'ignore',
    env: { ...process.env, EXPO_PUBLIC_SUPABASE_URL: SUPABASE_URL, EXPO_PUBLIC_SUPABASE_ANON_KEY: ANON_KEY, EXPO_NO_TELEMETRY: '1' },
  });
}
const bundleText = fs
  .readdirSync(path.join(outDir, '_expo/static/js/web'))
  .map((f) => fs.readFileSync(path.join(outDir, '_expo/static/js/web', f), 'utf8'))
  .join('\n');

const server = http.createServer((req, res) => {
  const urlPath = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  let file = path.join(outDir, urlPath);
  if (!file.startsWith(outDir) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(outDir, 'index.html');
  const type = { '.js': 'text/javascript', '.html': 'text/html', '.css': 'text/css', '.ttf': 'font/ttf', '.png': 'image/png', '.ico': 'image/x-icon' }[path.extname(file)] || 'application/octet-stream';
  res.writeHead(200, { 'content-type': type });
  fs.createReadStream(file).pipe(res);
});
await new Promise((r) => server.listen(0, r));
const BASE = `http://localhost:${server.address().port}`;

// Pick a time zone where it is currently daytime, so fast-forwarding the page
// clock by a few hours never crosses local midnight.
const timezoneId = ['Pacific/Honolulu', 'America/Los_Angeles', 'America/New_York', 'Europe/London', 'Asia/Kolkata', 'Asia/Tokyo', 'Pacific/Auckland']
  .find((tz) => {
    const hour = Number(new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: 'numeric', hourCycle: 'h23' }).format(new Date()));
    return hour >= 5 && hour <= 16;
  }) ?? 'UTC';

const db = await createTestDb();
// Phase 3 fixtures: a real (non-demo) season with a qualification cutoff of 1,
// a Physics round, and opportunities that depend on country / qualification.
const [seasonRow] = (await db.query(
  `INSERT INTO competition_seasons (name, description, starts_at, ends_at, status, qualification_cutoff_rank, min_season_sessions)
   VALUES ('E2E Academic Season', 'Browser test season', now() - interval '1 day', now() + interval '7 days', 'published', 1, 1)
   RETURNING *`,
)).rows;
await db.query(
  `INSERT INTO competition_rounds (season_id, stage_order, name, entry_rule, starts_at, ends_at, status, subject, question_count, time_limit_sec, advance_top_n)
   VALUES ($1, 1, 'Qualification Round', 'season_eligible', now() - interval '1 hour', now() + interval '1 day', 'published', 'Physics', 5, 900, 1)`,
  [seasonRow.id],
);
await db.query(
  `INSERT INTO opportunities (title, provider, provider_type, opportunity_type, countries, min_scholar_score, deadline, status, is_demo, required_season_id)
   VALUES ('Nigeria STEM Award', 'Example Trust', 'partner', 'Grant', ARRAY['NG'], 10, current_date + 30, 'open', false, NULL),
          ('Season Qualifier Fellowship', 'Example Foundation', 'partner', 'Fellowship', NULL, 0, current_date + 60, 'open', false, $1)`,
  [seasonRow.id],
);
// Phase 5 fixtures (test-only, not DEMO seed): an approved, verified provider,
// a free and two paid published resources, and a hidden draft. Files live in
// the private marketplace bucket.
const [e2eProvider] = (await db.query(
  `INSERT INTO resource_providers (display_name, kind, status, verified_at) VALUES ('E2E Test Press', 'publisher', 'approved', now()) RETURNING id`,
)).rows;
async function e2eResource(fields) {
  const row = {
    provider_id: e2eProvider.id, description: 'A study resource used only by the browser test suite.', category: 'study_guide',
    subject_id: '11111111-0000-0000-0000-000000000001', stages: ['high_school'], format: 'pdf', delivery: 'storage_file',
    pricing: 'free', price_minor: 0, currency: null, license_type: 'provider_owned', rights_holder: 'E2E Test Press',
    distribution_permission_confirmed: true, rights_reviewed_at: new Date().toISOString(), status: 'published', ...fields,
  };
  const content = row.content;
  delete row.content;
  const keys = Object.keys(row);
  const { rows } = await db.query(
    `INSERT INTO marketplace_resources (${keys.join(',')}) VALUES (${keys.map((_, i) => `$${i + 1}`).join(',')}) RETURNING id`,
    keys.map((k) => row[k]),
  );
  await db.query(`INSERT INTO storage.objects (bucket_id, name, metadata) VALUES ('marketplace-resources', $1, $2)`, [row.storage_path, JSON.stringify({ test_content: content })]);
  return rows[0].id;
}
const M = {
  free: await e2eResource({ title: 'E2E Free Algebra Guide', stages: ['junior', 'high_school'], storage_path: 'e2e/free-algebra.pdf', content: 'FREE ALGEBRA CONTENT' }),
  calc: await e2eResource({ title: 'E2E Calculus Past Papers', category: 'past_paper', pricing: 'paid', price_minor: 150000, currency: 'NGN', storage_path: 'e2e/calculus.pdf', content: 'PAID CALCULUS CONTENT' }),
  physics: await e2eResource({ title: 'E2E Physics Course', category: 'course', subject_id: '11111111-0000-0000-0000-000000000002', stages: ['university'], pricing: 'paid', price_minor: 50000, currency: 'NGN', storage_path: 'e2e/physics.pdf', content: 'PHYSICS' }),
  draft: await e2eResource({ title: 'E2E Hidden Draft', status: 'draft', storage_path: 'e2e/draft.pdf', content: 'DRAFT' }),
};
const fake = createFakeSupabase(db);
const browser = await chromium.launch({ args: ['--no-proxy-server'] });
const context = await browser.newContext({ timezoneId, viewport: { width: 400, height: 860 } });
const page = await context.newPage();
const pageErrors = [];
page.on('pageerror', (e) => pageErrors.push(e.message));
page.on('console', (m) => {
  if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) pageErrors.push('console: ' + m.text());
});
const rpcBodies = [];
page.on('response', async (r) => {
  if (r.url().includes('/rest/v1/rpc/start_assessment')) rpcBodies.push(await r.text().catch(() => ''));
});
// Context-wide so pages opened by the app (resource links) use the emulator too.
await context.route(`${SUPABASE_URL}/**`, fake.handle);
await page.clock.install();

const results = [];
const pass = (msg) => {
  results.push(msg);
  console.log('PASS -', msg);
};

// ---------- UI helpers (inactive tab screens stay mounted underneath) ----------
const allText = (t) => page.getByText(t, { exact: true });
async function onTop(el) {
  return el
    .evaluate((node) => {
      const r = node.getBoundingClientRect();
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return !!hit && (node === hit || node.contains(hit) || hit.contains(node));
    })
    .catch(() => false);
}
async function topmost(t) {
  const loc = allText(t);
  const n = await loc.count();
  for (let i = 0; i < n; i++) {
    const el = loc.nth(i);
    if (!(await el.isVisible())) continue;
    await el.scrollIntoViewIfNeeded({ timeout: 2000 }).catch(() => {});
    if (await onTop(el)) return el;
  }
  return loc.first();
}
async function click(t) {
  await (await topmost(t)).click();
}
async function visible(t, timeout = 15000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    const el = await topmost(t);
    if ((await el.count()) && (await el.isVisible().catch(() => false)) && (await onTop(el))) return;
    await page.waitForTimeout(150);
  }
  throw new Error('not visible: ' + t);
}
async function clickLabel(label) {
  const loc = page.getByLabel(label, { exact: true });
  const end = Date.now() + 15000;
  while (Date.now() < end) {
    const n = await loc.count();
    for (let i = 0; i < n; i++) {
      const el = loc.nth(i);
      if (!(await el.isVisible().catch(() => false))) continue;
      await el.scrollIntoViewIfNeeded({ timeout: 2000 }).catch(() => {});
      if (await onTop(el)) return el.click();
    }
    await page.waitForTimeout(150);
  }
  throw new Error('no visible element labelled ' + label);
}
async function openedPage(action) {
  const [popup] = await Promise.all([context.waitForEvent('page'), action()]);
  await popup.waitForLoadState('domcontentloaded');
  const body = await popup.locator('body').innerText();
  const url = popup.url();
  await popup.close();
  return { body, url };
}
async function marketCount() {
  return (await page.getByTestId('market-count').first().innerText()).trim();
}
async function waitMarketCount(expected) {
  const end = Date.now() + 15000;
  while (Date.now() < end) {
    if ((await marketCount().catch(() => '')) === expected) return;
    await page.waitForTimeout(150);
  }
  throw new Error(`market count never became ${expected} (is ${await marketCount().catch(() => '?')})`);
}
const tab = (name) => page.getByRole('tab', { name }).click();
async function studyHome() {
  await tab('Study');
  for (let i = 0; i < 3; i++) {
    const back = page.getByLabel('Back', { exact: true });
    if ((await back.count()) && (await back.first().isVisible())) {
      await back.first().click();
      await page.waitForTimeout(150);
    }
  }
}
const q = async (sql, params = []) => (await db.query(sql, params)).rows;
const idle = async (ms = 4000) => {
  const n = fake.log.length;
  await page.waitForTimeout(ms);
  return fake.log.slice(n);
};
/** Advances the page clock and the server's view of the active study run together. */
async function advance(seconds) {
  await db.query(`UPDATE study_runs SET started_at = started_at - make_interval(secs => $1) WHERE status = 'active'`, [seconds]);
  await page.clock.fastForward(seconds * 1000);
  await page.waitForTimeout(150);
}
async function answerAll(pattern, subject) {
  const topics = [];
  const count = await page.locator('[aria-label^="Question "]').count();
  for (let i = 0; i < count; i++) {
    await page.locator(`[aria-label="Question ${i + 1}"]`).click();
    const body = await page.locator('body').innerText();
    const [bankQ] = (await q(`SELECT * FROM question_bank`)).filter((row) => body.includes(row.question));
    assert.ok(bankQ, 'displayed question not found in the server bank');
    assert.equal(bankQ.subject, subject);
    topics.push(bankQ.topic);
    const opts = [];
    for (let k = 0; k < bankQ.options.length; k++) opts.push((await page.getByTestId(`option-${k}`).innerText()).trim());
    const correctText = bankQ.options[bankQ.correct_index];
    const choose = pattern[i] ? opts.indexOf(correctText) : opts.findIndex((o) => o !== correctText);
    if (i === count - 1) {
      const disabled = await page.getByText('Submit', { exact: true }).evaluate((el) => !!el.closest('[aria-disabled="true"]'));
      assert.ok(disabled, 'Submit must be disabled until every question is answered');
    }
    await page.getByTestId(`option-${choose}`).click();
  }
  return topics;
}
async function answerRound(pattern) {
  const count = await page.locator('[aria-label^="Question "]').count();
  for (let i = 0; i < count; i++) {
    await page.locator(`[aria-label="Question ${i + 1}"]`).click();
    const body = await page.locator('body').innerText();
    const [bankQ] = (await q(`SELECT * FROM question_bank`)).filter((row) => body.includes(row.question));
    assert.ok(bankQ, 'round question not found in the server bank');
    assert.equal(bankQ.subject, 'Physics');
    const opts = [];
    for (let k = 0; k < bankQ.options.length; k++) opts.push((await page.getByTestId(`option-${k}`).innerText()).trim());
    const correctText = bankQ.options[bankQ.correct_index];
    await page.getByTestId(`option-${pattern[i] ? opts.indexOf(correctText) : opts.findIndex((o) => o !== correctText)}`).click();
  }
}
async function eligibilityOf(title) {
  const el = page.getByTestId(`eligibility-${title}`).first();
  await el.waitFor({ timeout: 10000 });
  return (await el.innerText()).trim();
}
async function setCountry(name) {
  await tab('Profile');
  await page.getByLabel('Edit profile').first().click();
  await visible('Edit Profile');
  await page.getByLabel('Search countries').fill(name);
  await click(name);
  await page.getByTestId('selected-country').getByText(new RegExp(name)).waitFor();
  await click('SAVE');
  await visible('Signed in as');
}
async function signUp(name, email, password) {
  await visible('Create an account');
  await click('Create an account');
  await visible('Create your account');
  await page.getByLabel('Name').fill(name);
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password);
  await click('CREATE ACCOUNT');
}
async function signIn(email, password) {
  await visible('Welcome back');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password);
  await click('SIGN IN');
}
async function accessToken() {
  return page.evaluate((key) => JSON.parse(localStorage.getItem(key) || 'null')?.access_token ?? null, STORAGE_KEY);
}
async function api(method, pathAndQuery, { token, body } = {}) {
  return page.evaluate(
    async ({ url, method, token, body, anon }) => {
      const res = await fetch(url, {
        method,
        headers: {
          apikey: anon,
          Authorization: `Bearer ${token ?? anon}`,
          'Content-Type': 'application/json',
          Prefer: 'return=minimal',
        },
        body: body ? JSON.stringify(body) : undefined,
      });
      const text = await res.text();
      return { status: res.status, text };
    },
    { url: `${SUPABASE_URL}${pathAndQuery}`, method, token, body, anon: ANON_KEY },
  );
}
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: timezoneId }).format(new Date());

try {
  console.log('Time zone:', timezoneId);
  assert.ok(!bundleText.includes('OIL RIG') && !bundleText.includes('correctIndex'), 'answer keys/explanations must not be in the app bundle');
  pass('App bundle contains no question-bank answer keys or explanations');
  assert.ok(!bundleText.includes('RNPurchases') && !bundleText.includes('purchases-js'), 'web bundle must not load the RevenueCat SDK');
  assert.ok(!/\$7\.99|\$59\.99|\$199\.99/.test(bundleText), 'no hardcoded Pro prices in the bundle');
  pass('Web bundle does not load the RevenueCat SDK and contains no hardcoded Pro prices');

  // ---------- Signed out ----------
  await page.goto(BASE + '/');
  await visible('Welcome back');
  pass('Signed-out launch shows the sign-in screen');
  const anonRead = await api('GET', '/rest/v1/study_sessions?select=*');
  assert.equal(anonRead.status, 401);
  assert.match(anonRead.text, /permission denied/);
  const anonProfiles = await api('GET', '/rest/v1/student_profiles?select=*');
  assert.equal(anonProfiles.status, 401);
  pass('Anonymous API access to private tables is rejected by the database (401 permission denied)');

  // ---------- Sign up USER A ----------
  await click('Create an account');
  await visible('Create your account');
  await page.getByLabel('Name').fill('Ada Lovelace');
  await page.getByLabel('Email').fill('ada@example.com');
  await page.getByLabel('Password').fill('short');
  await click('CREATE ACCOUNT');
  await visible('Use a password of at least 8 characters.');
  await page.getByLabel('Password').fill('correct-horse-1');
  await click('CREATE ACCOUNT');
  await visible('Studied Today');
  const [userA] = await q(`SELECT id FROM auth.users WHERE email = 'ada@example.com'`);
  const [profileA] = await q(`SELECT display_name, is_pro FROM student_profiles WHERE user_id = $1`, [userA.id]);
  assert.deepEqual(profileA, { display_name: 'Ada Lovelace', is_pro: false });
  const homeA = await page.locator('body').innerText();
  assert.ok(homeA.includes('Ada Lovelace'));
  assert.equal(await page.getByTestId('home-studied-today').innerText(), '0s');
  assert.equal(await page.getByTestId('home-streak').innerText(), '0');
  assert.ok(!homeA.includes('87.4') && !homeA.includes('Amara'), 'seeded demo student data must not appear');
  pass('Sign up → profile created from auth user → Home loads a clean record (no demo data)');

  for (const name of ['Home', 'Study', 'Compete', 'Opportunity', 'Profile']) {
    await tab(name);
    await page.waitForTimeout(1500);
    const extra = await idle(3000);
    assert.equal(extra.length, 0, `${name} kept requesting: ${JSON.stringify(extra.slice(0, 3))}`);
  }
  pass('No refetch loop on any tab while signed in');

  // ---------- Flow A: 25-minute Pomodoro ----------
  await studyHome();
  await visible('NO ASSESSMENT YET');
  await click('Physics');
  await visible('Electromagnetism');
  await click('Electromagnetism');
  await click('START STUDY SESSION');
  await page.getByTestId('session-timer').waitFor();
  assert.equal(await page.getByTestId('session-timer').innerText(), '25:00');
  const [runA] = await q(`SELECT * FROM study_runs WHERE user_id = $1 AND status = 'active'`, [userA.id]);
  assert.equal(runA.planned_duration_min, 25);
  for (let i = 0; i < 5; i++) {
    await click('Mark as Reviewed');
    await advance(300);
  }
  await visible('Skip break — start assessment');
  await advance(300);
  await visible('Assessment');
  const topicsA = await answerAll([true, true, true, true, false], 'Physics');
  assert.ok(topicsA.every((t) => t === 'Electromagnetism'));
  assert.ok(rpcBodies.length > 0 && rpcBodies.every((b) => !b.includes('correct_index') && !b.includes('explanation')), 'assessment response leaked answer data');
  await click('Submit');
  await visible('SESSION COMPLETE');
  const [sessA] = await q(`SELECT * FROM study_sessions WHERE user_id = $1 ORDER BY ended_at DESC LIMIT 1`, [userA.id]);
  assert.equal(sessA.actual_duration_sec, 1500);
  assert.equal(sessA.break_duration_sec, 300);
  assert.equal(sessA.engine_version, 2);
  assert.equal(sessA.end_reason, 'completed');
  assert.equal(await page.getByTestId('result-study-time').innerText(), '25m');
  assert.match(await page.getByTestId('result-focus').innerText(), /^30\.0/);
  assert.equal(await page.getByTestId('result-accuracy').innerText(), '80%');
  assert.equal(await page.getByTestId('result-session-score').innerText(), `${Number(sessA.session_score).toFixed(1)} / 100`);
  // Phase 3 evidence factor: one session counts 20% of performance.
  assert.equal(await page.getByTestId('result-scholar-score').innerText(), Number(sessA.scholar_score_after).toFixed(1));
  assert.equal(Number(sessA.scholar_score_after), Math.round(Number(sessA.session_score) * 0.2 * 10) / 10);
  assert.equal(await page.getByTestId('result-streak').innerText(), '1 day');
  pass(`Study flow: 25m recorded server-side for user A — Focus 30/30, Mastery ${sessA.mastery_component}/70, Session ${sessA.session_score}, Scholar 0 → ${sessA.scholar_score_after}, streak 1`);

  await click('CONTINUE JOURNEY');
  await visible('Studied Today');
  await page.getByTestId('home-studied-today').getByText('25m').waitFor({ timeout: 10000 });
  assert.equal(await page.getByTestId('home-streak').innerText(), '1');
  pass('Home updates after the session (25m today, streak 1)');

  // ---------- Flow B: PROVE IT pass (next study day for the server) ----------
  await db.query(`UPDATE student_stats SET last_study_date = last_study_date - 1 WHERE user_id = $1`, [userA.id]);
  await studyHome();
  await click('Mathematics');
  await visible('Calculus');
  await click('Exam Sprint');
  await click('Calculus');
  await click('START STUDY SESSION');
  await page.getByTestId('session-timer').waitFor();
  await advance(600);
  await page.getByLabel('Leave session').click();
  await click('PROVE IT');
  await visible('Prove What You Know');
  await answerAll([true, true, true, true, true], 'Mathematics');
  await click('Submit');
  await visible('COMPLETED EARLY VIA PROVE IT');
  const [sessB] = await q(`SELECT * FROM study_sessions WHERE user_id = $1 ORDER BY ended_at DESC LIMIT 1`, [userA.id]);
  assert.equal(sessB.end_reason, 'prove_it_passed');
  assert.equal(sessB.actual_duration_sec, 600);
  assert.equal(sessB.exit_attempts, 1);
  assert.equal(await page.getByTestId('result-streak').innerText(), '2 days');
  pass('PROVE IT pass: session saved by the server as prove_it_passed (600s, exit counted), streak 2');

  // ---------- Flow C: PROVE IT fail → return → complete ----------
  await click('CONTINUE JOURNEY');
  await visible('Studied Today');
  await studyHome();
  await click('Biology');
  await visible('Genetics');
  await click('Custom');
  await click('10 min');
  await click('Genetics');
  await click('START STUDY SESSION');
  await page.getByTestId('session-timer').waitFor();
  await advance(180);
  await page.getByLabel('Leave session').click();
  await click('PROVE IT');
  await visible('Prove What You Know');
  await answerAll([false, false, false, false, false], 'Biology');
  await click('Submit');
  await visible('Not quite yet');
  await click('RETURN TO STUDYING');
  await page.getByTestId('session-timer').waitFor();
  assert.equal(await page.getByTestId('session-timer').innerText(), '07:00');
  await click('Resume');
  await advance(420);
  await visible('Assessment');
  await answerAll([true, true, false, true, true], 'Biology');
  await click('Submit');
  await visible('SESSION COMPLETE');
  const [sessC] = await q(`SELECT * FROM study_sessions WHERE user_id = $1 ORDER BY ended_at DESC LIMIT 1`, [userA.id]);
  assert.deepEqual([sessC.actual_duration_sec, sessC.study_mode, sessC.end_reason, sessC.exit_attempts], [600, 'custom', 'completed', 1]);
  assert.equal(await page.getByTestId('result-streak').innerText(), '2 days');
  pass('PROVE IT fail → return to studying (time preserved) → completed; same-day streak not double counted');

  // ---------- Flow D: PROVE IT fail → end ----------
  await click('CONTINUE JOURNEY');
  await visible('Studied Today');
  const [statsBeforeD] = await q(`SELECT scholar_score, total_sessions FROM student_stats WHERE user_id = $1`, [userA.id]);
  await studyHome();
  await click('Physics');
  await visible('Mechanics');
  await click('Mechanics');
  await click('START STUDY SESSION');
  await page.getByTestId('session-timer').waitFor();
  await advance(120);
  await page.getByLabel('Leave session').click();
  await click('PROVE IT');
  await visible('Prove What You Know');
  await answerAll([false, true, false, false, false], 'Physics');
  await click('Submit');
  await click('END SESSION ANYWAY');
  await visible('SESSION ENDED EARLY');
  const [sessD] = await q(`SELECT * FROM study_sessions WHERE user_id = $1 ORDER BY ended_at DESC LIMIT 1`, [userA.id]);
  assert.deepEqual([sessD.completed, sessD.end_reason, sessD.actual_duration_sec], [false, 'prove_it_failed', 120]);
  const [statsAfterD] = await q(`SELECT scholar_score, total_sessions FROM student_stats WHERE user_id = $1`, [userA.id]);
  assert.deepEqual(statsAfterD, statsBeforeD);
  pass('PROVE IT fail → end session: recorded as prove_it_failed, not counted in Scholar Score');

  // ---------- Phase 3: real ranking, season, round, opportunities (user A) ----------
  await click('CONTINUE JOURNEY');
  await visible('Studied Today');
  await page.getByTestId('home-global-rank').getByText('#1').waitFor({ timeout: 10000 });
  pass('Home shows the real global rank (#1 — the only ranked student)');

  await tab('Opportunity');
  await visible('Nigeria STEM Award');
  assert.equal(await eligibilityOf('Nigeria STEM Award'), 'MAY BE ELIGIBLE');
  assert.equal(await eligibilityOf('Season Qualifier Fellowship'), 'MAY BE ELIGIBLE');
  const oppBody = await page.locator('body').innerText();
  assert.ok(!oppBody.includes('SCHOLAR-FUNDED'), 'no opportunity is falsely shown as SCHOLAR-funded');

  await setCountry('Nigeria');
  assert.equal((await q(`SELECT country_code FROM student_profiles WHERE user_id = $1`, [userA.id]))[0].country_code, 'NG');
  await tab('Opportunity');
  await page.getByTestId('eligibility-Nigeria STEM Award').getByText('ELIGIBLE', { exact: true }).waitFor({ timeout: 10000 });
  pass('Opportunity eligibility is computed by the server and updates from real profile data (country set → ELIGIBLE)');

  await tab('Compete');
  await visible('Your Performance');
  await page.getByTestId('compete-national-rank').getByText('#1').waitFor({ timeout: 10000 });
  assert.equal(await page.getByTestId('compete-global-rank').innerText(), '#1');
  assert.equal(await page.getByTestId('season-status').innerText(), 'QUALIFYING');
  await page.getByText('Ada Lovelace (You)', { exact: true }).first().waitFor();
  pass('Compete: real global/national rank #1, season status QUALIFYING (field ≥ cutoff of 1)');

  await click('ENTER ROUND');
  await visible('Qualification Round');
  await answerRound([true, true, true, true, false]);
  await click('Submit round');
  await visible('ROUND SUBMITTED');
  const [entryA] = await q(`SELECT * FROM competition_entries WHERE user_id = $1`, [userA.id]);
  assert.equal(entryA.status, 'submitted');
  assert.equal(entryA.correct, 4);
  assert.equal(await page.getByTestId('round-score').innerText(), Number(entryA.score).toFixed(1));
  assert.equal(await page.getByTestId('round-rank').innerText(), 'Provisional rank #1 of 1');
  await click('BACK TO COMPETE');
  await page.getByTestId('round-result-1').waitFor({ timeout: 10000 });
  pass(`Competition round graded server-side: 4/5 correct → score ${entryA.score}, provisional rank #1`);

  await tab('Profile');
  await click('Transcript');
  await visible('SCHOLAR-Generated Academic Record');
  assert.match(await page.getByTestId('record-round').first().innerText(), /^Score /);
  const recordText = await page.locator('body').innerText();
  assert.ok(recordText.includes('Not an official school transcript'));
  assert.ok(recordText.includes('First Session') && recordText.includes('First Competition'), 'achievements shown in the record');
  pass('Academic record shows competition results and server-awarded achievements, and is labelled as not an official transcript');

  // ---------- Profile, persistence ----------
  await tab('Home');
  await visible('Studied Today');
  await tab('Profile');
  await visible('Signed in as');
  await page.getByText('ada@example.com', { exact: true }).first().waitFor();
  await page.getByText('Physics — Electromagnetism', { exact: true }).first().waitFor({ timeout: 10000 });
  pass('Profile shows the signed-in account and its session history');

  // ---------- Phase 4: SCHOLAR Pro on the web (honest, no fake purchase) ----------
  const statsBeforePro = await q(`SELECT scholar_score, total_sessions FROM student_stats WHERE user_id = $1`, [userA.id]);
  await click('Overview');
  await page.getByTestId('pro-status-card').first().waitFor();
  assert.equal(await page.getByTestId('pro-status').first().innerText(), 'Not available here');
  assert.ok((await page.getByTestId('pro-status-card').first().innerText()).includes('not available on the web'));
  pass('Profile shows SCHOLAR Pro status from the subscription layer: web → "Not available here" (never Active, never a stored flag)');

  await page.getByTestId('insights-entry').first().click();
  await page.getByTestId('insights-locked').waitFor();
  assert.equal(await page.getByTestId('insights-pro').count(), 0);
  await visible('Study Insights is part of SCHOLAR Pro');
  pass('Locked Pro feature: Study Insights shows a locked state with a path to the paywall (no data shown)');

  await click('SEE SCHOLAR PRO');
  await visible('Premium tools for students who want to study more effectively.');
  await page.getByTestId('paywall-unavailable').waitFor();
  const paywall = await page.locator('body').innerText();
  assert.ok(paywall.includes('Purchases are not available on the web'));
  assert.ok(paywall.includes('No purchase was made and nothing has changed on your account.'));
  for (const f of ['Study Insights', 'Best Time to Study', 'Subject Trends', 'Weak-Topic Study Plan']) assert.ok(paywall.includes(f), f);
  for (const fake of ['AI Study Planning', 'Ad-Free', 'Lifetime', 'Advanced Competition', '$7.99', 'COMING SOON']) assert.ok(!paywall.includes(fake), fake);
  assert.equal(await page.getByLabel('Subscribe to SCHOLAR Pro').count(), 0);
  assert.equal(await page.getByLabel('Restore purchases').count(), 0);
  assert.ok(!/SCHOLAR Pro is active|Thank you|Purchases restored/i.test(paywall));
  await clickLabel('Close');
  await page.getByTestId('insights-locked').waitFor();
  await clickLabel('Back');
  await visible('Signed in as');
  assert.equal(await page.getByTestId('pro-status').first().innerText(), 'Not available here');
  const statsAfterPro = await q(`SELECT scholar_score, total_sessions FROM student_stats WHERE user_id = $1`, [userA.id]);
  assert.deepEqual(statsAfterPro, statsBeforePro);
  const [proFlag] = await q(`SELECT is_pro FROM student_profiles WHERE user_id = $1`, [userA.id]);
  assert.equal(proFlag.is_pro, false);
  pass('Paywall on web: real features only, honest "not available" state, no purchase/restore buttons, no fake success; dismissable; scores untouched');
  await page.reload();
  await visible('Signed in as');
  await page.getByText('ada@example.com', { exact: true }).first().waitFor();
  pass('Authenticated session persists across a reload');

  const tokenA = await accessToken();
  assert.ok(tokenA, 'session stored');

  // ---------- Phase 5: Marketplace (user A) ----------
  const academicBefore = await q(`SELECT scholar_score, focus_score, mastery_score, total_sessions, streak FROM student_stats WHERE user_id = $1`, [userA.id]);
  const boardBefore = JSON.stringify(await q(`SELECT user_id, global_rank, national_rank, scholar_score FROM public.scholar_ranked_students() ORDER BY global_rank`));
  await tab('Resources');
  await visible('Study Resources');
  await waitMarketCount('3 resources');
  let market = await page.locator('body').innerText();
  for (const t of ['E2E Free Algebra Guide', 'E2E Calculus Past Papers', 'E2E Physics Course']) assert.ok(market.includes(t), t);
  assert.ok(!market.includes('E2E Hidden Draft'), 'draft resources are never listed');
  assert.ok(market.includes('Free') && /1,500\.00/.test(market), 'prices shown from the catalog');
  pass('Marketplace opens and renders only published resources with real prices');

  await page.getByLabel('Search resources').fill('calculus');
  await waitMarketCount('1 resource');
  assert.ok((await page.locator('body').innerText()).includes('E2E Calculus Past Papers'));
  await page.getByLabel('Search resources').fill('');
  await waitMarketCount('3 resources');
  await clickLabel('Price: Free');
  await waitMarketCount('1 resource');
  await clickLabel('Price: All');
  await clickLabel('Type: Courses');
  await waitMarketCount('1 resource');
  assert.ok((await page.locator('body').innerText()).includes('E2E Physics Course'));
  await clickLabel('Type: All');
  await clickLabel('Stage: Junior Secondary');
  await waitMarketCount('1 resource');
  await clickLabel('Stage: All');
  await waitMarketCount('3 resources');
  pass('Search and filters (type, price, stage) are applied server-side');

  // Free resource: GET RESOURCE → access recorded → ACCESS RESOURCE opens a signed URL.
  await clickLabel('Resource: E2E Free Algebra Guide');
  await page.getByTestId('resource-title').filter({ hasText: 'E2E Free Algebra Guide' }).waitFor();
  assert.equal(await page.getByTestId('resource-price').last().innerText(), 'Free');
  await clickLabel('GET RESOURCE');
  await visible('Added to My Library.');
  await visible('ACCESS RESOURCE');
  const freeOpen = await openedPage(() => clickLabel('ACCESS RESOURCE'));
  assert.equal(freeOpen.body.trim(), 'FREE ALGEBRA CONTENT');
  assert.match(freeOpen.url, /\/storage\/v1\/object\/sign\/marketplace-resources\/e2e\/free-algebra\.pdf\?token=/);
  const [freeAccess] = await q(`SELECT source FROM resource_access WHERE user_id = $1 AND resource_id = $2`, [userA.id, M.free]);
  assert.equal(freeAccess.source, 'free_claim');
  pass('Free resource: GET RESOURCE records free access (not a purchase) and ACCESS RESOURCE opens a short-lived signed URL');

  // Paid resource: PURCHASE → cart → checkout → order awaiting payment; nothing unlocked.
  await clickLabel('Back');
  await clickLabel('Resource: E2E Calculus Past Papers');
  await page.getByTestId('resource-title').filter({ hasText: 'E2E Calculus Past Papers' }).waitFor();
  assert.equal(await page.getByTestId('resource-rating').last().innerText(), 'No reviews yet');
  await clickLabel('PURCHASE');
  await page.getByTestId('cart-total').waitFor();
  assert.match(await page.getByTestId('cart-total').innerText(), /1,500\.00/);
  await clickLabel('Checkout');
  await page.getByTestId('order-status-0').waitFor();
  assert.equal(await page.getByTestId('order-status-0').innerText(), 'Awaiting payment');
  const unpaidMsg = await page.getByTestId('order-message-0').innerText();
  assert.match(unpaidMsg, /not been charged/);
  assert.doesNotMatch(await page.locator('body').innerText(), /Purchase confirmed/);
  const [orderRow] = await q(`SELECT id, status, total_minor, currency FROM marketplace_orders WHERE user_id = $1`, [userA.id]);
  assert.deepEqual([orderRow.status, Number(orderRow.total_minor), orderRow.currency], ['unpaid', 150000, 'NGN']);
  assert.equal((await q(`SELECT 1 FROM resource_access WHERE user_id = $1 AND resource_id = $2`, [userA.id, M.calc])).length, 0);
  const tokenAm = await accessToken();
  const selfPay = await api('PATCH', `/rest/v1/marketplace_orders?id=eq.${orderRow.id}`, { token: tokenAm, body: { status: 'paid' } });
  assert.equal(selfPay.status, 403);
  const selfConfirm = await api('POST', '/rest/v1/rpc/record_marketplace_payment_event', {
    token: tokenAm, body: { p_order_id: orderRow.id, p_event: 'paid', p_provider: 'x', p_reference: 'y', p_amount_minor: 150000, p_currency: 'NGN' },
  });
  assert.equal(selfConfirm.status, 403);
  const selfGrant = await api('POST', '/rest/v1/resource_access', { token: tokenAm, body: { user_id: userA.id, resource_id: M.calc, source: 'admin_grant' } });
  assert.equal(selfGrant.status, 403);
  const earlyOpen = await api('POST', '/rest/v1/rpc/open_marketplace_resource', { token: tokenAm, body: { p_resource_id: M.calc } });
  assert.match(earlyOpen.text, /do not have access/);
  const earlySign = await api('POST', '/storage/v1/object/sign/marketplace-resources/e2e/calculus.pdf', { token: tokenAm, body: { expiresIn: 60 } });
  assert.equal(earlySign.status, 400);
  pass('Paid resource: PURCHASE → cart → checkout creates an order "Awaiting payment"; nothing unlocks; the client cannot mark it paid, grant access or sign the file');

  // Payment boundary. There is no payment provider in this build, so the test
  // harness plays the provider's VERIFIED WEBHOOK via the service-role function
  // (record_marketplace_payment_event) — the only path that can mark an order paid.
  await db.query(`SELECT public.record_marketplace_payment_event($1, 'paid', 'e2e-test-psp', 'e2e-ref-1', 150000, 'NGN')`, [orderRow.id]);
  await page.reload();
  await page.getByTestId('order-status-0').waitFor();
  assert.equal(await page.getByTestId('order-status-0').innerText(), 'Paid');
  assert.equal(await page.getByTestId('order-message-0').innerText(), 'Purchase confirmed — your resource is now in My Library.');
  await page.goto(BASE + '/');
  await tab('Resources');
  await visible('Study Resources');
  await clickLabel('My Library');
  await page.getByTestId('library-status-E2E Calculus Past Papers').waitFor();
  assert.equal(await page.getByTestId('library-status-E2E Calculus Past Papers').innerText(), 'Purchased · Available');
  assert.equal(await page.getByTestId('library-status-E2E Free Algebra Guide').innerText(), 'Free · Available');
  const paidOpen = await openedPage(() => clickLabel('Open E2E Calculus Past Papers'));
  assert.equal(paidOpen.body.trim(), 'PAID CALCULUS CONTENT');
  var paidSignedUrl = paidOpen.url;
  pass('[payment boundary simulated by the service role, as a verified webhook would] order → Paid; confirmation shown only then; My Library opens the purchased file');

  // Review by a student who has access.
  await click('E2E Calculus Past Papers');
  await page.getByTestId('resource-title').filter({ hasText: 'E2E Calculus Past Papers' }).waitFor();
  await visible('ACCESS RESOURCE');
  await clickLabel('4 stars');
  await page.getByLabel('Review text').fill('Clear worked solutions.');
  await click('SAVE REVIEW');
  await visible('Clear worked solutions.');
  assert.equal(await page.getByTestId('resource-rating').last().innerText(), '4.0 ★ (1 review)');
  pass('Student with access can rate and review; the rating shown is the real review data');

  const academicAfter = await q(`SELECT scholar_score, focus_score, mastery_score, total_sessions, streak FROM student_stats WHERE user_id = $1`, [userA.id]);
  assert.deepEqual(academicAfter, academicBefore);
  const boardAfter = JSON.stringify(await q(`SELECT user_id, global_rank, national_rank, scholar_score FROM public.scholar_ranked_students() ORDER BY global_rank`));
  assert.equal(boardAfter, boardBefore);
  pass('Scholar Score, focus, mastery, sessions, streak and leaderboard are unchanged by marketplace activity');
  await clickLabel('Back');
  await clickLabel('Back');
  await tab('Home');

  // ---------- Sign out, USER B ----------
  await tab('Profile');
  await click('SIGN OUT');
  await visible('Welcome back');
  assert.equal(await accessToken(), null);
  pass('Sign out returns to the sign-in screen and clears the stored session');

  await signUp('Grace Hopper', 'grace@example.com', 'another-pass-2');
  await visible('Studied Today');
  const [userB] = await q(`SELECT id FROM auth.users WHERE email = 'grace@example.com'`);
  assert.equal(await page.getByTestId('home-studied-today').innerText(), '0s');
  assert.equal(await page.getByTestId('home-streak').innerText(), '0');
  const homeB = await page.locator('body').innerText();
  assert.ok(homeB.includes('Grace Hopper'));
  // Ada may appear only as a public leaderboard entry (name, country, Scholar Score).
  assert.ok(!homeB.includes('Ada Lovelace (You)') && !homeB.includes('ada@example.com'));
  await tab('Profile');
  await visible('Signed in as');
  await page.getByText('grace@example.com', { exact: true }).first().waitFor();
  const profileB = await page.locator('body').innerText();
  assert.ok(profileB.includes('No study sessions recorded yet.'));
  assert.ok(!profileB.includes('Electromagnetism'));
  await tab('Compete');
  await visible('Your Performance');
  assert.ok((await page.locator('body').innerText()).includes('Complete an assessed study session to be ranked.'));
  assert.equal(await page.getByTestId('compete-global-rank').innerText(), '—');
  pass("User B sees a clean record: none of user A's sessions, scores, streak or mastery");

  // ---------- Direct API attacks as USER B ----------
  const tokenB = await accessToken();
  const readA = await api('GET', `/rest/v1/study_sessions?select=*&user_id=eq.${userA.id}`, { token: tokenB });
  assert.deepEqual([readA.status, readA.text], [200, '[]']);
  const statsRead = JSON.parse((await api('GET', '/rest/v1/student_stats?select=*', { token: tokenB })).text);
  assert.ok(statsRead.length === 1 && statsRead[0].user_id === userB.id);
  const patchA = await api('PATCH', `/rest/v1/student_profiles?user_id=eq.${userA.id}`, { token: tokenB, body: { display_name: 'Hacked' } });
  assert.equal(patchA.status, 204);
  assert.equal((await q(`SELECT display_name FROM student_profiles WHERE user_id = $1`, [userA.id]))[0].display_name, 'Ada Lovelace');
  const proB = await api('PATCH', `/rest/v1/student_profiles?user_id=eq.${userB.id}`, { token: tokenB, body: { is_pro: true } });
  assert.equal(proB.status, 403);
  const statsB = await api('PATCH', `/rest/v1/student_stats?user_id=eq.${userB.id}`, { token: tokenB, body: { scholar_score: 100, streak: 50 } });
  assert.equal(statsB.status, 403);
  const insertB = await api('POST', '/rest/v1/study_sessions', {
    token: tokenB,
    body: { user_id: userB.id, subject_id: '11111111-0000-0000-0000-000000000002', subject_name: 'Physics', planned_duration_min: 25, session_score: 100, completed: true },
  });
  assert.equal(insertB.status, 403);
  const leaderboard = await api('PATCH', '/rest/v1/leaderboard_entries?scope=eq.global', { token: tokenB, body: { scholar_score: 100 } });
  assert.equal(leaderboard.status, 403);
  const bank = await api('GET', '/rest/v1/question_bank?select=*', { token: tokenB });
  assert.equal(bank.status, 403);
  const hijack = await api('POST', '/rest/v1/rpc/record_study_session', {
    token: tokenB,
    body: { p_run_id: runA.id, p_timing: { actual_study_sec: 1500 }, p_timezone: 'UTC' },
  });
  assert.equal(hijack.status, 400);
  assert.match(hijack.text, /not found/);
  const [bStats] = await q(`SELECT scholar_score, streak, total_sessions FROM student_stats WHERE user_id = $1`, [userB.id]);
  assert.deepEqual([Number(bStats.scholar_score), bStats.streak, bStats.total_sessions], [0, 0, 0]);
  pass("Direct API as user B: cannot read A's sessions, edit A's profile, set is_pro/scores/streak, insert sessions, edit the leaderboard, read answer keys, or record A's run");

  // Phase 3 private tables and admin functions are not reachable either.
  assert.equal((await api('GET', '/rest/v1/competition_entries?select=*', { token: tokenB })).status, 403);
  assert.equal((await api('GET', '/rest/v1/friendships?select=*', { token: tokenB })).status, 403);
  const selfQualify = await api('POST', '/rest/v1/season_qualifications', {
    token: tokenB,
    body: { season_id: seasonRow.id, user_id: userB.id, final_rank: 1, field_size: 1, final_scholar_score: 100, status: 'qualified' },
  });
  assert.equal(selfQualify.status, 403);
  const finalizeAttempt = await api('POST', '/rest/v1/rpc/finalize_competition_season', { token: tokenB, body: { p_season_id: seasonRow.id } });
  assert.equal(finalizeAttempt.status, 403);
  const lb = JSON.parse((await api('POST', '/rest/v1/rpc/get_leaderboard', { token: tokenB, body: { p_scope: 'global', p_limit: 10 } })).text);
  assert.deepEqual(Object.keys(lb[0]).sort(), ['country', 'country_code', 'display_name', 'is_me', 'rank', 'scholar_score', 'sessions']);
  assert.ok(!JSON.stringify(lb).includes(userA.id) && !JSON.stringify(lb).includes('ada@example.com'));
  pass('User B cannot read competition entries or friendships, self-qualify, finalize a season, and leaderboards expose no ids or emails');

  // Phase 5: B cannot see A's orders or open A's purchase (by id, path or A's signed token).
  const [orderOfA] = await q(`SELECT id FROM marketplace_orders WHERE user_id = $1`, [userA.id]);
  assert.equal((await api('GET', `/rest/v1/marketplace_orders?select=id,status,total_minor&id=eq.${orderOfA.id}`, { token: tokenB })).text, '[]');
  assert.equal((await api('GET', `/rest/v1/marketplace_orders?select=*`, { token: tokenB })).status, 403, 'payment references are not readable');
  assert.equal((await api('GET', `/rest/v1/marketplace_order_items?select=*`, { token: tokenB })).text, '[]');
  assert.equal((await api('POST', '/rest/v1/rpc/get_my_marketplace_orders', { token: tokenB, body: {} })).text, '[]');
  assert.match((await api('POST', '/rest/v1/rpc/get_my_marketplace_order', { token: tokenB, body: { p_order_id: orderOfA.id } })).text, /not found/);
  assert.match((await api('POST', '/rest/v1/rpc/open_marketplace_resource', { token: tokenB, body: { p_resource_id: M.calc } })).text, /do not have access/);
  assert.match((await api('POST', '/rest/v1/rpc/open_marketplace_resource', { token: tokenB, body: { p_resource_id: M.draft } })).text, /not available/);
  assert.equal((await api('POST', '/storage/v1/object/sign/marketplace-resources/e2e/calculus.pdf', { token: tokenB, body: { expiresIn: 60 } })).status, 400);
  assert.equal((await api('GET', '/storage/v1/object/public/marketplace-resources/e2e/calculus.pdf', { token: tokenB })).status, 400);
  assert.equal((await api('GET', '/storage/v1/object/authenticated/marketplace-resources/e2e/calculus.pdf', { token: tokenB })).status, 400);
  const stolenToken = new URL(paidSignedUrl).searchParams.get('token');
  const tamper = await api('GET', `/storage/v1/object/sign/marketplace-resources/e2e/physics.pdf?token=${stolenToken}`, { token: tokenB });
  assert.equal(tamper.status, 400, 'a signed URL cannot be re-pointed at another file');
  assert.equal((await q(`SELECT count(*)::int AS n FROM resource_access WHERE user_id = $1`, [userB.id]))[0].n, 0);
  await tab('Resources');
  await visible('Study Resources');
  await clickLabel('My Library');
  await visible("You haven't added any resources yet.");
  await clickLabel('Back');
  await clickLabel('Resource: E2E Calculus Past Papers');
  await page.getByTestId('resource-title').filter({ hasText: 'E2E Calculus Past Papers' }).waitFor();
  await visible('PURCHASE');
  assert.equal(await page.getByLabel('Review text').count(), 0, 'no review form without access');
  await clickLabel('Back');
  pass("User B cannot see A's orders or open A's purchased file (by resource id, file path, public URL or A's signed token); B's library is empty and the resource shows PURCHASE");

  // ---------- User B: country, friend request, a separate study session ----------
  await setCountry('Nigeria');
  await click('Friends');
  const [codeA] = await q(`SELECT friend_code FROM student_profiles WHERE user_id = $1`, [userA.id]);
  await page.getByLabel('Friend code').fill(codeA.friend_code);
  await click('ADD');
  await visible('Friend request sent.');

  await studyHome();
  await click('Physics');
  await visible('Mechanics');
  await click('Mechanics');
  await click('START STUDY SESSION');
  await page.getByTestId('session-timer').waitFor();
  await advance(1500);
  await visible('Skip break — start assessment');
  await advance(300);
  await visible('Assessment');
  await answerAll([true, false, false, false, false], 'Physics');
  await click('Submit');
  await visible('SESSION COMPLETE');
  const [sessB1] = await q(`SELECT * FROM study_sessions WHERE user_id = $1`, [userB.id]);
  assert.equal(sessB1.actual_duration_sec, 1500);
  await click('CONTINUE JOURNEY');
  await visible('Studied Today');
  await tab('Compete');
  await visible('Your Performance');
  await page.getByTestId('compete-global-rank').getByText('#2').waitFor({ timeout: 10000 });
  assert.equal(await page.getByTestId('compete-national-rank').innerText(), '#2');
  assert.equal(await page.getByTestId('season-status').innerText(), 'NOT QUALIFYING YET');
  const boardB = await page.locator('body').innerText();
  assert.ok(boardB.indexOf('Ada Lovelace') < boardB.indexOf('Grace Hopper (You)'), 'A ranks above B');
  const [histA] = await q(`SELECT count(*)::int AS n FROM study_sessions WHERE user_id = $1`, [userA.id]);
  assert.equal(histA.n, 4, "B's study did not touch A's history");
  pass('User B: separate study and score → global/national #2, NOT QUALIFYING YET (outside the Top-1 cutoff); A still #1');

  // ---------- Administrator closes and finalizes the season ----------
  await db.query(`UPDATE competition_seasons SET ends_at = now() - interval '1 second' WHERE id = $1`, [seasonRow.id]);
  const finalized = (await db.query(`SELECT public.finalize_competition_season($1) AS r`, [seasonRow.id])).rows[0].r;
  assert.deepEqual(finalized, { field_size: 2, qualified: 1 });
  await page.reload();
  await visible('Your Performance');
  await page.getByTestId('season-status').getByText('NOT QUALIFIED THIS SEASON').waitFor({ timeout: 10000 });
  await visible('EXPLORE OPPORTUNITIES');
  await tab('Opportunity');
  await visible('Season Qualifier Fellowship');
  assert.equal(await eligibilityOf('Season Qualifier Fellowship'), 'NOT ELIGIBLE');
  pass('After finalization B is NOT QUALIFIED, is pointed to opportunities, and the qualifier-only fellowship is NOT ELIGIBLE');

  // ---------- Back to USER A ----------
  await tab('Profile');
  await click('SIGN OUT');
  await visible('Welcome back');
  await signIn('ada@example.com', 'wrong-password');
  await visible('Invalid login credentials');
  await page.getByLabel('Password').fill('correct-horse-1');
  await click('SIGN IN');
  await visible('Studied Today');
  await page.getByTestId('home-streak').getByText('2').waitFor({ timeout: 10000 });
  const [countA] = await q(`SELECT count(*)::int AS n FROM study_sessions WHERE user_id = $1`, [userA.id]);
  assert.equal(countA.n, 4);
  pass('Wrong password is rejected with a visible error; user A signs back in to their own record (streak 2)');

  await tab('Compete');
  await visible('Your Performance');
  await page.getByTestId('season-status').getByText('QUALIFIED').waitFor({ timeout: 10000 });
  await tab('Opportunity');
  await visible('Season Qualifier Fellowship');
  assert.equal(await eligibilityOf('Season Qualifier Fellowship'), 'ELIGIBLE');
  await tab('Profile');
  await click('Transcript');
  await page.getByTestId('record-qualification').first().getByText(/^QUALIFIED/).waitFor({ timeout: 10000 });
  pass('User A: QUALIFIED (server-finalized), qualifier fellowship now ELIGIBLE, qualification in the academic record');

  await click('Friends');
  await visible('Grace Hopper');
  await click('ACCEPT');
  await visible('You and Grace Hopper are now friends.');
  await tab('Compete');
  await visible('Your Performance');
  await page.getByLabel('Friends leaderboard').click();
  await page.getByTestId('board-friends-count').getByText('You and 1 friend').waitFor({ timeout: 10000 });
  assert.ok((await page.locator('body').innerText()).includes('Grace Hopper'));
  pass('Friend request accepted; the friends leaderboard shows A and B');

  // ---------- Expired / revoked session ----------
  assert.deepEqual(pageErrors, [], 'no page errors during the normal flows');
  fake.refreshTokens.clear();
  await page.evaluate((key) => {
    const s = JSON.parse(localStorage.getItem(key));
    s.expires_at = 1;
    localStorage.setItem(key, JSON.stringify(s));
  }, STORAGE_KEY);
  await page.reload();
  await visible('Welcome back');
  pass('An expired session whose refresh token is revoked lands on sign-in instead of a broken app');

  // ---------- Launch: account deletion ----------
  const othersBefore = await q(`SELECT count(*)::int AS n FROM student_stats`);
  await signUp('Casey Delete', 'casey@example.com', 'delete-me-pass');
  await visible('Studied Today');
  const [userC] = await q(`SELECT id FROM auth.users WHERE email = 'casey@example.com'`);
  await tab('Resources');
  await clickLabel('Resource: E2E Free Algebra Guide');
  await clickLabel('GET RESOURCE');
  await visible('Added to My Library.');
  await clickLabel('Back');
  await tab('Profile');
  await visible('Signed in as');
  assert.equal(await page.getByTestId('privacy-missing').count() > 0, true, 'missing legal links are reported, not faked');
  await clickLabel('Delete account');
  await page.getByTestId('delete-account-panel').waitFor();
  assert.ok((await page.locator('body').innerText()).includes('does not cancel a SCHOLAR Pro subscription'));
  // Without typing DELETE the button is disabled and does nothing.
  assert.equal(await page.getByLabel('Delete my account permanently').first().getAttribute('aria-disabled'), 'true');
  await page.getByLabel('Delete my account permanently').first().click({ force: true });
  await page.waitForTimeout(300);
  assert.equal((await q(`SELECT count(*)::int AS n FROM auth.users WHERE id = $1`, [userC.id]))[0].n, 1);
  await page.getByLabel('Type DELETE to confirm').fill('DELETE');
  await clickLabel('Delete my account permanently');
  await visible('Welcome back');
  await visible('Your SCHOLAR account and its data have been deleted.');
  assert.equal(await accessToken(), null);
  assert.equal((await q(`SELECT count(*)::int AS n FROM auth.users WHERE id = $1`, [userC.id]))[0].n, 0);
  for (const t of ['student_profiles', 'student_stats', 'resource_access']) {
    assert.equal((await q(`SELECT count(*)::int AS n FROM ${t} WHERE user_id = $1`, [userC.id]))[0].n, 0, t);
  }
  assert.deepEqual(await q(`SELECT count(*)::int AS n FROM student_stats`), othersBefore, 'other students untouched');
  await signIn('casey@example.com', 'delete-me-pass');
  await visible('Invalid login credentials');
  pass('Account deletion: confirmed in Profile, removes the account and its data server-side, signs out, and the account can no longer sign in; other students untouched');

  // supabase-js logs the (expected) failed refresh of the revoked token.
  assert.ok(pageErrors.every((e) => /Invalid Refresh Token/.test(e)), `unexpected page errors: ${pageErrors}`);
  console.log('Local date:', today());
  console.log(`\nALL ${results.length} E2E CHECKS PASSED`);
} catch (e) {
  process.exitCode = 1;
  console.error('E2E FAILURE:', e.message);
  console.error('Page errors:', pageErrors.slice(0, 10));
  console.error('Last requests:', fake.log.slice(-8).map((l) => `${l.method} ${l.path}${l.query}`));
  fs.mkdirSync(path.join(root, 'tests/e2e/artifacts'), { recursive: true });
  await page.screenshot({ path: path.join(root, 'tests/e2e/artifacts/failure.png'), fullPage: true }).catch(() => {});
} finally {
  await browser.close();
  server.close();
}

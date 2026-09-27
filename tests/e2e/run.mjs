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
await page.route(`${SUPABASE_URL}/**`, fake.handle);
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
  assert.equal(await page.getByTestId('result-scholar-score').innerText(), Number(sessA.session_score).toFixed(1));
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

  // ---------- Profile, persistence ----------
  await click('CONTINUE JOURNEY');
  await visible('Studied Today');
  await tab('Profile');
  await visible('Signed in as');
  await page.getByText('ada@example.com', { exact: true }).first().waitFor();
  await page.getByText('Physics — Electromagnetism', { exact: true }).first().waitFor({ timeout: 10000 });
  pass('Profile shows the signed-in account and its session history');
  await page.reload();
  await visible('Signed in as');
  await page.getByText('ada@example.com', { exact: true }).first().waitFor();
  pass('Authenticated session persists across a reload');

  const tokenA = await accessToken();
  assert.ok(tokenA, 'session stored');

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
  assert.ok(homeB.includes('Grace Hopper') && !homeB.includes('Ada Lovelace'));
  await tab('Profile');
  await visible('Signed in as');
  await page.getByText('grace@example.com', { exact: true }).first().waitFor();
  const profileB = await page.locator('body').innerText();
  assert.ok(profileB.includes('No study sessions recorded yet.'));
  assert.ok(!profileB.includes('Electromagnetism'));
  await tab('Compete');
  await visible('Your Performance');
  assert.ok((await page.locator('body').innerText()).includes('0 completed sessions'));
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

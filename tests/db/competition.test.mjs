/**
 * Phase 3: Scholar Score progression, leaderboards, seasons, qualification,
 * competition rounds, achievements, opportunity eligibility, friends and
 * challenges — all through the real migrations, RLS and RPCs.
 */
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createTestDb, createUser, asUser, asAnon, answerKey, IDS } from '../helpers/testDb.mjs';
import { flows } from '../helpers/flows.mjs';

const require = createRequire(import.meta.url);
const scoring = require('../../.test-build/lib/scoring.js');

let db;
let F;
const U = {};

const q = async (sql, params = []) => (await db.query(sql, params)).rows;
const as = (uid, sql, params = []) => asUser(db, uid, async (tx) => (await tx.query(sql, params)).rows);
const denied = (promise) => assert.rejects(promise, /permission denied|violates row-level security/i);

async function setProfile(uid, fields) {
  const keys = Object.keys(fields);
  await db.query(
    `UPDATE student_profiles SET ${keys.map((k, i) => `${k} = $${i + 2}`).join(', ')} WHERE user_id = $1`,
    [uid, ...keys.map((k) => fields[k])],
  );
}

/** Deterministic stats for ranking tests (admin write, as the table owner). */
async function setStats(uid, { score, sessions = 5, changedAt = '2026-01-01T00:00:00Z' }) {
  await db.query(
    `UPDATE student_stats SET scholar_score = $2, total_sessions = $3, scholar_score_changed_at = $4 WHERE user_id = $1`,
    [uid, score, sessions, changedAt],
  );
}

async function createSeason(fields = {}) {
  const row = {
    name: 'Test Season',
    starts_at: new Date(Date.now() - 86400000).toISOString(),
    ends_at: new Date(Date.now() + 86400000).toISOString(),
    status: 'published',
    qualification_cutoff_rank: 5000,
    min_season_sessions: 1,
    ...fields,
  };
  const keys = Object.keys(row);
  const [s] = await q(
    `INSERT INTO competition_seasons (${keys.join(',')}) VALUES (${keys.map((_, i) => `$${i + 1}`).join(',')}) RETURNING *`,
    keys.map((k) => row[k]),
  );
  return s;
}

async function createRound(seasonId, fields = {}) {
  const row = {
    season_id: seasonId,
    stage_order: 1,
    name: 'Round',
    entry_rule: 'season_eligible',
    starts_at: new Date(Date.now() - 3600000).toISOString(),
    ends_at: new Date(Date.now() + 3600000).toISOString(),
    status: 'published',
    subject: 'Physics',
    question_count: 5,
    time_limit_sec: 600,
    ...fields,
  };
  const keys = Object.keys(row);
  const [r] = await q(
    `INSERT INTO competition_rounds (${keys.join(',')}) VALUES (${keys.map((_, i) => `$${i + 1}`).join(',')}) RETURNING *`,
    keys.map((k) => row[k]),
  );
  return r;
}

async function answersFor(questions, pattern) {
  const out = [];
  for (const [i, question] of questions.entries()) {
    const key = await answerKey(db, question.id);
    const correctText = key.options[key.correct_index];
    const want = typeof pattern === 'function' ? pattern(i) : pattern[i];
    out.push({
      question_id: question.id,
      chosen_display_index: want ? question.options.indexOf(correctText) : question.options.findIndex((o) => o !== correctText),
    });
  }
  return out;
}

const overview = (uid) => F.call(uid, `SELECT public.get_competition_overview() AS r`);
const leaderboard = (uid, scope) => F.call(uid, `SELECT public.get_leaderboard($1, 50) AS r`, [scope]);

before(async () => {
  db = await createTestDb();
  F = flows(db);
  for (const [key, name] of [['A', 'Amina'], ['B', 'Bola'], ['C', 'Chen'], ['D', 'Dana'], ['E', 'Eve']]) {
    U[key] = await createUser(db, `${key.toLowerCase()}@example.com`, name);
  }
  await setProfile(U.A, { country: 'Nigeria', country_code: 'NG' });
  await setProfile(U.B, { country: 'Nigeria', country_code: 'NG' });
  await setProfile(U.C, { country: 'Kenya', country_code: 'KE' });
});

test('Scholar Score: derived from completed sessions with an evidence factor (parity with lib/scoring.ts)', async () => {
  const scores = [];
  for (let i = 1; i <= 6; i++) {
    const { result } = await F.completeSession(U.A, { pattern: () => true });
    scores.push(Number(result.scholar_score_after));
    const sessions = await as(U.A, `SELECT session_score, focus_component, mastery_component, mastery_pct FROM study_sessions WHERE completed ORDER BY ended_at DESC`);
    const ts = scoring.calculateScholarScore(sessions.map((s) => ({
      session_score: Number(s.session_score), focus_component: Number(s.focus_component),
      mastery_component: Number(s.mastery_component), mastery_pct: Number(s.mastery_pct),
    })));
    assert.ok(Math.abs(ts - Number(result.scholar_score_after)) <= 0.1, `session ${i}: sql ${result.scholar_score_after} ts ${ts}`);
  }
  // 20%, 40%, … until five sessions, then full credit.
  const [stats] = await as(U.A, `SELECT * FROM student_stats`);
  assert.ok(scores[0] < scores[1] && scores[1] < scores[2] && scores[3] < scores[4]);
  assert.equal(stats.evidence_sessions, 5);
  assert.equal(Number(stats.scholar_score), Number(stats.performance_score));
  assert.ok(Math.abs(scores[0] - Number(stats.performance_score) * 0.2) <= 0.2);
  await denied(as(U.A, `UPDATE student_stats SET scholar_score = 100, performance_score = 100`));
  await denied(as(U.A, `UPDATE student_profiles SET account_status = 'active'`));
  await as(U.A, `UPDATE student_profiles SET show_on_leaderboards = true WHERE user_id = $1`, [U.A]);
});

test('Leaderboards: deterministic global ranking, national filtering, public fields only', async () => {
  await F.completeSession(U.B, { pattern: [true, true, true, false, false] });
  await F.completeSession(U.C, { pattern: [true, false, false, false, false] });
  const global = await leaderboard(U.B, 'global');
  assert.deepEqual(global.map((r) => r.display_name), ['Amina', 'Bola', 'Chen']);
  assert.deepEqual(global.map((r) => r.rank), [1, 2, 3]);
  for (const row of global) {
    assert.deepEqual(Object.keys(row).sort(), ['country', 'country_code', 'display_name', 'is_me', 'rank', 'scholar_score', 'sessions']);
  }
  assert.deepEqual(global.map((r) => r.is_me), [false, true, false]);
  assert.deepEqual(await leaderboard(U.B, 'global'), global, 'stable between refreshes');

  const national = await leaderboard(U.B, 'national');
  assert.deepEqual(national.map((r) => [r.display_name, r.rank]), [['Amina', 1], ['Bola', 2]]);
  const kenya = await leaderboard(U.C, 'national');
  assert.deepEqual(kenya.map((r) => [r.display_name, r.rank]), [['Chen', 1]]);
  await assert.rejects(leaderboard(U.E, 'national'), /Set your country/);

  // Students with no sessions, hidden, suspended or disqualified are excluded.
  assert.ok(!global.some((r) => r.display_name === 'Dana'));
  await setProfile(U.C, { show_on_leaderboards: false });
  assert.deepEqual((await leaderboard(U.A, 'global')).map((r) => r.display_name), ['Amina', 'Bola']);
  await setProfile(U.C, { show_on_leaderboards: true, account_status: 'suspended' });
  assert.deepEqual((await leaderboard(U.A, 'global')).map((r) => r.display_name), ['Amina', 'Bola']);
  await setProfile(U.C, { account_status: 'active' });

  const ov = await overview(U.B);
  assert.deepEqual([ov.standing.global_rank, ov.standing.global_field, ov.standing.national_rank, ov.standing.national_field], [2, 3, 2, 2]);
  await denied(asAnon(db, (tx) => tx.query(`SELECT public.get_leaderboard('global', 10)`)));
});

test('Ranking tie-breakers: score, then sessions, then who reached the score first', async () => {
  const tdb = await createTestDb();
  const ids = [];
  for (const n of ['P', 'Q', 'R', 'S']) ids.push(await createUser(tdb, `${n}@t.com`, n));
  const set = (uid, score, sessions, at) => tdb.query(
    `UPDATE student_stats SET scholar_score = $2, total_sessions = $3, scholar_score_changed_at = $4 WHERE user_id = $1`, [uid, score, sessions, at]);
  await set(ids[0], 80, 5, '2026-03-01');
  await set(ids[1], 80, 7, '2026-03-05');
  await set(ids[2], 80, 7, '2026-03-02');
  await set(ids[3], 90, 1, '2026-03-09');
  const rows = await asUser(tdb, ids[0], async (tx) => (await tx.query(`SELECT public.get_leaderboard('global', 10) AS r`)).rows[0].r);
  assert.deepEqual(rows.map((r) => r.display_name), ['S', 'R', 'Q', 'P']);
});

test('Friends: requests by code, accept/decline, isolation, friends leaderboard', async () => {
  const code = async (uid) => (await as(uid, `SELECT friend_code FROM student_profiles`))[0].friend_code;
  const aCode = await code(U.A);
  const cCode = await code(U.C);
  assert.match(aCode, /^[0-9A-F]{10}$/);
  await assert.rejects(F.call(U.A, `SELECT public.send_friend_request($1) AS r`, [aCode]), /own friend code/);
  await assert.rejects(F.call(U.A, `SELECT public.send_friend_request('NOPE') AS r`), /No student found/);
  const req = await F.call(U.A, `SELECT public.send_friend_request($1) AS r`, [cCode]);
  await assert.rejects(F.call(U.A, `SELECT public.send_friend_request($1) AS r`, [cCode]), /already pending/);

  const incoming = await F.call(U.C, `SELECT public.get_friends() AS r`);
  assert.deepEqual(incoming.map((f) => [f.display_name, f.direction]), [['Amina', 'incoming']]);
  assert.equal(incoming[0].scholar_score, null, 'no stats before acceptance');
  assert.deepEqual(Object.keys(incoming[0]).sort(), ['country_code', 'direction', 'display_name', 'friendship_id', 'scholar_score', 'status', 'streak']);
  // Only the addressee can respond; others cannot see or touch it.
  await assert.rejects(asUser(db, U.B, (tx) => tx.query(`SELECT public.respond_friend_request($1, true)`, [req.friendship_id])), /not found/);
  await assert.rejects(asUser(db, U.A, (tx) => tx.query(`SELECT public.respond_friend_request($1, true)`, [req.friendship_id])), /not found/);
  assert.deepEqual(await F.call(U.B, `SELECT public.get_friends() AS r`), []);
  await denied(as(U.A, `SELECT * FROM friendships`));
  await denied(as(U.A, `INSERT INTO friendships (requester_id, addressee_id, status) VALUES ($1, $2, 'accepted')`, [U.A, U.B]));

  await asUser(db, U.C, (tx) => tx.query(`SELECT public.respond_friend_request($1, true)`, [req.friendship_id]));
  const friends = await F.call(U.A, `SELECT public.get_friends() AS r`);
  assert.equal(friends[0].direction, 'friends');
  assert.ok(Number(friends[0].scholar_score) > 0);
  const board = await leaderboard(U.A, 'friends');
  assert.deepEqual(board.map((r) => [r.display_name, r.rank, r.is_me]), [['Amina', 1, true], ['Chen', 2, false]]);
  assert.deepEqual((await leaderboard(U.B, 'friends')).map((r) => r.display_name), ['Bola'], 'B only sees self');

  // Decline + remove.
  const bCode = await code(U.B);
  const r2 = await F.call(U.E, `SELECT public.send_friend_request($1) AS r`, [bCode]);
  await asUser(db, U.B, (tx) => tx.query(`SELECT public.respond_friend_request($1, false)`, [r2.friendship_id]));
  assert.deepEqual(await F.call(U.E, `SELECT public.get_friends() AS r`), []);
  const r3 = await F.call(U.E, `SELECT public.send_friend_request($1) AS r`, [aCode]);
  await asUser(db, U.A, (tx) => tx.query(`SELECT public.respond_friend_request($1, true)`, [r3.friendship_id]));
  await asUser(db, U.E, (tx) => tx.query(`SELECT public.remove_friend($1)`, [r3.friendship_id]));
  assert.ok(!(await F.call(U.A, `SELECT public.get_friends() AS r`)).some((f) => f.display_name === 'Eve'));
});

test('Challenges: creation, invitation, progress from real sessions, isolation', async () => {
  const [friendship] = (await F.call(U.A, `SELECT public.get_friends() AS r`)).filter((f) => f.display_name === 'Chen');
  const bogus = '00000000-0000-0000-0000-000000000000';
  await assert.rejects(
    F.call(U.A, `SELECT public.create_study_challenge('x', 'sessions', 3, NULL, 7, $1::uuid[]) AS r`, [`{${bogus}}`]),
    /only invite your friends/,
  );
  const created = await F.call(U.A,
    `SELECT public.create_study_challenge('Physics week', 'sessions', 2, $1, 7, $2::uuid[]) AS r`,
    [IDS.physics, `{${friendship.friendship_id}}`]);
  let mine = await F.call(U.C, `SELECT public.get_my_challenges() AS r`);
  assert.equal(mine.length, 1);
  assert.equal(mine[0].my_status, 'invited');
  assert.deepEqual(await F.call(U.B, `SELECT public.get_my_challenges() AS r`), [], 'non-participants see nothing');
  await denied(as(U.B, `SELECT * FROM study_challenges`));
  await assert.rejects(asUser(db, U.B, (tx) => tx.query(`SELECT public.respond_study_challenge($1, true)`, [created.challenge_id])), /not found/);

  await asUser(db, U.C, (tx) => tx.query(`SELECT public.respond_study_challenge($1, true)`, [created.challenge_id]));
  await F.completeSession(U.C, { pattern: () => true });
  mine = await F.call(U.C, `SELECT public.get_my_challenges() AS r`);
  const me = mine[0].participants.find((p) => p.is_me);
  assert.equal(me.progress, 1);
  assert.equal(me.reached, false);
  await F.completeSession(U.C, { pattern: () => true });
  mine = await F.call(U.C, `SELECT public.get_my_challenges() AS r`);
  assert.equal(mine[0].participants.find((p) => p.is_me).reached, true);
  assert.equal(mine[0].participants.find((p) => !p.is_me).progress, 0, 'creator made no sessions since the start');

  await assert.rejects(asUser(db, U.C, (tx) => tx.query(`SELECT public.finish_study_challenge($1)`, [created.challenge_id])), /Only the creator/);
  await asUser(db, U.A, (tx) => tx.query(`SELECT public.finish_study_challenge($1)`, [created.challenge_id]));
  assert.equal((await F.call(U.A, `SELECT public.get_my_challenges() AS r`))[0].state, 'finished');
});

let season;
let round1;
let low; // the season-ranked student in third place (outside a cutoff of 2)

test('Seasons: active/upcoming/ended phases and season participation only while active', async () => {
  const past = await createSeason({ name: 'Past', starts_at: '2025-01-01T00:00:00Z', ends_at: '2025-06-01T00:00:00Z' });
  const future = await createSeason({ name: 'Future', starts_at: new Date(Date.now() + 30 * 86400000).toISOString(), ends_at: new Date(Date.now() + 60 * 86400000).toISOString() });
  await createSeason({ name: 'Hidden draft', status: 'draft' });
  season = await createSeason({ name: 'SCHOLAR Test Season', qualification_cutoff_rank: 2, min_season_sessions: 1 });
  await F.completeSession(U.A, { pattern: () => true });
  await F.completeSession(U.B, { pattern: [true, true, true, false, false] });
  await F.completeSession(U.C, { pattern: [true, false, false, false, false] });
  const participants = await q(`SELECT season_id, count(*)::int AS n FROM season_participants GROUP BY season_id`);
  assert.deepEqual(participants.map((p) => p.season_id), [season.id], 'only the active season counts sessions');
  const ov = await overview(U.A);
  assert.equal(ov.season.name, 'SCHOLAR Test Season');
  assert.equal(ov.season.phase, 'active');
  const phases = await as(U.A, `SELECT name, public.scholar_phase(status, starts_at, ends_at) AS phase FROM competition_seasons ORDER BY name`).catch(() => null);
  assert.equal(phases, null, 'internal helpers are not callable by students');
  const visible = await as(U.A, `SELECT name FROM competition_seasons ORDER BY name`);
  assert.deepEqual(visible.map((s) => s.name), ['Future', 'Past', 'SCHOLAR Test Season'], 'drafts are hidden');
  void past; void future;
});

test('Qualification: Top-N live status, forming when the field is small, server-side finalization', async () => {
  const statuses = {};
  for (const k of ['A', 'B', 'C']) statuses[k] = (await overview(U[k])).season.my;
  assert.deepEqual(Object.values(statuses).map((x) => x.season_rank).sort(), [1, 2, 3]);
  low = Object.keys(statuses).find((k) => statuses[k].season_rank === 3);
  for (const [k, st] of Object.entries(statuses)) {
    assert.equal(st.field_size, 3);
    assert.equal(st.status, st.season_rank <= 2 ? 'qualifying' : 'outside_cutoff', `${k}`);
  }
  assert.ok(Number(statuses[low].points_to_cutoff) > 0);
  assert.equal(statuses[low].cutoff_score !== null, true);
  let a = statuses.A;
  const d = (await overview(U.D)).season.my;
  assert.equal(d.status, 'building_eligibility');

  await db.query(`UPDATE competition_seasons SET qualification_cutoff_rank = 5000 WHERE id = $1`, [season.id]);
  a = (await overview(U.A)).season.my;
  assert.equal(a.status, 'forming', 'fewer students than the cutoff: the competition is still forming');
  await db.query(`UPDATE competition_seasons SET qualification_cutoff_rank = 2 WHERE id = $1`, [season.id]);

  // Students cannot qualify themselves or finalize.
  await denied(as(U[low], `INSERT INTO season_qualifications (season_id, user_id, final_rank, field_size, final_scholar_score, status) VALUES ($1, $2, 1, 1, 99, 'qualified')`, [season.id, U[low]]));
  await denied(as(U.C, `UPDATE competition_seasons SET qualification_cutoff_rank = 100`));
  await denied(asUser(db, U.C, (tx) => tx.query(`SELECT public.finalize_competition_season($1)`, [season.id])));
  await assert.rejects(db.query(`SELECT public.finalize_competition_season($1)`, [season.id]), /not ended/);
});

test('Competition round: eligibility, server grading, duplicate-safe submission, no client writes', async () => {
  round1 = await createRound(season.id, { name: 'Round 1', advance_top_n: 1 });
  const ovD = await overview(U.D);
  assert.equal(ovD.rounds[0].can_enter, false);
  await assert.rejects(F.call(U.D, `SELECT public.start_competition_round($1) AS r`, [round1.id]), /Only students ranked in this season/);

  const started = await F.call(U.A, `SELECT public.start_competition_round($1) AS r`, [round1.id]);
  assert.equal(started.questions.length, 5);
  for (const qq of started.questions) assert.deepEqual(Object.keys(qq).sort(), ['difficulty', 'id', 'options', 'question', 'topic']);
  const resumed = await F.call(U.A, `SELECT public.start_competition_round($1) AS r`, [round1.id]);
  assert.equal(resumed.resumed, true);
  assert.deepEqual(resumed.questions, started.questions, 'resuming returns the same questions and order');

  await denied(as(U.A, `SELECT * FROM competition_entries`));
  await denied(as(U.A, `UPDATE competition_entries SET score = 100`));
  await assert.rejects(F.call(U.A, `SELECT public.submit_competition_round($1, '[]'::jsonb) AS r`, [round1.id]), /every question/);

  const answers = (await answersFor(started.questions, [true, true, true, true, false])).map((r) => ({ ...r, is_correct: true, score: 100 }));
  const res = await F.call(U.A, `SELECT public.submit_competition_round($1, $2::jsonb) AS r`, [round1.id, JSON.stringify(answers)]);
  assert.equal(res.status, 'submitted');
  assert.equal(res.correct, 4);
  assert.ok(Number(res.score) < 100, 'score computed from graded answers, not client claims');
  const dup = await F.call(U.A, `SELECT public.submit_competition_round($1, $2::jsonb) AS r`, [round1.id, JSON.stringify(await answersFor(started.questions, () => true))]);
  assert.deepEqual(dup, res, 'duplicate submission returns the stored result');
  await assert.rejects(F.call(U.A, `SELECT public.start_competition_round($1) AS r`, [round1.id]), /already taken part/);

  const b = await F.call(U.B, `SELECT public.start_competition_round($1) AS r`, [round1.id]);
  const bRes = await F.call(U.B, `SELECT public.submit_competition_round($1, $2::jsonb) AS r`, [round1.id, JSON.stringify(await answersFor(b.questions, () => true))]);
  assert.equal(bRes.provisional_rank, 1);
  const board = await F.call(U.C, `SELECT public.get_round_leaderboard($1, 10) AS r`, [round1.id]);
  assert.deepEqual(board.map((r) => [r.display_name, r.rank]), [['Bola', 1], ['Amina', 2]]);
  for (const row of board) assert.deepEqual(Object.keys(row).sort(), ['advanced', 'country_code', 'display_name', 'is_me', 'rank', 'score', 'time_taken_sec']);

  // Expired attempt: past the deadline the submission is refused and marked expired.
  const cStart = await F.call(U.C, `SELECT public.start_competition_round($1) AS r`, [round1.id]);
  await db.query(`UPDATE competition_entries SET deadline_at = now() - interval '5 minutes', started_at = now() - interval '20 minutes' WHERE user_id = $1`, [U.C]);
  const late = await F.call(U.C, `SELECT public.submit_competition_round($1, $2::jsonb) AS r`, [round1.id, JSON.stringify(await answersFor(cStart.questions, () => true))]);
  assert.equal(late.status, 'expired');
  const history = await F.call(U.A, `SELECT public.get_my_competition_history() AS r`);
  assert.equal(history.entries.length, 1);
  assert.equal(history.entries[0].round_name, 'Round 1');
});

test('Rounds: finalization, advancement and the next stage', async () => {
  await denied(asUser(db, U.A, (tx) => tx.query(`SELECT public.finalize_competition_round($1)`, [round1.id])));
  await db.query(`UPDATE competition_rounds SET starts_at = now() - interval '2 hours', ends_at = now() - interval '1 second' WHERE id = $1`, [round1.id]);
  const fin = (await db.query(`SELECT public.finalize_competition_round($1) AS r`, [round1.id])).rows[0].r;
  assert.equal(fin.ranked, 2);
  const round2 = await createRound(season.id, { stage_order: 2, name: 'Final', entry_rule: 'advanced_from_previous' });
  await assert.rejects(F.call(U.A, `SELECT public.start_competition_round($1) AS r`, [round2.id]), /advanced from the previous round/);
  const final = await F.call(U.B, `SELECT public.start_competition_round($1) AS r`, [round2.id]);
  assert.ok(final.questions.length > 0);
  const history = await F.call(U.B, `SELECT public.get_my_competition_history() AS r`);
  const r1 = history.entries.find((e) => e.round_name === 'Round 1');
  assert.deepEqual([r1.final_rank, r1.advanced], [1, true]);
});

test('Season finalization: qualified vs not qualified, qualifier achievement, qualified-only rounds', async () => {
  await db.query(`UPDATE competition_seasons SET ends_at = now() - interval '1 second' WHERE id = $1`, [season.id]);
  const fin = (await db.query(`SELECT public.finalize_competition_season($1) AS r`, [season.id])).rows[0].r;
  assert.deepEqual(fin, { field_size: 3, qualified: 2 });
  const hist = await F.call(U.A, `SELECT public.get_my_competition_history() AS r`);
  assert.deepEqual(hist.qualifications.map((x) => [x.season_name, x.status]), [['SCHOLAR Test Season', 'qualified']]);
  assert.equal((await overview(U.A)).season.name, 'Future', 'the next season becomes current once this one is finalized');
  const quals = await as(U[low], `SELECT status, final_rank FROM season_qualifications`);
  assert.deepEqual(quals, [{ status: 'not_qualified', final_rank: 3 }]);
  const earned = await as(U.A, `SELECT a.code FROM student_achievements sa JOIN achievements a ON a.id = sa.achievement_id ORDER BY a.code`);
  assert.ok(earned.map((e) => e.code).includes('season_qualifier'));
  assert.ok(!(await as(U[low], `SELECT a.code FROM student_achievements sa JOIN achievements a ON a.id = sa.achievement_id`)).some((e) => e.code === 'season_qualifier'));
  await assert.rejects(db.query(`SELECT public.finalize_competition_season($1)`, [season.id]), /Only a published season/);
});

test('Achievements: awarded only from server-side conditions', async () => {
  const codes = async (uid) => (await as(uid, `SELECT a.code FROM student_achievements sa JOIN achievements a ON a.id = sa.achievement_id ORDER BY a.code`)).map((r) => r.code);
  const a = await codes(U.A);
  for (const c of ['first_competition', 'first_perfect', 'first_session', 'season_qualifier']) assert.ok(a.includes(c), `A missing ${c}`);
  assert.ok(!a.includes('top10_national'), 'rank achievements need a field larger than the rank');
  assert.ok(!a.includes('streak_7'), 'no 7-day streak happened');
  const d = await codes(U.D);
  assert.deepEqual(d, []);
  await denied(as(U.D, `INSERT INTO student_achievements (achievement_id, user_id) SELECT id, $1 FROM achievements WHERE code = 'streak_7'`, [U.D]));
  await denied(asUser(db, U.D, (tx) => tx.query(`SELECT public.scholar_award_achievements($1)`, [U.D])));
  const catalogue = await as(U.D, `SELECT code FROM achievements WHERE active ORDER BY sort_order`);
  assert.equal(catalogue.length, 8);
  // 100 questions: A has answered 5 per session; add sessions until the threshold.
  const answered = Number((await q(`SELECT count(*) FROM assessment_answers WHERE user_id = $1`, [U.A]))[0].count);
  assert.equal(a.includes('questions_100'), answered >= 100);
});

test('Opportunities: eligibility from stage, country, score, mastery, subjects, qualification and deadline', async () => {
  const insert = (o) => q(
    `INSERT INTO opportunities (title, provider, provider_type, opportunity_type, educational_stage, countries, subjects,
       min_scholar_score, min_mastery, deadline, status, required_season_id, is_demo)
     VALUES ($1, 'Provider', $2, 'Scholarship', $3, $4, $5, $6, $7, $8, $9, $10, false)`,
    [o.title, o.provider_type ?? 'partner', o.stage ?? null, o.countries ?? null, o.subjects ?? null, o.minScore ?? 0,
     o.minMastery ?? 0, o.deadline ?? null, o.status ?? 'open', o.season ?? null]);
  await insert({ title: 'Open to all' });
  await insert({ title: 'Stage: university', stage: 'university' });
  await insert({ title: 'Kenya only', countries: ['Kenya'] });
  await insert({ title: 'Nigeria only', countries: ['NG'] });
  const aScore = Number((await q(`SELECT scholar_score FROM student_stats WHERE user_id = $1`, [U.A]))[0].scholar_score);
  await insert({ title: 'Needs 99 score', minScore: aScore + 0.5 });
  await insert({ title: 'Needs 50 mastery', minMastery: 50 });
  await insert({ title: 'Economics students', subjects: ['Economics'] });
  await insert({ title: 'Physics students', subjects: ['Physics'] });
  await insert({ title: 'Season qualifiers', season: season.id });
  await insert({ title: 'Expired', deadline: '2020-01-01' });
  await insert({ title: 'Closed', status: 'closed' });
  await insert({ title: 'Draft', status: 'draft' });
  await insert({ title: 'SCHOLAR Fund', provider_type: 'scholar_funded' });

  const byTitle = async (uid) => Object.fromEntries((await F.call(uid, `SELECT public.get_my_opportunities() AS r`)).map((o) => [o.title, o]));
  const a = await byTitle(U.A);
  assert.ok(!('Expired' in a) && !('Closed' in a) && !('Draft' in a), 'expired/closed/draft are not shown');
  assert.equal(a['Open to all'].eligibility, 'eligible');
  assert.equal(a['Stage: university'].eligibility, 'not_eligible');
  assert.equal(a['Kenya only'].eligibility, 'not_eligible');
  assert.equal(a['Nigeria only'].eligibility, 'eligible');
  assert.equal(a['Needs 99 score'].eligibility, 'not_eligible');
  assert.deepEqual(a['Needs 99 score'].checks.map((c) => [c.criterion, c.status]), [['scholar_score', 'not_met']]);
  assert.equal(a['Needs 50 mastery'].eligibility, 'eligible');
  assert.equal(a['Economics students'].eligibility, 'may_be_eligible');
  assert.equal(a['Physics students'].eligibility, 'eligible');
  assert.equal(a['Season qualifiers'].eligibility, 'eligible');
  assert.equal(a['SCHOLAR Fund'].is_scholar_funded, true);
  assert.equal(a['Open to all'].is_scholar_funded, false);

  const c = await byTitle(U.C);
  assert.equal(c['Kenya only'].eligibility, 'eligible');
  assert.equal((await byTitle(U[low]))['Season qualifiers'].eligibility, 'not_eligible', 'not qualified → not eligible');
  const e = await byTitle(U.E);
  assert.equal(e['Kenya only'].eligibility, 'may_be_eligible', 'unknown country → may be eligible');

  // Eligibility follows real data: a profile change flips the stage check.
  await as(U.A, `UPDATE student_profiles SET educational_stage = 'university' WHERE user_id = $1`, [U.A]);
  assert.equal((await byTitle(U.A))['Stage: university'].eligibility, 'eligible');
  await denied(as(U.A, `UPDATE opportunities SET min_scholar_score = 0`));
  await denied(as(U.A, `INSERT INTO opportunity_selections (opportunity_id, user_id, status) SELECT id, $1, 'awarded' FROM opportunities LIMIT 1`, [U.A]));
});

test('Regression: Pro cannot be self-granted and anonymous users have no access to Phase 3 RPCs', async () => {
  await denied(as(U.A, `UPDATE student_profiles SET is_pro = true WHERE user_id = $1`, [U.A]));
  for (const sql of [
    `SELECT public.get_competition_overview()`,
    `SELECT public.get_my_opportunities()`,
    `SELECT public.get_friends()`,
    `SELECT public.get_my_challenges()`,
    `SELECT public.send_friend_request('X')`,
  ]) {
    await denied(asAnon(db, (tx) => tx.query(sql)));
  }
  for (const table of ['competition_entries', 'season_participants', 'friendships', 'study_challenges', 'study_challenge_participants']) {
    await denied(asAnon(db, (tx) => tx.query(`SELECT * FROM ${table}`)));
  }
});

/**
 * Phase 2 database security & trusted-scoring regression tests.
 * Runs every migration against real Postgres (PGlite) with Supabase-style
 * roles, then exercises RLS and the scoring RPCs as different users.
 */
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import {
  createTestDb,
  createUser,
  asUser,
  asAnon,
  ageRun,
  chooseAnswers,
  IDS,
} from '../helpers/testDb.mjs';

const require = createRequire(import.meta.url);
const scoring = require('../../.test-build/lib/scoring.js');

const TZ = 'America/Los_Angeles';
let db;
let userA;
let userB;

async function call(uid, sql, params = []) {
  return asUser(db, uid, async (tx) => (await tx.query(sql, params)).rows[0].r);
}

async function startRun(uid, { subject = IDS.physics, topic = IDS.electromagnetism, mode = 'pomodoro', planned = 25 } = {}) {
  return call(uid, `SELECT public.start_study_session($1, $2, $3, $4) AS r`, [subject, topic, mode, planned]);
}
async function startAssessment(uid, runId, kind = 'completion', topic = 'Electromagnetism') {
  return call(uid, `SELECT public.start_assessment($1, $2, $3) AS r`, [runId, kind, topic]);
}
async function grade(uid, attemptId, responses) {
  return call(uid, `SELECT public.grade_assessment($1, $2::jsonb) AS r`, [attemptId, JSON.stringify(responses)]);
}
async function record(uid, runId, timing, tz = TZ) {
  return call(uid, `SELECT public.record_study_session($1, $2::jsonb, $3) AS r`, [runId, JSON.stringify(timing), tz]);
}

/** A full legitimate session: start → (time passes) → assess → grade → record. */
async function completeSession(uid, {
  pattern = [true, true, true, true, false],
  mode = 'pomodoro',
  planned = 25,
  subject = IDS.physics,
  topic = IDS.electromagnetism,
  topicName = 'Electromagnetism',
  timing,
} = {}) {
  const run = await startRun(uid, { subject, topic, mode, planned });
  const plannedSec = run.planned_duration_min * 60;
  await ageRun(db, run.run_id, plannedSec + run.break_min * 60 + 30);
  const assessment = await startAssessment(uid, run.run_id, 'completion', topicName);
  const graded = await grade(uid, assessment.attempt_id, await chooseAnswers(db, assessment, pattern));
  const result = await record(uid, run.run_id, timing ?? {
    actual_study_sec: plannedSec,
    paused_sec: 0,
    break_sec: run.break_min * 60,
    check_ins: Math.floor(plannedSec / 300),
    exit_attempts: 0,
  });
  return { run, assessment, graded, result };
}

async function expectDenied(promise, pattern = /permission denied|violates row-level security/i) {
  await assert.rejects(promise, pattern);
}

before(async () => {
  db = await createTestDb();
  userA = await createUser(db, 'a@example.com', 'Student A');
  userB = await createUser(db, 'b@example.com', 'Student B');
});

test('migrations: new users get their own profile and an empty academic record', async () => {
  const profile = await asUser(db, userA, async (tx) => (await tx.query(`SELECT * FROM student_profiles`)).rows);
  assert.equal(profile.length, 1);
  assert.equal(profile[0].display_name, 'Student A');
  assert.equal(profile[0].is_pro, false);
  const stats = await asUser(db, userA, async (tx) => (await tx.query(`SELECT * FROM student_stats`)).rows);
  assert.equal(stats.length, 1);
  assert.equal(Number(stats[0].scholar_score), 0);
  assert.equal(stats[0].streak, 0);
  const sessions = await asUser(db, userA, async (tx) => (await tx.query(`SELECT * FROM study_sessions`)).rows);
  assert.equal(sessions.length, 0, 'legacy/demo sessions must not appear in a new account');
});

test('1. anonymous users cannot read private student records or call RPCs', async () => {
  for (const table of [
    'student_profiles', 'student_stats', 'study_sessions', 'assessment_answers', 'mastery_records',
    'student_achievements', 'friends', 'challenges', 'app_settings', 'question_bank', 'assessment_attempts',
  ]) {
    await expectDenied(asAnon(db, (tx) => tx.query(`SELECT * FROM ${table}`)), /permission denied/i);
  }
  await expectDenied(
    asAnon(db, (tx) => tx.query(`SELECT public.start_study_session($1, NULL, 'pomodoro', 25)`, [IDS.physics])),
    /permission denied/i,
  );
  await expectDenied(
    asAnon(db, (tx) => tx.query(`SELECT public.record_study_session(gen_random_uuid(), '{}'::jsonb, 'UTC')`)),
    /permission denied/i,
  );
});

test('14. a legitimate authenticated study session saves with server-computed results', async () => {
  const { graded, result } = await completeSession(userA, { pattern: [true, true, true, true, false] });
  assert.equal(graded.correct, 4);
  assert.equal(graded.total, 5);
  assert.equal(result.completed, true);
  assert.equal(result.end_reason, 'completed');
  assert.equal(Number(result.focus), 30);
  const [session] = await asUser(db, userA, async (tx) =>
    (await tx.query(`SELECT * FROM study_sessions WHERE id = $1`, [result.session_id])).rows);
  assert.equal(session.user_id, userA);
  assert.equal(session.actual_duration_sec, 1500);
  assert.equal(session.break_duration_sec, 300);
  assert.equal(session.study_mode, 'pomodoro');
  assert.equal(session.engine_version, 2);
  assert.equal(session.streak_after, 1);
  assert.equal(Number(session.scholar_score_before), 0);
  // Phase 3: Scholar = Performance × min(1, sessions / 5) → one session counts 20%.
  assert.equal(Number(session.scholar_score_after), Math.round(Number(session.session_score) * 0.2 * 10) / 10);
  const answers = await asUser(db, userA, async (tx) =>
    (await tx.query(`SELECT * FROM assessment_answers WHERE session_id = $1 ORDER BY position`, [result.session_id])).rows);
  assert.equal(answers.length, 5);
  assert.equal(answers.filter((a) => a.is_correct).length, 4);
  assert.ok(answers.every((a) => a.explanation && a.user_id === userA));
  const mastery = await asUser(db, userA, async (tx) =>
    (await tx.query(`SELECT * FROM mastery_records WHERE session_id = $1`, [result.session_id])).rows);
  assert.equal(mastery.length, 1);
  assert.equal(mastery[0].topic_name, 'Electromagnetism');
  const [stats] = await asUser(db, userA, async (tx) => (await tx.query(`SELECT * FROM student_stats`)).rows);
  assert.equal(stats.total_sessions, 1);
  assert.equal(Number(stats.total_study_seconds), 1500);
  assert.equal(stats.streak, 1);
  assert.equal(Number(stats.scholar_score), Number(session.scholar_score_after));
  assert.equal(Number(stats.performance_score), Number(session.session_score));
  assert.equal(stats.evidence_sessions, 1);
});

test('2. user A cannot read user B private records', async () => {
  await completeSession(userB, { pattern: [true, true, false, false, false] });
  for (const table of ['study_sessions', 'assessment_answers', 'mastery_records', 'student_stats', 'student_profiles', 'study_runs']) {
    const rows = await asUser(db, userA, async (tx) => (await tx.query(`SELECT user_id FROM ${table}`)).rows);
    assert.ok(rows.length > 0, `${table}: A should see own rows`);
    assert.ok(rows.every((r) => r.user_id === userA), `${table}: A saw another user's rows`);
    const direct = await asUser(db, userA, async (tx) =>
      (await tx.query(`SELECT count(*)::int AS n FROM ${table} WHERE user_id = $1`, [userB])).rows[0].n);
    assert.equal(direct, 0, `${table}: A can query B's rows directly`);
  }
});

test('3. user A cannot update user B profile', async () => {
  const res = await asUser(db, userA, (tx) =>
    tx.query(`UPDATE student_profiles SET display_name = 'Hacked' WHERE user_id = $1`, [userB]));
  assert.equal(res.affectedRows ?? 0, 0);
  const { rows } = await db.query(`SELECT display_name FROM student_profiles WHERE user_id = $1`, [userB]);
  assert.equal(rows[0].display_name, 'Student B');
});

test('4. user A cannot insert a study session (for B or for themselves) directly', async () => {
  for (const owner of [userB, userA]) {
    await expectDenied(asUser(db, userA, (tx) => tx.query(
      `INSERT INTO study_sessions (user_id, subject_id, subject_name, planned_duration_min, session_score, completed, engine_version)
       VALUES ($1, $2, 'Physics', 25, 100, true, 2)`, [owner, IDS.physics])));
  }
  const bRun = await startRun(userB);
  await assert.rejects(record(userA, bRun.run_id, { actual_study_sec: 0 }), /Study session not found/);
  await assert.rejects(startAssessment(userA, bRun.run_id, 'prove_it'), /not active/);
});

test('5. user A cannot modify another user\'s academic results (or their own)', async () => {
  const statements = [
    [`UPDATE study_sessions SET session_score = 100 WHERE user_id = $1`, [userB]],
    [`DELETE FROM study_sessions WHERE user_id = $1`, [userB]],
    [`UPDATE mastery_records SET mastery_pct = 100 WHERE user_id = $1`, [userB]],
    [`UPDATE assessment_answers SET is_correct = true WHERE user_id = $1`, [userB]],
    [`INSERT INTO student_achievements (achievement_id, user_id) VALUES ('44444444-0000-0000-0000-000000000001', $1)`, [userB]],
    [`DELETE FROM student_achievements WHERE user_id = $1`, [userB]],
    [`UPDATE leaderboard_entries SET scholar_score = 0`, []],
    [`UPDATE competition_results SET rank = 1, qualified = true`, []],
    [`UPDATE study_sessions SET session_score = 100 WHERE user_id = $1`, [userA]],
    [`UPDATE assessment_answers SET is_correct = true WHERE user_id = $1`, [userA]],
    [`UPDATE mastery_records SET mastery_pct = 100 WHERE user_id = $1`, [userA]],
  ];
  for (const [sql, params] of statements) {
    await expectDenied(asUser(db, userA, (tx) => tx.query(sql, params)));
  }
});

test('6–10. client cannot set Scholar/Mastery/Focus scores, streak or rank', async () => {
  const direct = [
    `UPDATE student_stats SET scholar_score = 100`,
    `UPDATE student_stats SET mastery_score = 70, avg_mastery = 100`,
    `UPDATE student_stats SET focus_score = 30`,
    `UPDATE student_stats SET streak = 365, last_study_date = current_date`,
    `UPDATE student_stats SET total_sessions = 999, total_study_seconds = 999999`,
    `INSERT INTO leaderboard_entries (student_name, scholar_score, scope, is_current_student) VALUES ('me', 100, 'global', true)`,
    `INSERT INTO competition_results (competition_id, student_name, rank, scholar_score, qualified) VALUES ('33333333-0000-0000-0000-000000000001', 'me', 1, 100, true)`,
  ];
  for (const sql of direct) await expectDenied(asUser(db, userA, (tx) => tx.query(sql)));

  // Score fields smuggled into the RPC payload are ignored; results are recomputed.
  const { result } = await completeSession(userB, {
    pattern: [false, false, false, false, false],
    timing: {
      actual_study_sec: 1500, paused_sec: 0, break_sec: 300, check_ins: 5, exit_attempts: 0,
      session_score: 100, focus_score: 30, mastery_score: 70, scholar_score: 100, streak: 99, rank: 1,
    },
  });
  assert.equal(Number(result.mastery), 0, 'mastery comes from graded answers');
  assert.equal(Number(result.session_score), Number(result.focus));
  assert.notEqual(Number(result.scholar_score_after), 100);
  assert.ok(result.streak <= 1);

  // Focus inflation: claiming 25 min of study one minute after starting is rejected.
  const run = await startRun(userB);
  await ageRun(db, run.run_id, 60);
  const a = await startAssessment(userB, run.run_id, 'prove_it');
  await grade(userB, a.attempt_id, await chooseAnswers(db, a, () => true));
  await assert.rejects(
    record(userB, run.run_id, { actual_study_sec: 1500, paused_sec: 0, break_sec: 0, check_ins: 5, exit_attempts: 0 }),
    /exceeds the time/,
  );
  // Honest timing is accepted; the PROVE IT exit is counted even if the client reports none.
  const honest = await record(userB, run.run_id, { actual_study_sec: 55, paused_sec: 0, break_sec: 0, check_ins: 50, exit_attempts: 0 });
  const [s] = await asUser(db, userB, async (tx) =>
    (await tx.query(`SELECT exit_attempts, interaction_count, focus_component FROM study_sessions WHERE id = $1`, [honest.session_id])).rows);
  assert.equal(s.exit_attempts, 1);
  assert.equal(s.interaction_count, 1, 'check-ins are capped to one per 5 minutes studied');
  assert.equal(Number(s.focus_component), scoring.calculateFocusScore({
    plannedStudySec: 1500, actualStudySec: 55, pausedSec: 0, exitAttempts: 1, checkIns: 1,
  }));
});

test('11. client cannot modify is_pro (or timezone); identity fields are editable', async () => {
  await expectDenied(asUser(db, userA, (tx) => tx.query(`UPDATE student_profiles SET is_pro = true WHERE user_id = $1`, [userA])));
  await expectDenied(asUser(db, userA, (tx) => tx.query(`UPDATE student_profiles SET timezone = 'Pacific/Kiritimati'`)));
  await expectDenied(asUser(db, userA, (tx) => tx.query(`INSERT INTO student_profiles (user_id, is_pro) VALUES (gen_random_uuid(), true)`)));
  await asUser(db, userA, (tx) => tx.query(
    `UPDATE student_profiles SET display_name = 'Ada', country = 'Kenya', country_code = 'KE', educational_stage = 'university', next_goal_score = 85 WHERE user_id = $1`,
    [userA]));
  const { rows } = await db.query(`SELECT display_name, country_code, educational_stage, is_pro FROM student_profiles WHERE user_id = $1`, [userA]);
  assert.deepEqual(rows[0], { display_name: 'Ada', country_code: 'KE', educational_stage: 'university', is_pro: false });
  await assert.rejects(asUser(db, userA, (tx) => tx.query(`UPDATE student_profiles SET educational_stage = 'wizard'`)), /check constraint/);
});

test('12. server determines correctness; answer keys are never exposed', async () => {
  await expectDenied(asUser(db, userA, (tx) => tx.query(`SELECT * FROM question_bank`)), /permission denied/i);
  await expectDenied(asUser(db, userA, (tx) => tx.query(`SELECT * FROM assessment_attempts`)), /permission denied/i);
  const run = await startRun(userA);
  const a = await startAssessment(userA, run.run_id, 'prove_it');
  assert.equal(a.questions.length, 5);
  for (const q of a.questions) {
    assert.deepEqual(Object.keys(q).sort(), ['difficulty', 'id', 'options', 'question', 'topic']);
  }
  assert.ok(a.questions.every((q) => q.topic === 'Electromagnetism'), 'topic drives selection');
  // Unanswered or duplicated answers are rejected.
  const answers = await chooseAnswers(db, a, [true, false, true, false, true]);
  await assert.rejects(grade(userA, a.attempt_id, answers.slice(1)), /every question/);
  await assert.rejects(grade(userA, a.attempt_id, [...answers.slice(1), answers[1]]), /every question/);
  await assert.rejects(grade(userA, a.attempt_id, answers.map((r) => ({ ...r, chosen_display_index: 9 }))), /Invalid answer/);
  const graded = await grade(userA, a.attempt_id, answers.map((r) => ({ ...r, is_correct: true, correct_index: r.chosen_display_index })));
  assert.equal(graded.correct, 3, 'client-supplied is_correct/correct_index are ignored');
  await assert.rejects(grade(userA, a.attempt_id, answers), /already been submitted/);
});

test('13. server calculates the score with the documented formulas (parity with lib/scoring.ts)', async () => {
  const samples = [];
  for (let planned = 300; planned <= 5400; planned += 700) {
    for (const actual of [0, planned * 0.37, planned * 0.5, planned]) {
      for (const paused of [0, planned * 0.2, planned * 0.6]) {
        for (const exits of [0, 1, 5]) {
          for (const checkIns of [0, 2, 20]) samples.push({ planned, actual: Math.round(actual), paused: Math.round(paused), exits, checkIns });
        }
      }
    }
  }
  for (const s of samples) {
    const { rows } = await db.query(`SELECT public.scholar_focus_score($1, $2, $3, $4, $5) AS f`,
      [s.planned, s.actual, s.paused, s.exits, s.checkIns]);
    const ts = scoring.calculateFocusScore({
      plannedStudySec: s.planned, actualStudySec: s.actual, pausedSec: s.paused, exitAttempts: s.exits, checkIns: s.checkIns,
    });
    assert.ok(Math.abs(Number(rows[0].f) - ts) <= 0.1 + 1e-9, `focus mismatch ${JSON.stringify(s)}: sql=${rows[0].f} ts=${ts}`);
  }
  // Scholar Score = recency-weighted mean of session scores (lib/scoring.ts).
  const sessions = await asUser(db, userA, async (tx) =>
    (await tx.query(`SELECT session_score, focus_component, mastery_component, mastery_pct FROM study_sessions WHERE completed ORDER BY ended_at DESC`)).rows);
  const [stats] = await asUser(db, userA, async (tx) => (await tx.query(`SELECT * FROM student_stats`)).rows);
  const summary = scoring.calculatePerformanceSummary(sessions.map((s) => ({
    session_score: Number(s.session_score), focus_component: Number(s.focus_component),
    mastery_component: Number(s.mastery_component), mastery_pct: Number(s.mastery_pct),
  })));
  assert.equal(Number(stats.scholar_score), summary.scholarScore);
  assert.equal(Number(stats.focus_score), summary.focusScore);
  assert.equal(Number(stats.mastery_score), summary.masteryScore);
});

test('15. a legitimate PROVE IT pass saves as completed', async () => {
  const run = await startRun(userA, { subject: IDS.math, topic: IDS.calculus, mode: 'exam_sprint', planned: 999 });
  assert.equal(run.planned_duration_min, 90, 'planned duration is fixed by the mode, not the client');
  await ageRun(db, run.run_id, 600);
  const a = await startAssessment(userA, run.run_id, 'prove_it', 'Calculus');
  const g = await grade(userA, a.attempt_id, await chooseAnswers(db, a, () => true));
  assert.equal(g.passed, true);
  const r = await record(userA, run.run_id, { actual_study_sec: 600, paused_sec: 0, break_sec: 0, check_ins: 2, exit_attempts: 1 });
  assert.equal(r.end_reason, 'prove_it_passed');
  assert.equal(r.completed, true);
  // Idempotent: recording again returns the same session, no duplicate.
  const again = await record(userA, run.run_id, { actual_study_sec: 600 });
  assert.equal(again.session_id, r.session_id);
  assert.equal(again.already_recorded, true);
});

test('16. failed PROVE IT: retry allowed, end-early recorded but not counted', async () => {
  const run = await startRun(userA, { subject: IDS.biology, topic: IDS.genetics, mode: 'custom', planned: 10 });
  await ageRun(db, run.run_id, 180);
  const a1 = await startAssessment(userA, run.run_id, 'prove_it', 'Genetics');
  const g1 = await grade(userA, a1.attempt_id, await chooseAnswers(db, a1, () => false));
  assert.equal(g1.passed, false);
  // Returning to study: completion assessment only once the planned time has passed.
  await assert.rejects(startAssessment(userA, run.run_id, 'completion', 'Genetics'), /not been completed/);
  await ageRun(db, run.run_id, 480);
  const a2 = await startAssessment(userA, run.run_id, 'completion', 'Genetics');
  await grade(userA, a2.attempt_id, await chooseAnswers(db, a2, () => true));
  // After a completion assessment is graded, fishing for a better attempt is refused.
  await assert.rejects(startAssessment(userA, run.run_id, 'prove_it', 'Genetics'), /already been assessed/);
  const done = await record(userA, run.run_id, { actual_study_sec: 600, paused_sec: 0, break_sec: 0, check_ins: 2, exit_attempts: 1 });
  assert.equal(done.end_reason, 'completed');

  // End-early path.
  const statsBefore = (await db.query(`SELECT * FROM student_stats WHERE user_id = $1`, [userA])).rows[0];
  const run2 = await startRun(userA, { subject: IDS.physics, topic: IDS.mechanics });
  await ageRun(db, run2.run_id, 120);
  const a3 = await startAssessment(userA, run2.run_id, 'prove_it', 'Mechanics');
  await grade(userA, a3.attempt_id, await chooseAnswers(db, a3, () => false));
  const ended = await record(userA, run2.run_id, { actual_study_sec: 120, paused_sec: 0, break_sec: 0, check_ins: 1, exit_attempts: 1 });
  assert.equal(ended.end_reason, 'prove_it_failed');
  assert.equal(ended.completed, false);
  const statsAfter = (await db.query(`SELECT * FROM student_stats WHERE user_id = $1`, [userA])).rows[0];
  assert.equal(Number(statsAfter.scholar_score), Number(statsBefore.scholar_score));
  assert.equal(statsAfter.total_sessions, statsBefore.total_sessions);
  assert.equal(statsAfter.streak, statsBefore.streak);
});

test('17. session rules: completion before planned time, recording without assessment, invalid timing', async () => {
  const run = await startRun(userA);
  await assert.rejects(startAssessment(userA, run.run_id, 'completion'), /not been completed/);
  await assert.rejects(record(userA, run.run_id, { actual_study_sec: 0 }), /Submit the assessment/);
  await ageRun(db, run.run_id, 1830);
  const a = await startAssessment(userA, run.run_id, 'completion');
  await grade(userA, a.attempt_id, await chooseAnswers(db, a, () => true));
  await assert.rejects(record(userA, run.run_id, { actual_study_sec: 1200, break_sec: 0 }), /not completed/);
  await assert.rejects(record(userA, run.run_id, { actual_study_sec: 1501 }), /Invalid session timing/);
  await assert.rejects(record(userA, run.run_id, { actual_study_sec: 1500, break_sec: 3600 }), /Invalid session timing/);
  await assert.rejects(startRun(userA, { subject: IDS.art, topic: null }), /No assessment is available/);
  await assert.rejects(startRun(userA, { subject: IDS.physics, topic: IDS.calculus }), /does not belong/);
  await assert.rejects(startRun(userA, { mode: 'custom', planned: 0 }), /between 1 and 180/);
});

test('streak: local calendar days, no double counting, reset after a gap', async () => {
  const carol = await createUser(db, 'c@example.com', 'Carol');
  const first = await completeSession(carol);
  assert.equal(first.result.streak, 1);
  const sameDay = await completeSession(carol);
  assert.equal(sameDay.result.streak, 1, 'same day does not double count');
  const today = (await db.query(`SELECT last_study_date::text AS d FROM student_stats WHERE user_id = $1`, [carol])).rows[0].d;
  await db.query(`UPDATE student_stats SET last_study_date = $2::date - 1 WHERE user_id = $1`, [carol, today]);
  assert.equal((await completeSession(carol)).result.streak, 2, 'consecutive day increments');
  await db.query(`UPDATE student_stats SET last_study_date = $2::date - 3 WHERE user_id = $1`, [carol, today]);
  assert.equal((await completeSession(carol)).result.streak, 1, 'gap resets');
});

test('18. a second authenticated user gets a separate profile and history', async () => {
  const dave = await createUser(db, 'd@example.com', 'Dave');
  const profile = await asUser(db, dave, async (tx) => (await tx.query(`SELECT display_name FROM student_profiles`)).rows);
  assert.deepEqual(profile, [{ display_name: 'Dave' }]);
  for (const table of ['study_sessions', 'mastery_records', 'assessment_answers', 'student_achievements', 'friends', 'challenges']) {
    const rows = await asUser(db, dave, async (tx) => (await tx.query(`SELECT 1 FROM ${table}`)).rows);
    assert.equal(rows.length, 0, `${table} should be empty for a new student`);
  }
  const [stats] = await asUser(db, dave, async (tx) => (await tx.query(`SELECT * FROM student_stats`)).rows);
  assert.equal(Number(stats.scholar_score), 0);
  assert.equal(stats.total_sessions, 0);
});

test('reference and demo data are read-only for students; admin data is hidden', async () => {
  for (const table of ['subjects', 'topics', 'achievements', 'opportunities', 'leaderboard_entries', 'competitions', 'competition_results']) {
    const rows = await asUser(db, userA, async (tx) => (await tx.query(`SELECT * FROM ${table}`)).rows);
    assert.ok(rows.length > 0, `${table} readable`);
    await expectDenied(asUser(db, userA, (tx) => tx.query(`DELETE FROM ${table}`)));
  }
  await expectDenied(asUser(db, userA, (tx) => tx.query(`INSERT INTO subjects (name) VALUES ('Hacking')`)));
  await expectDenied(asUser(db, userA, (tx) => tx.query(`SELECT * FROM app_settings`)), /permission denied/i);
  // Internal helpers are not callable by students.
  await expectDenied(asUser(db, userA, (tx) => tx.query(`SELECT public.scholar_refresh_stats($1)`, [userA])), /permission denied/i);
  await expectDenied(asUser(db, userA, (tx) => tx.query(`SELECT public.handle_new_user()`)), /permission denied|trigger functions/i);
});

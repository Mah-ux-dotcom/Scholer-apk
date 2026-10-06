/**
 * Voice practice (Scholar for Alexa+): server-graded, answer key never
 * revealed, rate-limited, and with no effect on any academic data.
 */
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { createTestDb, createUser, asUser, asAnon } from '../helpers/testDb.mjs';
import { flows } from '../helpers/flows.mjs';

let db;
let A;
let B;
const q = async (sql, params = []) => (await db.query(sql, params)).rows;
const rpc = async (uid, sql, params = []) => asUser(db, uid, async (tx) => (await tx.query(sql, params)).rows[0].r);
const question = (uid, subject = null, topic = null) =>
  rpc(uid, `SELECT public.get_practice_question($1, $2) AS r`, [subject, topic]);
const answer = (uid, id, choice) => rpc(uid, `SELECT public.check_practice_answer($1, $2) AS r`, [id, choice]);

async function correctDisplayIndex(attemptId) {
  const [row] = await q(
    `SELECT array_position(a.option_order, qb.correct_index) - 1 AS i
       FROM practice_attempts a JOIN question_bank qb ON qb.id = a.question_id WHERE a.id = $1`,
    [attemptId],
  );
  return row.i;
}

before(async () => {
  db = await createTestDb();
  A = await createUser(db, 'voice-a@example.com', 'Voice A');
  B = await createUser(db, 'voice-b@example.com', 'Voice B');
  await flows(db).completeSession(A);
});

test('topics and questions are served without the answer key', async () => {
  const topics = await rpc(A, `SELECT public.get_practice_topics() AS r`);
  assert.ok(topics.length >= 10 && topics.every((t) => t.subject && t.topic && t.questions > 0));
  const qn = await question(A, 'physics', 'electro');
  assert.equal(qn.subject, 'Physics');
  assert.match(qn.topic, /Electromagnetism/);
  assert.ok(Array.isArray(qn.options) && qn.options.length >= 2);
  const text = JSON.stringify(qn);
  assert.ok(!/correct|explanation/i.test(Object.keys(qn).join(',')), 'no answer fields');
  const [bank] = await q(`SELECT explanation FROM question_bank WHERE question = $1`, [qn.question]);
  assert.ok(!text.includes(bank.explanation), 'explanation never sent');
  // The bank itself stays unreadable to clients.
  await assert.rejects(asUser(db, A, (tx) => tx.query(`SELECT * FROM question_bank`)), /permission denied/);
  await assert.rejects(asUser(db, A, (tx) => tx.query(`SELECT * FROM practice_attempts`)), /permission denied/);
});

test('answers are graded on the server and reveal only correct / not quite', async () => {
  const qn = await question(A, 'Mathematics');
  const right = await correctDisplayIndex(qn.attempt_id);
  const res = await answer(A, qn.attempt_id, right);
  assert.equal(res.correct, true);
  assert.deepEqual(Object.keys(res).sort(), ['correct', 'practice_only', 'today_answered', 'today_correct', 'topic']);
  await assert.rejects(answer(A, qn.attempt_id, right), /already been answered/);
  const qn2 = await question(A, 'Mathematics');
  const wrong = ((await correctDisplayIndex(qn2.attempt_id)) + 1) % qn2.options.length;
  const res2 = await answer(A, qn2.attempt_id, wrong);
  assert.equal(res2.correct, false);
  assert.ok(!('correct_option' in res2) && !('explanation' in res2));
  await assert.rejects(answer(A, (await question(A)).attempt_id, 99), /listed options/);
});

test('students cannot answer or see each other’s practice; anonymous users are refused', async () => {
  const qn = await question(A);
  await assert.rejects(answer(B, qn.attempt_id, 0), /not found/);
  await assert.rejects(asAnon(db, (tx) => tx.query(`SELECT public.get_practice_question()`)), /permission denied/);
  await assert.rejects(asAnon(db, (tx) => tx.query(`SELECT public.get_practice_topics()`)), /permission denied/);
});

test('expired questions cannot be answered; no repeats within 7 days; 20 per day limit', async () => {
  const qn = await question(B);
  await q(`UPDATE practice_attempts SET created_at = now() - interval '31 minutes' WHERE id = $1`, [qn.attempt_id]);
  await assert.rejects(answer(B, qn.attempt_id, 0), /expired/);
  const seen = new Set([qn.question]);
  for (let i = 1; i < 20; i++) {
    const next = await question(B);
    assert.ok(!seen.has(next.question), 'no repeat within 7 days');
    seen.add(next.question);
  }
  await assert.rejects(question(B), /limit of 20/);
});

test('practice never changes Scholar Score or any academic / competitive data', async () => {
  const snap = async () => JSON.stringify(await q(
    `SELECT (SELECT json_agg(s ORDER BY user_id) FROM student_stats s) AS stats,
            (SELECT count(*) FROM study_sessions) AS sessions,
            (SELECT count(*) FROM mastery_records) AS mastery,
            (SELECT count(*) FROM assessment_attempts) AS attempts,
            (SELECT count(*) FROM student_achievements) AS achievements`,
  ));
  const before = await snap();
  for (let i = 0; i < 5; i++) {
    const qn = await question(A);
    await answer(A, qn.attempt_id, await correctDisplayIndex(qn.attempt_id));
  }
  assert.equal(await snap(), before);
  const { rows } = await db.query(
    `SELECT proname, prosrc, proconfig, prosecdef FROM pg_proc
      WHERE proname IN ('get_practice_topics','get_practice_question','check_practice_answer')`,
  );
  assert.equal(rows.length, 3);
  for (const f of rows) {
    assert.equal(f.prosecdef, true);
    assert.deepEqual(f.proconfig, ['search_path=""']);
    assert.doesNotMatch(f.prosrc, /student_stats|study_sessions|mastery_records|assessment_|student_achievements|season_|competition_|marketplace_/);
  }
});

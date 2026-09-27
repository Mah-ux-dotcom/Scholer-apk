/** Shared study/competition flows for database tests (run through the real RPCs). */
import { asUser, ageRun, chooseAnswers, IDS } from './testDb.mjs';

export const TZ = 'America/Los_Angeles';

export function flows(db) {
  const call = (uid, sql, params = []) => asUser(db, uid, async (tx) => (await tx.query(sql, params)).rows[0].r);

  const startRun = (uid, { subject = IDS.physics, topic = IDS.electromagnetism, mode = 'pomodoro', planned = 25 } = {}) =>
    call(uid, `SELECT public.start_study_session($1, $2, $3, $4) AS r`, [subject, topic, mode, planned]);
  const startAssessment = (uid, runId, kind = 'completion', topic = 'Electromagnetism') =>
    call(uid, `SELECT public.start_assessment($1, $2, $3) AS r`, [runId, kind, topic]);
  const grade = (uid, attemptId, responses) =>
    call(uid, `SELECT public.grade_assessment($1, $2::jsonb) AS r`, [attemptId, JSON.stringify(responses)]);
  const record = (uid, runId, timing, tz = TZ) =>
    call(uid, `SELECT public.record_study_session($1, $2::jsonb, $3) AS r`, [runId, JSON.stringify(timing), tz]);

  /** A full legitimate session: start → (time passes) → assess → grade → record. */
  async function completeSession(uid, {
    pattern = [true, true, true, true, false],
    mode = 'pomodoro',
    planned = 25,
    subject = IDS.physics,
    topic = IDS.electromagnetism,
    topicName = 'Electromagnetism',
    checkIns,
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
      check_ins: checkIns ?? Math.floor(plannedSec / 300),
      exit_attempts: 0,
    });
    return { run, assessment, graded, result };
  }

  return { call, startRun, startAssessment, grade, record, completeSession };
}

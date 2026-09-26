import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const I = require('../../.test-build/lib/insights.js');

const session = (o) => ({
  subject_id: 'math', subject_name: 'Mathematics', planned_duration_min: 25, actual_duration_sec: 1500,
  paused_duration_sec: 0, exit_attempts: 0, completed: true, session_score: 80, focus_component: 25,
  mastery_component: 55, mastery_pct: 80, local_date: null, ended_at: null, ...o,
});
const local = (y, m, d, h) => new Date(y, m - 1, d, h).toISOString();

test('weekly study time covers the last 8 weeks (Monday-based), including incomplete sessions', () => {
  const now = new Date(2026, 8, 26, 12); // Sat 26 Sep 2026
  const out = I.computeStudyInsights(
    [
      session({ started_at: local(2026, 9, 21, 9), local_date: '2026-09-21', actual_duration_sec: 1800 }),
      session({ started_at: local(2026, 9, 26, 9), local_date: '2026-09-26', actual_duration_sec: 600, completed: false }),
      session({ started_at: local(2026, 9, 14, 9), local_date: '2026-09-14', actual_duration_sec: 1200 }),
      session({ started_at: local(2026, 1, 1, 9), local_date: '2026-01-01' }), // outside window
    ],
    [],
    now,
  );
  assert.equal(out.weekly.length, 8);
  assert.equal(out.weekly[7].weekStart, '2026-09-21');
  assert.deepEqual(out.weekly[7], { weekStart: '2026-09-21', minutes: 40, sessions: 2 });
  assert.deepEqual(out.weekly[6], { weekStart: '2026-09-14', minutes: 20, sessions: 1 });
  assert.equal(out.weekly.reduce((a, w) => a + w.sessions, 0), 3);
});

test('focus breakdown, best time of day and subject trends use completed sessions only', () => {
  const out = I.computeStudyInsights(
    [
      session({ started_at: local(2026, 9, 1, 8), session_score: 60, mastery_pct: 50, actual_duration_sec: 750, exit_attempts: 2 }),
      session({ started_at: local(2026, 9, 2, 9), session_score: 70, mastery_pct: 60 }),
      session({ started_at: local(2026, 9, 3, 19), session_score: 90, mastery_pct: 90, paused_duration_sec: 120 }),
      session({ started_at: local(2026, 9, 4, 20), session_score: 94, mastery_pct: 100 }),
      session({ started_at: local(2026, 9, 5, 20), session_score: 10, completed: false }),
      session({ subject_id: 'bio', subject_name: 'Biology', started_at: local(2026, 9, 5, 14), mastery_pct: 40 }),
    ],
    [],
    new Date(2026, 8, 26),
  );
  assert.equal(out.focus.sessions, 5);
  assert.equal(out.focus.avgCompletionPct, 90);
  assert.equal(out.focus.avgExitAttempts, 0.4);
  assert.equal(out.bestDayPart, 'evening');
  assert.equal(out.dayParts.find((p) => p.part === 'afternoon').sessions, 1);
  const math = out.subjects.find((s) => s.subjectId === 'math');
  assert.deepEqual([math.sessions, math.earlierAvgMastery, math.recentAvgMastery, math.change], [4, 55, 95, 40]);
  const bio = out.subjects.find((s) => s.subjectId === 'bio');
  assert.equal(bio.change, null);
});

test('study plan lists the weakest assessed topics first with rule-based actions', () => {
  const ev = (topic, pct, i) => ({ subject_id: 'math', subject_name: 'Mathematics', topic_name: topic, mastery_pct: pct, recorded_at: `2026-09-0${i}T10:00:00Z` });
  const out = I.computeStudyInsights([], [ev('Algebra', 90, 1), ev('Geometry', 40, 2), ev('Calculus', 60, 3), ev('Statistics', 95, 4)]);
  assert.deepEqual(out.plan.map((p) => p.topicName), ['Geometry', 'Calculus', 'Algebra']);
  assert.match(out.plan[0].action, /Prove It/);
  assert.equal(out.focus, null);
  assert.equal(out.bestDayPart, null);
});

test('insights are deterministic and do not mutate their inputs', () => {
  const sessions = Object.freeze([Object.freeze(session({ started_at: local(2026, 9, 1, 8) }))]);
  const a = I.computeStudyInsights(sessions, [], new Date(2026, 8, 26));
  const b = I.computeStudyInsights(sessions, [], new Date(2026, 8, 26));
  assert.deepEqual(a, b);
});

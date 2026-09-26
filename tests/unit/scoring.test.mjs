import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const S = require('../../.test-build/lib/scoring.js');

const mk = (x) => ({ session_score: x, focus_component: x * 0.3, mastery_component: x * 0.7, mastery_pct: x });

test('focus score (0–30) uses actual duration, check-ins, exits and pauses', () => {
  const f = (o) => S.calculateFocusScore({ plannedStudySec: 1500, actualStudySec: 1500, pausedSec: 0, exitAttempts: 0, checkIns: 5, ...o });
  assert.equal(f({}), 30);
  assert.equal(f({ checkIns: 0 }), 25);
  assert.equal(f({ actualStudySec: 0, checkIns: 0 }), 0);
  assert.equal(f({ actualStudySec: 750, exitAttempts: 1, checkIns: 0 }), 10.5);
  assert.equal(f({ pausedSec: 750, checkIns: 0 }), 22.5);
});

test('mastery and 30/70 session score', () => {
  const pct = S.calculateMasteryPct([
    { isCorrect: true, difficulty: 1 }, { isCorrect: true, difficulty: 3 }, { isCorrect: false, difficulty: 4 },
    { isCorrect: true, difficulty: 2 }, { isCorrect: true, difficulty: 2 },
  ]);
  assert.equal(pct, 66.7);
  assert.equal(S.calculateMasteryScore(pct), 46.7);
  assert.equal(S.calculateSessionScore(27, 64), 91);
  assert.equal(S.calculateSessionScore(40, 90), 100);
});

test('Scholar Score = recency-weighted performance × evidence (full credit from 5 sessions)', () => {
  assert.equal(S.calculateScholarScore([]), 0);
  assert.equal(S.calculateScholarScore([mk(80)]), 16, 'one session counts 20%');
  assert.equal(S.calculateScholarScore([mk(80), mk(80)]), 32);
  assert.equal(S.calculateScholarScore(Array.from({ length: 5 }, () => mk(80))), 80);
  const two = ((80 + 0.85 * 60) / 1.85) * 0.4;
  assert.equal(S.calculateScholarScore([mk(80), mk(60)]), Math.round(two * 10) / 10);
  assert.equal(S.calculateScholarScore(Array.from({ length: 30 }, () => mk(70))), 70, 'repetition cannot inflate');
  assert.deepEqual([S.evidenceFactor(0), S.evidenceFactor(3), S.evidenceFactor(9)], [0, 0.6, 1]);
  const sum = S.calculatePerformanceSummary(Array.from({ length: 6 }, (_, i) => mk(i % 2 ? 90 : 50)));
  assert.equal(sum.evidenceSessions, 5);
  assert.equal(sum.scholarScore, sum.performanceScore);
  assert.ok(Math.abs(sum.performanceScore - (sum.focusScore + sum.masteryScore)) <= 0.11);
});

test('streak rules on local calendar dates', () => {
  assert.equal(S.nextStreak(0, null, '2026-09-26'), 1);
  assert.equal(S.nextStreak(1, '2026-09-26', '2026-09-26'), 1);
  assert.equal(S.nextStreak(1, '2026-09-26', '2026-09-27'), 2);
  assert.equal(S.nextStreak(5, '2026-09-26', '2026-09-28'), 1);
  assert.equal(S.nextStreak(3, '2026-12-31', '2027-01-01'), 4);
  assert.equal(S.currentStreak(4, '2026-09-25', '2026-09-26'), 4);
  assert.equal(S.currentStreak(4, '2026-09-24', '2026-09-26'), 0);
  assert.equal(S.localDateKey(new Date(2026, 0, 5, 23, 59)), '2026-01-05');
});

test('mastery summary, trend and recommendation', () => {
  const ev = (subj, topic, pct, day) => ({ subject_id: subj, subject_name: subj, topic_name: topic, mastery_pct: pct, recorded_at: `2026-09-${String(day).padStart(2, '0')}T10:00:00Z` });
  const s = S.summarizeMastery([ev('Physics', 'Mechanics', 40, 1), ev('Physics', 'Mechanics', 50, 2), ev('Physics', 'Electromagnetism', 90, 3), ev('Physics', 'Electromagnetism', 95, 4), ev('Biology', 'Genetics', 80, 5)]);
  const phys = s.find((x) => x.subjectName === 'Physics');
  assert.equal(phys.trend, 'up');
  assert.equal(phys.topics[0].topicName, 'Mechanics');
  assert.deepEqual(S.recommendFocusArea(s).topicName, 'Mechanics');
});

test('duration formatting', () => {
  assert.equal(S.formatStudyTime(1500), '25m');
  assert.equal(S.formatStudyTime(6120), '1h 42m');
  assert.equal(S.formatHours(1500), '0.42h');
  assert.equal(S.formatTimer(1500), '25:00');
});

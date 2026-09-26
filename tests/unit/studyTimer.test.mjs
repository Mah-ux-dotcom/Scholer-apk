import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const T = require('../../.test-build/lib/studyTimer.js');
const MIN = 60000;

test('Pomodoro: 25 min study → 5 min break → completed, pauses excluded', () => {
  let t = T.createTimer(25 * MIN, 5 * MIN, 0);
  t = T.pauseTimer(T.advanceTimer(t, 10 * MIN), 10 * MIN);
  assert.equal(t.phase, 'paused');
  t = T.resumeTimer(t, 13 * MIN);
  t = T.advanceTimer(t, 28 * MIN);
  assert.equal(t.phase, 'break');
  assert.equal(t.studyMs, 25 * MIN);
  assert.equal(t.pausedMs, 3 * MIN);
  t = T.advanceTimer(t, 33 * MIN);
  assert.equal(t.phase, 'completed');
  assert.equal(t.endedAt, 33 * MIN);
  assert.equal(T.advanceTimer(t, 99 * MIN), t);
});

test('late tick cascades without over-counting; no-break modes complete directly', () => {
  const t = T.advanceTimer(T.createTimer(25 * MIN, 5 * MIN, 0), 120 * MIN);
  assert.deepEqual([t.phase, t.studyMs, t.breakMs, t.endedAt], ['completed', 25 * MIN, 5 * MIN, 30 * MIN]);
  assert.equal(T.advanceTimer(T.createTimer(90 * MIN, 0, 0), 90 * MIN).phase, 'completed');
  const s = T.skipBreak(T.advanceTimer(T.createTimer(50 * MIN, 10 * MIN, 0), 51 * MIN), 52 * MIN);
  assert.deepEqual([s.phase, s.breakMs], ['completed', 2 * MIN]);
});

test('PROVE IT suspend/restore preserves study time; away time is not counted', () => {
  const snap = T.suspendTimer(T.createTimer(25 * MIN, 5 * MIN, 0), 8 * MIN);
  assert.deepEqual([snap.phase, snap.studyMs], ['paused', 8 * MIN]);
  let r = T.restoreTimer(snap, 20 * MIN);
  assert.equal(T.pausedElapsedMs(r, 20 * MIN), 0);
  r = T.advanceTimer(T.resumeTimer(r, 20 * MIN), 37 * MIN);
  assert.deepEqual([r.phase, r.studyMs, r.pausedMs], ['break', 25 * MIN, 0]);
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const T = require('../../.test-build/lib/topics.js');
const bank = JSON.parse(fs.readFileSync(new URL('../../content/question-bank.json', import.meta.url), 'utf8'));

test('question bank content is valid with varied answer keys', () => {
  const ids = new Set();
  const dist = [0, 0, 0, 0];
  for (const q of bank) {
    assert.ok(!ids.has(q.id), `duplicate id ${q.id}`);
    ids.add(q.id);
    assert.ok(q.question && q.explanation && q.subject && q.topic);
    assert.equal(new Set(q.options).size, q.options.length, `duplicate options in ${q.id}`);
    assert.ok(q.correctIndex >= 0 && q.correctIndex < q.options.length);
    assert.ok(q.difficulty >= 1 && q.difficulty <= 4);
    dist[q.correctIndex]++;
  }
  assert.ok(dist.every((n) => n > 10), `answer keys too uniform: ${dist}`);
});

test('every bank subject/topic is known to the client, and vice versa', () => {
  for (const q of bank) assert.ok(T.TOPIC_ALIASES[q.subject]?.[q.topic], `${q.subject}/${q.topic} missing from TOPIC_ALIASES`);
  for (const [subject, topics] of Object.entries(T.TOPIC_ALIASES)) {
    for (const topic of Object.keys(topics)) {
      assert.ok(bank.some((q) => q.subject === subject && q.topic === topic), `${subject}/${topic} has no questions`);
    }
    assert.ok(bank.filter((q) => q.subject === subject).length >= 5, `${subject} needs at least 5 questions`);
  }
});

test('topic resolution matches aliases at word starts', () => {
  assert.equal(T.resolveTopic('Physics', 'Electromagnetism'), 'Electromagnetism');
  assert.equal(T.resolveTopic('Mathematics', 'Differential Calculus'), 'Calculus');
  assert.equal(T.resolveTopic('Chemistry', 'Acids and Bases'), 'Acids & Bases');
  assert.equal(T.resolveTopic('Physics', 'Quantum Chromodynamics'), null);
  assert.equal(T.resolveTopic('Physics', 'Thermodynamics II'), 'Thermodynamics');
  assert.equal(T.resolveTopic('Biology', 'General Biology'), null);
  assert.equal(T.resolveSubject('computer science'), 'Computer Science');
  assert.equal(T.hasQuestionsForSubject('Art'), false);
});

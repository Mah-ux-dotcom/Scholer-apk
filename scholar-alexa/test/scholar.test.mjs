import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseChoice } from '../dist/mcp/scholar.js';

test('spoken answers map to option positions', () => {
  assert.equal(parseChoice('B', null), 1);
  assert.equal(parseChoice(' b ', null), 1);
  assert.equal(parseChoice('Option C', null), 2);
  assert.equal(parseChoice('a.', null), 0);
  assert.equal(parseChoice('2', null), 1);
  assert.equal(parseChoice('Z', null), null);
  assert.equal(parseChoice('photosynthesis', ['Osmosis', 'Photosynthesis']), 1);
  assert.equal(parseChoice('maybe', ['x']), null);
});

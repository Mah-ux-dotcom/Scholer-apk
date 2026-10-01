import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const E = require('../../.test-build/lib/errors.js');

test('server-raised, student-readable messages are shown as they are', () => {
  for (const m of ['You do not have access to this resource', 'Invalid login credentials', 'Your cart is empty', 'This round has already been submitted']) {
    assert.equal(E.userMessage({ message: m }), m);
  }
});

test('database internals, stack traces and secrets are never shown', () => {
  const internal = [
    'permission denied for table marketplace_orders',
    'new row violates row-level security policy for table "resource_access"',
    'duplicate key value violates unique constraint "x_pkey"',
    'invalid input syntax for type uuid: "abc"',
    "TypeError: Cannot read properties of undefined (reading 'x')\n    at Object.fn (index.js:1:2)",
    'x'.repeat(301),
  ];
  for (const m of internal) assert.equal(E.userMessage({ message: m }), E.GENERIC_ERROR, m);
  assert.equal(E.userMessage(null), E.GENERIC_ERROR);
  assert.equal(E.userMessage(undefined, 'fallback'), 'fallback');
});

test('network and expired-session failures get plain explanations', () => {
  for (const m of ['TypeError: Failed to fetch', 'Network request failed', 'NetworkError when attempting to fetch resource.', 'Load failed']) {
    assert.equal(E.userMessage(new Error(m)), E.NETWORK_ERROR, m);
  }
  for (const m of ['JWT expired', 'Invalid Refresh Token: Refresh Token Not Found', 'PGRST301']) {
    assert.equal(E.userMessage({ message: m }), E.SESSION_ERROR, m);
  }
});

test('actionMessage keeps the action and adds only a safe reason', () => {
  assert.equal(E.actionMessage('Could not load your orders', { message: 'Order not found' }), 'Could not load your orders: Order not found');
  assert.equal(E.actionMessage('Could not load your orders', { message: 'permission denied for table marketplace_orders' }), 'Could not load your orders. Please try again.');
  assert.equal(E.actionMessage('Could not save', { message: 'Failed to fetch' }), `Could not save: ${E.NETWORK_ERROR}`);
});

test('a Supabase project missing SCHOLAR migrations is reported as a setup problem, not "try again"', () => {
  const cases = [
    { code: 'PGRST202', message: 'Could not find the function public.search_marketplace(p_category, p_limit) in the schema cache' },
    { code: 'PGRST205', message: "Could not find the table 'public.marketplace_resources' in the schema cache" },
    { code: '42883', message: 'function public.get_leaderboard(p_scope => unknown, p_limit => unknown) does not exist' },
    { code: '42P01', message: 'relation "public.competition_seasons" does not exist' },
    { code: '42703', message: 'column "active" does not exist' },
  ];
  for (const c of cases) assert.equal(E.userMessage(c), E.SETUP_ERROR, c.code);
  const wrapped = E.actionMessage('Could not load resources', cases[0]);
  assert.equal(wrapped, `Could not load resources: ${E.SETUP_ERROR}`);
  // Screens pass DataError messages through userMessage again: the explanation survives.
  assert.equal(E.userMessage(new Error(wrapped)), wrapped);
  // Other database internals are still hidden.
  assert.equal(E.userMessage({ code: '42501', message: 'permission denied for table marketplace_orders' }), E.GENERIC_ERROR);
});

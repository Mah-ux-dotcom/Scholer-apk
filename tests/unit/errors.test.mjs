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
    'column "payment_reference" does not exist',
    'duplicate key value violates unique constraint "x_pkey"',
    'function public.admin_review_resource(uuid) does not exist',
    'invalid input syntax for type uuid: "abc"',
    'Could not find the function in the schema cache (PGRST202)',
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

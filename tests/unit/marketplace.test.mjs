import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const M = require('../../.test-build/lib/marketplace.js');

test('currency validation and exact minor-unit formatting', () => {
  assert.equal(M.isValidCurrencyCode('NGN'), true);
  for (const bad of ['ngn', 'NG', 'NAIRA', '', null, 12]) assert.equal(M.isValidCurrencyCode(bad), false, String(bad));
  assert.match(M.formatMoney(150000, 'NGN', 2), /1,500\.00/);
  assert.match(M.formatMoney(999, 'USD', 2), /9\.99/);
  assert.match(M.formatMoney(1200, 'JPY', 0), /1,200/);
  assert.throws(() => M.formatMoney(-1, 'NGN'), /non-negative/);
  assert.throws(() => M.formatMoney(1.5, 'NGN'), /integer/);
  assert.throws(() => M.formatMoney(100, 'naira'), /Invalid currency/);
  assert.equal(M.priceLabel({ pricing: 'free', price_minor: 0, currency: null, minor_unit: null }), 'Free');
});

test('cart totals: integer sums, same currency only', () => {
  const t = M.cartTotals([{ price_minor: 150000, currency: 'NGN' }, { price_minor: 50000, currency: 'NGN' }, { price_minor: 1, currency: 'NGN' }]);
  assert.deepEqual(t, { currency: 'NGN', subtotal_minor: 200001, discount_minor: 0, total_minor: 200001 });
  assert.deepEqual(M.cartTotals([]), { currency: null, subtotal_minor: 0, discount_minor: 0, total_minor: 0 });
  assert.throws(() => M.cartTotals([{ price_minor: 1, currency: 'NGN' }, { price_minor: 1, currency: 'USD' }]), /different currencies/);
  assert.throws(() => M.cartTotals([{ price_minor: -5, currency: 'NGN' }]), /Invalid amount/);
});

test('cart duplicate / currency / ownership prevention mirrors the server', () => {
  const cart = { items: [{ resource_id: 'a', price_minor: 100, currency: 'NGN' }], currency: 'NGN' };
  assert.equal(M.cartAddError(cart, { id: 'b', pricing: 'paid', currency: 'NGN', access: 'none' }), null);
  assert.match(M.cartAddError(cart, { id: 'a', pricing: 'paid', currency: 'NGN', access: 'none' }), /already in your cart/);
  assert.match(M.cartAddError(cart, { id: 'c', pricing: 'paid', currency: 'USD', access: 'none' }), /NGN items/);
  assert.match(M.cartAddError(cart, { id: 'd', pricing: 'free', currency: null, access: 'none' }), /Free resources/);
  assert.match(M.cartAddError(cart, { id: 'e', pricing: 'paid', currency: 'NGN', access: 'active' }), /already have/);
  // A refunded (revoked) purchase can be bought again.
  assert.equal(M.cartAddError({ items: [], currency: null }, { id: 'f', pricing: 'paid', currency: 'USD', access: 'revoked' }), null);
});

test('order totals come from the snapshot (historical) prices, not current prices', () => {
  const order = { items: [{ unit_price_minor: 150000, currency: 'NGN', quantity: 1 }, { unit_price_minor: 50000, currency: 'NGN', quantity: 1 }] };
  const currentCatalogPrices = { a: 999999 };
  assert.equal(M.orderTotalFromItems(order.items).total_minor, 200000);
  assert.ok(currentCatalogPrices.a !== 200000);
});

test('primary action: free → GET, paid → PURCHASE, access only from a real access record', () => {
  const paid = { pricing: 'paid', access: 'none', in_cart: false, open_order: null };
  assert.equal(M.primaryAction(paid), 'purchase');
  assert.equal(M.primaryAction({ ...paid, in_cart: true }), 'in_cart');
  assert.equal(M.primaryAction({ ...paid, open_order: { id: 'o', status: 'unpaid' } }), 'awaiting_payment');
  assert.equal(M.primaryAction({ ...paid, open_order: { id: 'o', status: 'checkout_started' } }), 'awaiting_payment');
  assert.equal(M.primaryAction({ ...paid, access: 'active' }), 'access');
  assert.equal(M.primaryAction({ ...paid, access: 'revoked' }), 'purchase', 'refunded → can buy again');
  assert.equal(M.primaryAction({ ...paid, access: 'expired' }), 'purchase');
  const free = { pricing: 'free', access: 'none', in_cart: false };
  assert.equal(M.primaryAction(free), 'get');
  assert.equal(M.primaryAction({ ...free, access: 'active' }), 'access');
  assert.equal(M.primaryAction({ ...free, access: 'revoked' }), 'unavailable');
  assert.equal(M.ACTION_LABEL.access, 'ACCESS RESOURCE');
  assert.equal(M.ACTION_LABEL.get, 'GET RESOURCE');
  assert.equal(M.ACTION_LABEL.purchase, 'PURCHASE');
});

test('SCHOLAR Pro does not grant paid resources', () => {
  const paidForProStudent = { pricing: 'paid', access: 'none', in_cart: false, open_order: null, isPro: true, scholar_pro: true };
  assert.equal(M.primaryAction(paidForProStudent), 'purchase');
  assert.equal(M.primaryAction.length, 1, 'no subscription input exists');
});

test('only a confirmed payment grants access; confirmation copy only for paid', () => {
  for (const s of ['unpaid', 'checkout_started', 'pending', 'failed', 'cancelled', 'refunded']) {
    assert.equal(M.grantsAccess(s), false, s);
    assert.doesNotMatch(M.orderMessage(s), /confirmed —|now in My Library/, s);
  }
  assert.equal(M.grantsAccess('paid'), true);
  assert.equal(M.orderMessage('paid'), 'Purchase confirmed — your resource is now in My Library.');
  assert.match(M.orderMessage('unpaid'), /not been charged/);
  assert.equal(M.canCancel('unpaid'), true);
  assert.equal(M.canCancel('paid'), false);
  assert.equal(M.canCancel('pending'), false);
  assert.equal(M.LIBRARY_STATUS_LABEL.refunded, 'Refunded');
  assert.equal(M.librarySourceLabel('free_claim'), 'Free');
  assert.equal(M.librarySourceLabel('purchase'), 'Purchased');
});

test('review validation and honest rating labels', () => {
  assert.equal(M.validateReview(5, 'Great'), null);
  assert.match(M.validateReview(0, ''), /1 to 5/);
  assert.match(M.validateReview(6, ''), /1 to 5/);
  assert.match(M.validateReview(3.5, ''), /1 to 5/);
  assert.match(M.validateReview(4, 'x'.repeat(2001)), /2000/);
  assert.equal(M.ratingLabel(null, 0), 'No reviews yet');
  assert.equal(M.ratingLabel(4.5, 2), '4.5 ★ (2 reviews)');
  assert.equal(M.ratingLabel(5, 1), '5.0 ★ (1 review)');
});

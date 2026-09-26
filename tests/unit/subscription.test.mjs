import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createFakeRevenueCat } from '../helpers/fakePurchasesAdapter.mjs';

const require = createRequire(import.meta.url);
const M = require('../../.test-build/lib/subscription/model.js');
const { SubscriptionService } = require('../../.test-build/lib/subscription/service.js');

const NOW = new Date('2026-09-26T12:00:00Z');
const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';

const ent = (o = {}) => ({
  identifier: 'scholar_pro', isActive: true, willRenew: true, periodType: 'NORMAL',
  expirationDate: '2026-10-26T12:00:00Z', productIdentifier: 'scholar_pro_monthly', isSandbox: true, store: 'APP_STORE',
  verification: 'VERIFIED', ...o,
});
const info = (active) => ({ entitlements: { active }, managementURL: null });

function setup() {
  const rc = createFakeRevenueCat({ now: () => NOW });
  const svc = new SubscriptionService(rc.adapter, () => NOW);
  return { rc, svc, kind: () => svc.getSnapshot().state.kind };
}

// ── model ────────────────────────────────────────────────────────────────────

test('entitlement name is exactly scholar_pro', () => {
  assert.equal(M.PRO_ENTITLEMENT, 'scholar_pro');
});

test('free entitlement → Pro locked; active scholar_pro → Pro unlocked', () => {
  const free = M.stateFromCustomerInfo(info({}), true, NOW);
  assert.equal(free.kind, 'free');
  assert.equal(M.hasProAccess(free), false);
  const pro = M.stateFromCustomerInfo(info({ scholar_pro: ent() }), true, NOW);
  assert.equal(pro.kind, 'pro');
  assert.equal(M.hasProAccess(pro), true);
  assert.equal(pro.details.productIdentifier, 'scholar_pro_monthly');
});

test('loading, signed out, unavailable and error states are never Pro', () => {
  for (const s of [{ kind: 'loading' }, { kind: 'signed_out' }, { kind: 'unavailable', reason: 'web' }, { kind: 'error', message: 'x' }]) {
    assert.equal(M.hasProAccess(s), false, s.kind);
  }
});

test('fails closed: other entitlement names, inactive, expired, unverified identity, FAILED verification, malformed info', () => {
  assert.equal(M.stateFromCustomerInfo(info({ premium: ent({ identifier: 'premium' }) }), true, NOW).kind, 'free');
  assert.equal(M.stateFromCustomerInfo(info({ scholar_pro: ent({ isActive: false }) }), true, NOW).kind, 'free');
  assert.equal(M.stateFromCustomerInfo(info({ scholar_pro: ent({ expirationDate: '2026-09-01T00:00:00Z' }) }), true, NOW).kind, 'free');
  assert.equal(M.stateFromCustomerInfo(info({ scholar_pro: ent() }), false, NOW).kind, 'error');
  assert.equal(M.stateFromCustomerInfo(info({ scholar_pro: ent({ verification: 'FAILED' }) }), true, NOW).kind, 'error');
  assert.equal(M.stateFromCustomerInfo(null, true, NOW).kind, 'error');
  assert.equal(M.stateFromCustomerInfo({}, true, NOW).kind, 'error');
  // Non-expiring entitlements (null expiration) are honoured.
  assert.equal(M.stateFromCustomerInfo(info({ scholar_pro: ent({ expirationDate: null }) }), true, NOW).kind, 'pro');
});

test('only platform public SDK keys are accepted (no test store, web billing or secret keys)', () => {
  assert.equal(M.validateApiKey('ios', 'appl_abc'), null);
  assert.equal(M.validateApiKey('android', 'goog_abc'), null);
  assert.equal(M.validateApiKey('ios', 'goog_abc'), 'invalid_key');
  assert.equal(M.validateApiKey('ios', 'test_abc'), 'invalid_key');
  assert.equal(M.validateApiKey('android', 'rcb_abc'), 'invalid_key');
  assert.equal(M.validateApiKey('android', 'sk_secret'), 'invalid_key');
  assert.equal(M.validateApiKey('ios', ''), 'not_configured');
  assert.equal(M.validateApiKey('ios', undefined), 'not_configured');
});

test('plans use the store-localized priceString verbatim; unavailable packages are omitted', () => {
  const offering = {
    identifier: 'default',
    monthly: { identifier: '$rc_monthly', packageType: 'MONTHLY', product: { identifier: 'm', priceString: '₦4,500.00' } },
    annual: { identifier: '$rc_annual', packageType: 'ANNUAL', product: { identifier: 'a', priceString: '36,00 €' } },
  };
  assert.deepEqual(M.plansFromOffering(offering).map((p) => [p.period, p.priceString]), [['monthly', '₦4,500.00'], ['annual', '36,00 €']]);
  assert.deepEqual(M.plansFromOffering({ ...offering, annual: null }).map((p) => p.period), ['monthly']);
  assert.deepEqual(M.plansFromOffering(null), []);
  assert.deepEqual(M.plansFromOffering({ identifier: 'x', monthly: null, annual: null }), []);
});

test('purchase/restore errors never map to success', () => {
  const cases = [
    [{ code: '1' }, 'cancelled'], [{ userCancelled: true }, 'cancelled'], [{ code: '20' }, 'pending'],
    [{ code: '7' }, 'already_owned_elsewhere'], [{ code: '13' }, 'already_owned_elsewhere'],
    [{ code: '10' }, 'network'], [{ code: '35' }, 'network'], [{ code: '3' }, 'not_allowed'],
    [{ code: '5' }, 'product_unavailable'], [{ code: '15' }, 'in_progress'], [{ code: '2', message: 'store' }, 'failed'],
    [undefined, 'failed'],
  ];
  for (const [err, kind] of cases) assert.equal(M.purchaseOutcomeFromError(err).kind, kind, JSON.stringify(err));
  assert.equal(M.restoreOutcomeFromError({ code: '10' }).kind, 'network');
  assert.equal(M.restoreOutcomeFromError({ code: '7' }).kind, 'already_owned_elsewhere');
  assert.equal(M.restoreOutcomeFromError({ code: '2' }).kind, 'failed');
  for (const o of ['cancelled', 'pending', 'not_activated', 'network', 'failed']) {
    assert.doesNotMatch(M.purchaseMessage({ kind: o, message: 'x' }), /is active|thank you/i, o);
  }
});

// ── service (identity + state machine, driven by the TEST-ONLY fake) ─────────

test('signed-in student is identified by the Supabase user id, never anonymously', async () => {
  const { rc, svc, kind } = setup();
  assert.equal(kind(), 'signed_out');
  const p = svc.setUser(A);
  assert.equal(kind(), 'loading');
  await p;
  assert.deepEqual(rc.device.calls[0], ['configure', A]);
  assert.equal(kind(), 'free');
});

test('purchase: success activates Pro only via the scholar_pro entitlement', async () => {
  const { svc, kind } = setup();
  await svc.setUser(A);
  const plans = await svc.getPlans();
  assert.equal(plans.kind, 'ok');
  const outcome = await svc.purchase('$rc_annual');
  assert.equal(outcome.kind, 'activated');
  assert.equal(kind(), 'pro');
  assert.equal(svc.getSnapshot().state.details.productIdentifier, 'scholar_pro_annual');
  assert.equal(svc.getSnapshot().operation, 'idle');
});

test('purchase cancelled / pending / failed / network → remains Free', async () => {
  for (const [err, expected] of [[{ code: '1', userCancelled: true }, 'cancelled'], [{ code: '20' }, 'pending'], [{ code: '2', message: 'x' }, 'failed'], [{ code: '10' }, 'network']]) {
    const { rc, svc, kind } = setup();
    await svc.setUser(A);
    await svc.getPlans();
    rc.device.nextPurchase = err;
    assert.equal((await svc.purchase('$rc_monthly')).kind, expected);
    assert.equal(kind(), 'free');
    assert.equal(svc.getSnapshot().operation, 'idle');
  }
});

test('store flow returning without an entitlement is NOT treated as a purchase', async () => {
  const { rc, svc, kind } = setup();
  await svc.setUser(A);
  await svc.getPlans();
  rc.device.nextPurchase = 'store_ok_no_entitlement';
  assert.equal((await svc.purchase('$rc_monthly')).kind, 'not_activated');
  assert.equal(kind(), 'free');
});

test('purchase is refused while loading, in error, or unavailable', async () => {
  const { rc, svc } = setup();
  const p = svc.setUser(A);
  assert.equal((await svc.purchase('$rc_monthly')).kind, 'product_unavailable'); // still loading
  await p;
  rc.device.offline = true;
  await svc.refresh(); // no confirmed info yet besides free → keeps free
  const u = setup();
  u.rc.device.availability = 'web';
  await u.svc.setUser(A);
  assert.equal(u.kind(), 'unavailable');
  assert.equal((await u.svc.purchase('$rc_monthly')).kind, 'product_unavailable');
  assert.equal((await u.svc.getPlans()).kind, 'unavailable');
  assert.equal(u.rc.device.calls.length, 0, 'unavailable runtime never touches the SDK');
});

test('no packages → honest "none" result', async () => {
  const { rc, svc } = setup();
  await svc.setUser(A);
  rc.device.offering = { identifier: 'default', monthly: null, annual: null };
  assert.equal((await svc.getPlans()).kind, 'none');
  rc.device.offering = null;
  assert.equal((await svc.getPlans()).kind, 'none');
  rc.device.offline = true;
  assert.equal((await svc.getPlans()).kind, 'error');
});

test('restore: finds entitlement → Pro; nothing found → stays Free (said honestly); failure keeps current valid state', async () => {
  const { rc, svc, kind } = setup();
  await svc.setUser(A);
  assert.equal((await svc.restore()).kind, 'nothing_to_restore');
  assert.equal(kind(), 'free');
  rc.grant(A);
  assert.equal((await svc.restore()).kind, 'restored');
  assert.equal(kind(), 'pro');
  rc.device.nextRestore = { code: '10' };
  assert.equal((await svc.restore()).kind, 'network');
  assert.equal(kind(), 'pro', 'a failed restore does not revoke a confirmed entitlement');
  const f = setup();
  await f.svc.setUser(B);
  f.rc.device.nextRestore = { code: '2', message: 'store' };
  assert.equal((await f.svc.restore()).kind, 'failed');
  assert.equal(f.kind(), 'free', 'a failed restore does not grant Pro');
});

test('CRITICAL: User A Pro does not leak to User B on the same device (and vice versa)', async () => {
  const { rc, svc, kind } = setup();
  await svc.setUser(A);
  await svc.getPlans();
  assert.equal((await svc.purchase('$rc_monthly')).kind, 'activated');
  assert.equal(kind(), 'pro');

  await svc.setUser(null); // A signs out
  assert.equal(kind(), 'signed_out');
  assert.ok(rc.device.calls.some((c) => c[0] === 'logOut'), 'RevenueCat identity is detached on sign-out');

  await svc.setUser(B); // B signs in on the same device
  assert.equal(kind(), 'free', 'B must not inherit A’s entitlement');
  assert.deepEqual(rc.device.calls.at(-1), ['logIn', B]);

  // Reverse: B subscribes, signs out; A signs back in and sees only A's own state.
  rc.expire(A);
  await svc.getPlans();
  assert.equal((await svc.purchase('$rc_annual')).kind, 'activated');
  await svc.setUser(null);
  await svc.setUser(A);
  assert.equal(kind(), 'free', 'A (expired) must not inherit B’s entitlement');
});

test('switching directly from A to B clears A’s Pro before anything is awaited', async () => {
  const { rc, svc, kind } = setup();
  rc.grant(A);
  await svc.setUser(A);
  assert.equal(kind(), 'pro');
  const p = svc.setUser(B);
  assert.notEqual(kind(), 'pro');
  await p;
  assert.equal(kind(), 'free');
});

test('identity mismatch (SDK still on another App User ID) fails closed', async () => {
  const { rc, svc, kind } = setup();
  rc.grant(A);
  await svc.setUser(A);
  assert.equal(kind(), 'pro');
  // Simulate the SDK being on a different id than the signed-in student.
  rc.device.appUserId = B;
  rc.grant(B);
  await svc.refresh();
  assert.equal(kind(), 'error');
  assert.equal(M.hasProAccess(svc.getSnapshot().state), false);
});

test('pushed CustomerInfo updates (renewal/expiry) are applied only for the confirmed user', async () => {
  const { rc, svc, kind } = setup();
  rc.grant(A);
  await svc.setUser(A);
  assert.equal(kind(), 'pro');
  rc.expire(A);
  rc.push();
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(kind(), 'free', 'expiry/cancellation removes Pro');
});

test('offline: refresh failure never converts Free → Pro; confirmed Pro is kept only until it expires', async () => {
  const { rc, svc, kind } = setup();
  await svc.setUser(A);
  rc.grant(A); // backend changed, but device is offline and cannot see it
  rc.device.offline = true;
  await svc.refresh();
  assert.equal(kind(), 'free');

  let now = new Date('2026-09-26T12:00:00Z');
  const rc2 = createFakeRevenueCat({ now: () => now });
  const svc2 = new SubscriptionService(rc2.adapter, () => now);
  rc2.grant(A);
  await svc2.setUser(A);
  assert.equal(svc2.getSnapshot().state.kind, 'pro');
  rc2.device.offline = true;
  now = new Date('2026-10-27T00:00:00Z'); // past the cached expiration
  await svc2.refresh();
  assert.equal(svc2.getSnapshot().state.kind, 'free', 'cached entitlement is re-checked for expiry');
});

test('configuration failure → error state (not Free, not Pro)', async () => {
  const { rc, svc, kind } = setup();
  rc.adapter.configure = async () => { throw new Error('bad key'); };
  await svc.setUser(A);
  assert.equal(kind(), 'error');
});

test('race: a CustomerInfo update for A arriving while switching to B never shows Pro to B', async () => {
  const { rc, svc, kind } = setup();
  rc.grant(A);
  await svc.setUser(A);
  assert.equal(kind(), 'pro');
  await svc.setUser(null);
  // Hold logIn(B) open so the SDK still reports the previous identity meanwhile.
  const realLogIn = rc.adapter.logIn;
  let release;
  rc.adapter.logIn = (id) => new Promise((resolve) => { release = () => resolve(realLogIn(id)); });
  const seen = [];
  const unsubscribe = svc.subscribe((s) => seen.push(s.state.kind));
  rc.device.appUserId = A; // SDK still on A (e.g. logOut failed offline)
  const switching = svc.setUser(B);
  // Worst case: A's info is read, then the SDK finishes switching to B before
  // the identity check runs.
  const realGet = rc.adapter.getCustomerInfo;
  rc.adapter.getCustomerInfo = async () => {
    const info = await realGet();
    rc.device.appUserId = B;
    return info;
  };
  rc.push(); // update produced for A
  await svc.refresh();
  await new Promise((r) => setTimeout(r, 0));
  rc.adapter.getCustomerInfo = realGet;
  rc.device.appUserId = A;
  release();
  await switching;
  unsubscribe();
  assert.ok(!seen.includes('pro'), `B must never see Pro, saw: ${seen.join(',')}`);
  assert.equal(kind(), 'free');
});

/**
 * TEST-ONLY fake of the PurchasesAdapter interface (lib/subscription/service.ts).
 *
 * It models RevenueCat's per-App-User-ID customer records and one device's SDK
 * identity so the subscription state machine can be unit-tested in Node. It is
 * never imported by the app, never bundled, and does not represent a real
 * purchase: `grant()` stands in for "RevenueCat's backend recorded an active
 * scholar_pro entitlement for this App User ID".
 */
export function createFakeRevenueCat({ now = () => new Date('2026-09-26T12:00:00Z') } = {}) {
  const customers = new Map(); // appUserId -> { active: bool, expires: string|null }
  const offering = {
    identifier: 'default',
    monthly: { identifier: '$rc_monthly', packageType: 'MONTHLY', product: { identifier: 'scholar_pro_monthly', priceString: '₦4,500.00' } },
    annual: { identifier: '$rc_annual', packageType: 'ANNUAL', product: { identifier: 'scholar_pro_annual', priceString: '₦36,000.00' } },
  };
  const device = {
    configured: false,
    appUserId: null,
    listeners: new Set(),
    offline: false,
    // Next behaviour for purchase/restore: 'succeed' | error object.
    nextPurchase: 'succeed',
    nextRestore: 'succeed',
    offering,
    availability: null,
    calls: [],
    storeAccountOwner: null, // appUserId that owns the store account's subscription
  };

  let anon = 0;
  const infoFor = (id) => {
    const c = customers.get(id);
    const active = !!c && c.active && (c.expires === null || Date.parse(c.expires) > now().getTime());
    const ent = c
      ? {
          identifier: 'scholar_pro',
          isActive: active,
          willRenew: c.willRenew ?? true,
          periodType: 'NORMAL',
          expirationDate: c.expires,
          productIdentifier: c.product ?? 'scholar_pro_monthly',
          isSandbox: true,
          store: 'APP_STORE',
          verification: c.verification ?? 'VERIFIED',
        }
      : null;
    return {
      entitlements: { active: active ? { scholar_pro: ent } : {}, all: ent ? { scholar_pro: ent } : {} },
      managementURL: c ? 'https://apps.apple.com/account/subscriptions' : null,
    };
  };
  const guard = () => {
    if (device.offline) throw { code: '35', message: 'offline' };
  };
  const push = () => { for (const l of device.listeners) l(infoFor(device.appUserId)); };

  const adapter = {
    availability: () => device.availability,
    async configure(id) { device.calls.push(['configure', id]); device.configured = true; device.appUserId = id; },
    async logIn(id) { guard(); device.calls.push(['logIn', id]); device.appUserId = id; return infoFor(id); },
    async logOut() { device.calls.push(['logOut']); device.appUserId = `$RCAnonymousID:${++anon}`; },
    async currentAppUserId() { return device.appUserId; },
    async getCustomerInfo() { guard(); return infoFor(device.appUserId); },
    async getCurrentOffering() { guard(); return device.offering; },
    async purchasePackage(pkgId) {
      device.calls.push(['purchase', pkgId, device.appUserId]);
      const b = device.nextPurchase;
      if (b !== 'succeed' && b !== 'store_ok_no_entitlement') throw b;
      if (b === 'succeed') {
        customers.set(device.appUserId, { active: true, expires: '2026-10-26T12:00:00Z', product: pkgId === '$rc_annual' ? 'scholar_pro_annual' : 'scholar_pro_monthly' });
        device.storeAccountOwner = device.appUserId;
      }
      return infoFor(device.appUserId);
    },
    async restorePurchases() {
      device.calls.push(['restore', device.appUserId]);
      const b = device.nextRestore;
      if (b !== 'succeed') throw b;
      return infoFor(device.appUserId);
    },
    onCustomerInfoUpdate(l) { device.listeners.add(l); return () => device.listeners.delete(l); },
  };

  return {
    adapter,
    device,
    grant: (id, opts = {}) => { customers.set(id, { active: true, expires: '2026-10-26T12:00:00Z', ...opts }); },
    expire: (id) => { const c = customers.get(id); if (c) c.expires = '2026-09-01T00:00:00Z'; },
    push,
  };
}

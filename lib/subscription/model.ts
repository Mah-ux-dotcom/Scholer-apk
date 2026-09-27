/**
 * SCHOLAR Pro subscription model (pure — no React Native, no SDK imports).
 *
 * RevenueCat is the only source of truth for SCHOLAR Pro. This module turns
 * RevenueCat's CustomerInfo into SCHOLAR's subscription state and decides
 * whether premium features may be shown. Every rule here fails closed:
 * loading, errors, missing configuration, identity mismatches, expired or
 * unverifiable entitlements all mean "no Pro access".
 *
 * Pro never touches competitive data: the Scholar Score, leaderboards,
 * qualification, round grading and achievements are computed on the server
 * from study records only and have no access to subscription state.
 */

/** The single RevenueCat entitlement that represents SCHOLAR Pro. */
export const PRO_ENTITLEMENT = 'scholar_pro';

// ── Minimal structural views of the RevenueCat SDK types ────────────────────
// Declared here (rather than imported) so this module stays platform-free and
// unit-testable. The native adapter passes the real SDK objects, which satisfy
// these shapes.

export interface RcEntitlement {
  identifier: string;
  isActive: boolean;
  willRenew: boolean;
  periodType: string;
  expirationDate: string | null;
  productIdentifier: string;
  isSandbox: boolean;
  store: string;
  /** Present when entitlement verification is enabled. */
  verification?: string;
}

export interface RcCustomerInfo {
  entitlements: { active: Record<string, RcEntitlement | undefined>; all?: Record<string, RcEntitlement | undefined> };
  managementURL: string | null;
  requestDate?: string;
}

export interface RcProduct {
  identifier: string;
  priceString: string;
  title?: string;
}

export interface RcPackage {
  identifier: string;
  packageType: string;
  product: RcProduct;
}

export interface RcOffering {
  identifier: string;
  monthly: RcPackage | null;
  annual: RcPackage | null;
}

export interface RcError {
  code?: string;
  message?: string;
  userCancelled?: boolean | null;
}

// ── SCHOLAR subscription state ──────────────────────────────────────────────

/** Why purchases can't be offered in the current runtime. */
export type UnavailableReason =
  | 'web' // browser build: native store purchases are not available
  | 'expo_go' // Expo Go cannot load the native RevenueCat module
  | 'not_configured' // no RevenueCat public SDK key for this platform
  | 'invalid_key' // a key that is not a platform (appl_/goog_) public SDK key
  | 'unsupported_platform';

export interface ProDetails {
  /** ISO date; null only for non-expiring entitlements. */
  expiresAt: string | null;
  willRenew: boolean;
  productIdentifier: string;
  periodType: string;
  isSandbox: boolean;
  /** Store subscription management page, when RevenueCat provides one. */
  managementUrl: string | null;
}

export type SubscriptionState =
  | { kind: 'signed_out' }
  | { kind: 'loading' }
  | { kind: 'unavailable'; reason: UnavailableReason }
  | { kind: 'error'; message: string }
  | { kind: 'free'; managementUrl: string | null }
  | { kind: 'pro'; details: ProDetails };

/** The only function screens should use to decide on Pro access. */
export function hasProAccess(state: SubscriptionState): boolean {
  return state.kind === 'pro';
}

/**
 * Derives SCHOLAR's state from RevenueCat CustomerInfo.
 *
 * `identityConfirmed` must be true only when RevenueCat's current App User ID
 * was confirmed to equal the signed-in Supabase user's id; otherwise the info
 * could belong to someone else and is never trusted.
 */
export function stateFromCustomerInfo(
  info: RcCustomerInfo | null | undefined,
  identityConfirmed: boolean,
  now: Date = new Date(),
): SubscriptionState {
  if (!identityConfirmed) {
    return { kind: 'error', message: 'Could not confirm your subscription account. Pro features stay locked.' };
  }
  if (!info || !info.entitlements || !info.entitlements.active) {
    return { kind: 'error', message: 'Could not read your subscription status.' };
  }
  const managementUrl = info.managementURL ?? null;
  const ent = info.entitlements.active[PRO_ENTITLEMENT];
  if (!ent || ent.identifier !== PRO_ENTITLEMENT || ent.isActive !== true) {
    return { kind: 'free', managementUrl };
  }
  // RevenueCat's trusted-entitlements check reported tampering.
  if (ent.verification === 'FAILED') {
    return { kind: 'error', message: 'Your subscription could not be verified. Pro features stay locked.' };
  }
  // Defence in depth against a stale cached "active" flag.
  if (ent.expirationDate !== null) {
    const expires = Date.parse(ent.expirationDate);
    if (!Number.isFinite(expires) || expires <= now.getTime()) {
      return { kind: 'free', managementUrl };
    }
  }
  return {
    kind: 'pro',
    details: {
      expiresAt: ent.expirationDate,
      willRenew: ent.willRenew,
      productIdentifier: ent.productIdentifier,
      periodType: ent.periodType,
      isSandbox: ent.isSandbox,
      managementUrl,
    },
  };
}

// ── Keys / runtime ──────────────────────────────────────────────────────────

export type NativePlatform = 'ios' | 'android';

/**
 * Only RevenueCat *public platform* SDK keys are accepted: `appl_` on iOS and
 * `goog_` on Android. Test Store (`test_`) and Web Billing (`rcb_`) keys are
 * rejected so a simulated store can never stand in for real purchases, and
 * secret keys (`sk_`) must never ship in an app at all.
 */
export function validateApiKey(platform: NativePlatform, key: string | undefined | null): UnavailableReason | null {
  const trimmed = (key ?? '').trim();
  if (!trimmed) return 'not_configured';
  const prefix = platform === 'ios' ? 'appl_' : 'goog_';
  return trimmed.startsWith(prefix) ? null : 'invalid_key';
}

// ── Packages ────────────────────────────────────────────────────────────────

export type PlanPeriod = 'monthly' | 'annual';

export interface PlanOption {
  period: PlanPeriod;
  /** RevenueCat package identifier, e.g. "$rc_monthly". */
  packageId: string;
  productId: string;
  /** Localized price exactly as provided by the store via RevenueCat. */
  priceString: string;
}

/** Monthly and annual packages from the current offering. Prices are never computed locally. */
export function plansFromOffering(offering: RcOffering | null | undefined): PlanOption[] {
  if (!offering) return [];
  const plans: PlanOption[] = [];
  const add = (period: PlanPeriod, pkg: RcPackage | null) => {
    if (!pkg || !pkg.product || !pkg.product.priceString) return;
    plans.push({
      period,
      packageId: pkg.identifier,
      productId: pkg.product.identifier,
      priceString: pkg.product.priceString,
    });
  };
  add('monthly', offering.monthly);
  add('annual', offering.annual);
  return plans;
}

// ── Purchase / restore outcomes ─────────────────────────────────────────────

export type PurchaseOutcome =
  | { kind: 'activated' }
  | { kind: 'cancelled' }
  | { kind: 'pending' }
  | { kind: 'not_activated' } // store flow ended but scholar_pro is not active
  | { kind: 'already_owned_elsewhere' }
  | { kind: 'network' }
  | { kind: 'not_allowed' }
  | { kind: 'product_unavailable' }
  | { kind: 'in_progress' }
  | { kind: 'failed'; message: string };

export type RestoreOutcome =
  | { kind: 'restored' }
  | { kind: 'nothing_to_restore' }
  | { kind: 'already_owned_elsewhere' }
  | { kind: 'network' }
  | { kind: 'failed'; message: string };

// RevenueCat PURCHASES_ERROR_CODE values (stable, documented numeric strings).
const RC = {
  PURCHASE_CANCELLED: '1',
  STORE_PROBLEM: '2',
  PURCHASE_NOT_ALLOWED: '3',
  PRODUCT_NOT_AVAILABLE: '5',
  PRODUCT_ALREADY_PURCHASED: '6',
  RECEIPT_ALREADY_IN_USE: '7',
  NETWORK: '10',
  RECEIPT_IN_USE_BY_OTHER_SUBSCRIBER: '13',
  OPERATION_IN_PROGRESS: '15',
  PAYMENT_PENDING: '20',
  OFFLINE_CONNECTION: '35',
} as const;

/** Maps a RevenueCat purchase error to an outcome. Never maps an error to success. */
export function purchaseOutcomeFromError(err: unknown): PurchaseOutcome {
  const e = (err ?? {}) as RcError;
  const code = e.code != null ? String(e.code) : '';
  if (code === RC.PURCHASE_CANCELLED || e.userCancelled === true) return { kind: 'cancelled' };
  if (code === RC.PAYMENT_PENDING) return { kind: 'pending' };
  if (code === RC.RECEIPT_ALREADY_IN_USE || code === RC.RECEIPT_IN_USE_BY_OTHER_SUBSCRIBER) {
    return { kind: 'already_owned_elsewhere' };
  }
  if (code === RC.NETWORK || code === RC.OFFLINE_CONNECTION) return { kind: 'network' };
  if (code === RC.PURCHASE_NOT_ALLOWED) return { kind: 'not_allowed' };
  if (code === RC.PRODUCT_NOT_AVAILABLE) return { kind: 'product_unavailable' };
  if (code === RC.OPERATION_IN_PROGRESS) return { kind: 'in_progress' };
  // PRODUCT_ALREADY_PURCHASED falls through: the caller refreshes CustomerInfo
  // and only the entitlement decides whether Pro is active.
  return { kind: 'failed', message: e.message || 'The purchase could not be completed.' };
}

export function restoreOutcomeFromError(err: unknown): RestoreOutcome {
  const e = (err ?? {}) as RcError;
  const code = e.code != null ? String(e.code) : '';
  if (code === RC.RECEIPT_ALREADY_IN_USE || code === RC.RECEIPT_IN_USE_BY_OTHER_SUBSCRIBER) {
    return { kind: 'already_owned_elsewhere' };
  }
  if (code === RC.NETWORK || code === RC.OFFLINE_CONNECTION) return { kind: 'network' };
  return { kind: 'failed', message: e.message || 'Purchases could not be restored.' };
}

export function isProductAlreadyPurchased(err: unknown): boolean {
  const e = (err ?? {}) as RcError;
  return String(e.code ?? '') === RC.PRODUCT_ALREADY_PURCHASED;
}

/** Student-facing copy for each outcome. None of them claims success unless Pro is active. */
export function purchaseMessage(outcome: PurchaseOutcome): string {
  switch (outcome.kind) {
    case 'activated':
      return 'SCHOLAR Pro is active. Thank you!';
    case 'cancelled':
      return 'Purchase cancelled. You have not been charged.';
    case 'pending':
      return 'Your purchase is pending approval. Pro unlocks once the store confirms payment.';
    case 'not_activated':
      return 'The store did not confirm an active SCHOLAR Pro subscription. Pro is not active. If you were charged, use Restore Purchases.';
    case 'already_owned_elsewhere':
      return 'This store account’s subscription belongs to a different SCHOLAR account. Sign in to that account to use it.';
    case 'network':
      return 'Network problem. The purchase was not completed — check your connection and try again.';
    case 'not_allowed':
      return 'Purchases are not allowed on this device or store account.';
    case 'product_unavailable':
      return 'This plan is not available for purchase right now.';
    case 'in_progress':
      return 'Another purchase is already in progress.';
    case 'failed':
      return `The purchase failed: ${outcome.message}`;
  }
}

export function restoreMessage(outcome: RestoreOutcome): string {
  switch (outcome.kind) {
    case 'restored':
      return 'Purchases restored. SCHOLAR Pro is active.';
    case 'nothing_to_restore':
      return 'No active SCHOLAR Pro subscription was found for this store account.';
    case 'already_owned_elsewhere':
      return 'This store account’s subscription belongs to a different SCHOLAR account and was not moved.';
    case 'network':
      return 'Network problem. Could not restore purchases — try again when you are online.';
    case 'failed':
      return `Could not restore purchases: ${outcome.message}`;
  }
}

export function unavailableMessage(reason: UnavailableReason): string {
  switch (reason) {
    case 'web':
      return 'SCHOLAR Pro can be purchased in the SCHOLAR iOS and Android apps. Purchases are not available on the web.';
    case 'expo_go':
      return 'Purchases need a SCHOLAR development or store build. They are not available in Expo Go.';
    case 'not_configured':
      return 'Purchases are not configured for this build yet.';
    case 'invalid_key':
      return 'Purchases are misconfigured for this build (not a store SDK key).';
    case 'unsupported_platform':
      return 'Purchases are not supported on this platform.';
  }
}

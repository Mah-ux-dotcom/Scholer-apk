/**
 * SubscriptionService — the one place that talks to RevenueCat (through a
 * PurchasesAdapter) and owns SCHOLAR's subscription state.
 *
 * Identity: the RevenueCat App User ID is always the Supabase auth user id.
 * RevenueCat is configured with that id (never anonymously), switched with
 * logIn() when another student signs in and logged out on sign-out. State is
 * only derived from CustomerInfo after RevenueCat's current App User ID has
 * been confirmed to equal the signed-in student's id, so one student's
 * entitlement can never be shown to another. Results of calls that started
 * for a previous student are discarded (generation counter).
 *
 * This file is platform-free; the RevenueCat SDK lives in the adapters.
 */
import {
  PlanOption,
  PurchaseOutcome,
  RcCustomerInfo,
  RcOffering,
  RestoreOutcome,
  SubscriptionState,
  UnavailableReason,
  isProductAlreadyPurchased,
  plansFromOffering,
  purchaseOutcomeFromError,
  restoreOutcomeFromError,
  stateFromCustomerInfo,
} from './model';

export interface PurchasesAdapter {
  /** null when native purchases can be used in this runtime, else why not. */
  availability(): UnavailableReason | null;
  /** Configures the SDK for the first time, identified as `appUserId`. */
  configure(appUserId: string): Promise<void>;
  /** Switches the configured SDK to another identified user. */
  logIn(appUserId: string): Promise<RcCustomerInfo>;
  /** Detaches the current user (RevenueCat then holds an anonymous id). */
  logOut(): Promise<void>;
  currentAppUserId(): Promise<string>;
  getCustomerInfo(): Promise<RcCustomerInfo>;
  getCurrentOffering(): Promise<RcOffering | null>;
  /** Purchases a package from the most recently fetched current offering. */
  purchasePackage(packageId: string): Promise<RcCustomerInfo>;
  restorePurchases(): Promise<RcCustomerInfo>;
  /** Subscribes to SDK-pushed CustomerInfo updates; returns an unsubscribe. */
  onCustomerInfoUpdate(listener: (info: RcCustomerInfo) => void): () => void;
}

export type Operation = 'idle' | 'purchasing' | 'restoring';

export interface SubscriptionSnapshot {
  state: SubscriptionState;
  operation: Operation;
}

export type PlansResult =
  | { kind: 'ok'; plans: PlanOption[] }
  | { kind: 'none' }
  | { kind: 'unavailable'; reason: UnavailableReason }
  | { kind: 'error'; message: string };

type Listener = (snapshot: SubscriptionSnapshot) => void;

function errorMessage(e: unknown, fallback: string): string {
  if (e && typeof e === 'object' && 'message' in e && typeof (e as { message: unknown }).message === 'string') {
    return (e as { message: string }).message || fallback;
  }
  return fallback;
}

export class SubscriptionService {
  private snapshot: SubscriptionSnapshot = { state: { kind: 'signed_out' }, operation: 'idle' };
  private listeners = new Set<Listener>();
  private userId: string | null = null;
  /** Incremented on every identity change; stale async results are dropped. */
  private generation = 0;
  private configured = false;
  /** Last CustomerInfo confirmed to belong to `userId` (for offline fallback). */
  private lastConfirmedInfo: RcCustomerInfo | null = null;
  private unsubscribeUpdates: (() => void) | null = null;
  private identityQueue: Promise<void> = Promise.resolve();
  /** >0 while an identity switch (configure/logIn/logOut) is running. */
  private switching = 0;

  constructor(private readonly adapter: PurchasesAdapter, private readonly now: () => Date = () => new Date()) {}

  getSnapshot(): SubscriptionSnapshot {
    return this.snapshot;
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit(next: Partial<SubscriptionSnapshot>) {
    this.snapshot = { ...this.snapshot, ...next };
    for (const l of this.listeners) l(this.snapshot);
  }

  /**
   * Called whenever the signed-in Supabase user changes (null = signed out).
   * Calls are serialized so logOut/logIn never interleave.
   */
  setUser(userId: string | null): Promise<void> {
    if (userId === this.userId) return this.identityQueue;
    // Synchronously forget the previous student's state before any await, and
    // invalidate every in-flight call that started for them.
    const gen = ++this.generation;
    const previous = this.userId;
    this.userId = userId;
    this.lastConfirmedInfo = null;
    this.emit({ state: userId ? { kind: 'loading' } : { kind: 'signed_out' }, operation: 'idle' });
    const run = () => this.applyUser(gen, previous, userId);
    this.identityQueue = this.identityQueue.then(run, run);
    return this.identityQueue;
  }

  private async applyUser(gen: number, previous: string | null, userId: string | null): Promise<void> {
    this.switching++;
    try {
      await this.switchIdentity(gen, previous, userId);
    } finally {
      this.switching--;
    }
  }

  private async switchIdentity(gen: number, previous: string | null, userId: string | null): Promise<void> {
    const reason = this.adapter.availability();
    if (reason) {
      if (userId && gen === this.generation) this.emit({ state: { kind: 'unavailable', reason } });
      return;
    }

    if (!userId) {
      // Detach RevenueCat from the student who signed out.
      if (this.configured && previous) {
        try {
          await this.adapter.logOut();
        } catch {
          // Already anonymous or offline: nothing is shown while signed out,
          // and the next sign-in switches identity with logIn() regardless.
        }
      }
      return;
    }

    // Superseded by a newer sign-in/sign-out before we got here.
    if (gen !== this.generation) return;
    try {
      let info: RcCustomerInfo;
      if (!this.configured) {
        await this.adapter.configure(userId);
        this.configured = true;
        // Pushed updates only trigger a re-read; the payload itself is never
        // trusted because it may have been produced for a previous identity.
        this.unsubscribeUpdates = this.adapter.onCustomerInfoUpdate(() => {
          void this.refresh();
        });
        info = await this.adapter.getCustomerInfo();
      } else {
        info = await this.adapter.logIn(userId);
      }
      await this.applyInfo(gen, info);
    } catch (e) {
      if (gen !== this.generation) return;
      this.emit({ state: { kind: 'error', message: errorMessage(e, 'Could not load your subscription status.') } });
    }
  }

  /** Verifies identity, then derives state. Returns the new state (or null if stale). */
  private async applyInfo(gen: number, info: RcCustomerInfo): Promise<SubscriptionState | null> {
    const appUserId = await this.adapter.currentAppUserId();
    if (gen !== this.generation) return null;
    const confirmed = !!this.userId && appUserId === this.userId;
    const state = stateFromCustomerInfo(info, confirmed, this.now());
    if (confirmed && (state.kind === 'pro' || state.kind === 'free')) this.lastConfirmedInfo = info;
    this.emit({ state });
    return state;
  }

  /**
   * Re-reads CustomerInfo. If it can't be refreshed (offline), keeps only the
   * last state confirmed for this student, re-checked for expiry; never
   * upgrades Free to Pro without a confirmed entitlement.
   */
  async refresh(): Promise<void> {
    if (!this.userId || this.adapter.availability()) return;
    const gen = this.generation;
    if (!this.configured) {
      // Configuration failed earlier (e.g. offline at sign-in): try again.
      const userId = this.userId;
      this.emit({ state: { kind: 'loading' } });
      const run = () => this.applyUser(gen, null, userId);
      this.identityQueue = this.identityQueue.then(run, run);
      return this.identityQueue;
    }
    // An identity switch in progress sets the state itself when it finishes.
    if (this.switching > 0) return;
    try {
      // The SDK must already be on this student before and after the read.
      const before = await this.adapter.currentAppUserId();
      if (gen !== this.generation || this.switching > 0) return;
      if (before !== this.userId) {
        this.emit({ state: stateFromCustomerInfo(null, false, this.now()) });
        return;
      }
      const info = await this.adapter.getCustomerInfo();
      if (this.switching > 0) return;
      await this.applyInfo(gen, info);
    } catch (e) {
      if (gen !== this.generation || this.switching > 0) return;
      if (this.lastConfirmedInfo) {
        this.emit({ state: stateFromCustomerInfo(this.lastConfirmedInfo, true, this.now()) });
      } else {
        this.emit({ state: { kind: 'error', message: errorMessage(e, 'Could not refresh your subscription status.') } });
      }
    }
  }

  async getPlans(): Promise<PlansResult> {
    const reason = this.adapter.availability();
    if (reason) return { kind: 'unavailable', reason };
    if (!this.userId || !this.configured) return { kind: 'error', message: 'Sign in to see SCHOLAR Pro plans.' };
    try {
      const plans = plansFromOffering(await this.adapter.getCurrentOffering());
      return plans.length ? { kind: 'ok', plans } : { kind: 'none' };
    } catch (e) {
      return { kind: 'error', message: errorMessage(e, 'Could not load SCHOLAR Pro plans.') };
    }
  }

  /**
   * Buys a package. Pro is unlocked only if the resulting CustomerInfo — for
   * the confirmed current student — has an active scholar_pro entitlement.
   * Returning from the store sheet is never treated as success on its own.
   */
  async purchase(packageId: string): Promise<PurchaseOutcome> {
    if (this.snapshot.operation !== 'idle') return { kind: 'in_progress' };
    if (this.snapshot.state.kind === 'pro') return { kind: 'activated' };
    // Only a confirmed Free student can start a purchase (not while loading,
    // unavailable or after an identity/status error).
    if (this.snapshot.state.kind !== 'free') return { kind: 'product_unavailable' };
    const reason = this.adapter.availability();
    if (reason || !this.userId || !this.configured) return { kind: 'product_unavailable' };
    const gen = this.generation;
    this.emit({ operation: 'purchasing' });
    try {
      let info: RcCustomerInfo;
      try {
        info = await this.adapter.purchasePackage(packageId);
      } catch (e) {
        if (!isProductAlreadyPurchased(e)) throw e;
        // Already subscribed on this store account: let the entitlement decide.
        info = await this.adapter.getCustomerInfo();
      }
      const state = await this.applyInfo(gen, info);
      if (state === null) return { kind: 'failed', message: 'You signed out during the purchase.' };
      return state.kind === 'pro' ? { kind: 'activated' } : { kind: 'not_activated' };
    } catch (e) {
      return purchaseOutcomeFromError(e);
    } finally {
      if (gen === this.generation) this.emit({ operation: 'idle' });
    }
  }

  /** Restores store purchases; on failure the current valid state is kept. */
  async restore(): Promise<RestoreOutcome> {
    if (this.snapshot.operation !== 'idle') return { kind: 'failed', message: 'Another operation is in progress.' };
    const reason = this.adapter.availability();
    if (reason || !this.userId || !this.configured) return { kind: 'failed', message: 'Purchases are not available here.' };
    const gen = this.generation;
    this.emit({ operation: 'restoring' });
    try {
      const info = await this.adapter.restorePurchases();
      const state = await this.applyInfo(gen, info);
      if (state === null) return { kind: 'failed', message: 'You signed out during the restore.' };
      return state.kind === 'pro' ? { kind: 'restored' } : { kind: 'nothing_to_restore' };
    } catch (e) {
      return restoreOutcomeFromError(e);
    } finally {
      if (gen === this.generation) this.emit({ operation: 'idle' });
    }
  }

  dispose() {
    this.unsubscribeUpdates?.();
    this.listeners.clear();
  }
}

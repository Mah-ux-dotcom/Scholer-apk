import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { AppState } from 'react-native';
import { useAuth } from '@/lib/auth';
import { createPurchasesAdapter } from './adapter';
import { SubscriptionService, type PlansResult, type SubscriptionSnapshot } from './service';
import { hasProAccess, type PurchaseOutcome, type RestoreOutcome, type SubscriptionState } from './model';

interface SubscriptionContextValue {
  state: SubscriptionState;
  operation: SubscriptionSnapshot['operation'];
  /** True only for a confirmed, active scholar_pro entitlement. */
  isPro: boolean;
  getPlans: () => Promise<PlansResult>;
  purchase: (packageId: string) => Promise<PurchaseOutcome>;
  restore: () => Promise<RestoreOutcome>;
  refresh: () => Promise<void>;
}

const SubscriptionContext = createContext<SubscriptionContextValue | null>(null);

/**
 * App-wide SCHOLAR Pro state. Follows the Supabase session: the RevenueCat
 * identity is switched whenever the signed-in student changes.
 */
export function SubscriptionProvider({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const [service] = useState(() => new SubscriptionService(createPurchasesAdapter()));
  const [snapshot, setSnapshot] = useState<SubscriptionSnapshot>(() => service.getSnapshot());

  useEffect(() => {
    const unsubscribe = service.subscribe(setSnapshot);
    return () => {
      unsubscribe();
    };
  }, [service]);

  const userId = user?.id ?? null;
  useEffect(() => {
    void service.setUser(userId);
  }, [service, userId]);

  // Re-check the entitlement when the app returns to the foreground
  // (renewals, cancellations and expiries made outside the app).
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') void service.refresh();
    });
    return () => sub.remove();
  }, [service]);

  const getPlans = useCallback(() => service.getPlans(), [service]);
  const purchase = useCallback((id: string) => service.purchase(id), [service]);
  const restore = useCallback(() => service.restore(), [service]);
  const refresh = useCallback(() => service.refresh(), [service]);

  const value = useMemo<SubscriptionContextValue>(
    () => ({
      state: snapshot.state,
      operation: snapshot.operation,
      isPro: hasProAccess(snapshot.state),
      getPlans,
      purchase,
      restore,
      refresh,
    }),
    [snapshot, getPlans, purchase, restore, refresh],
  );

  return <SubscriptionContext.Provider value={value}>{children}</SubscriptionContext.Provider>;
}

export function useSubscription(): SubscriptionContextValue {
  const value = useContext(SubscriptionContext);
  if (!value) throw new Error('useSubscription must be used inside SubscriptionProvider');
  return value;
}

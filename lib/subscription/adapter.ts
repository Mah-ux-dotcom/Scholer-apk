/**
 * Web / non-native adapter. Native store purchases don't exist in the browser,
 * so this adapter reports purchases as unavailable and never loads the
 * RevenueCat SDK. There is deliberately no simulated purchase path: a web
 * student is always shown as not having Pro on this device, with an honest
 * explanation. (Native builds use adapter.native.ts.)
 */
import { Platform } from 'react-native';
import type { PurchasesAdapter } from './service';

const unavailable = () => Promise.reject(new Error('Purchases are not available on this platform.'));

export function createPurchasesAdapter(): PurchasesAdapter {
  return {
    availability: () => (Platform.OS === 'web' ? 'web' : 'unsupported_platform'),
    configure: unavailable,
    logIn: unavailable,
    logOut: () => Promise.resolve(),
    currentAppUserId: unavailable,
    getCustomerInfo: unavailable,
    getCurrentOffering: unavailable,
    purchasePackage: unavailable,
    restorePurchases: unavailable,
    onCustomerInfoUpdate: () => () => {},
  };
}

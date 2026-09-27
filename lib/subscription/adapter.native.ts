/**
 * Native (iOS/Android) RevenueCat adapter. Metro picks this file for native
 * builds; the web build uses adapter.ts, which never loads the SDK.
 *
 * Requires a development or store build: Expo Go cannot load the native
 * RevenueCat module (the SDK would fall back to a browser/test mode there, so
 * SCHOLAR reports purchases as unavailable instead of using it).
 */
import { Platform } from 'react-native';
import Constants, { ExecutionEnvironment } from 'expo-constants';
import Purchases, {
  LOG_LEVEL,
  type CustomerInfo,
  type PurchasesOffering,
} from 'react-native-purchases';
import { validateApiKey, type RcCustomerInfo, type RcOffering, type UnavailableReason } from './model';
import type { PurchasesAdapter } from './service';

const IOS_KEY = process.env.EXPO_PUBLIC_REVENUECAT_IOS_API_KEY;
const ANDROID_KEY = process.env.EXPO_PUBLIC_REVENUECAT_ANDROID_API_KEY;

function platformKey(): { key: string | undefined; reason: UnavailableReason | null } {
  if (Platform.OS === 'ios') return { key: IOS_KEY, reason: validateApiKey('ios', IOS_KEY) };
  if (Platform.OS === 'android') return { key: ANDROID_KEY, reason: validateApiKey('android', ANDROID_KEY) };
  return { key: undefined, reason: 'unsupported_platform' };
}

let lastOffering: PurchasesOffering | null = null;

export function createPurchasesAdapter(): PurchasesAdapter {
  return {
    availability() {
      if (Constants.executionEnvironment === ExecutionEnvironment.StoreClient) return 'expo_go';
      return platformKey().reason;
    },

    async configure(appUserId) {
      const { key } = platformKey();
      if (!key) throw new Error('RevenueCat is not configured.');
      if (__DEV__) Purchases.setLogLevel(LOG_LEVEL.WARN);
      Purchases.configure({
        apiKey: key,
        appUserID: appUserId,
        // Trusted entitlements: responses are signature-checked; a FAILED
        // verification keeps Pro locked (see stateFromCustomerInfo).
        entitlementVerificationMode: Purchases.ENTITLEMENT_VERIFICATION_MODE.INFORMATIONAL,
      });
    },

    async logIn(appUserId) {
      const { customerInfo } = await Purchases.logIn(appUserId);
      return customerInfo as unknown as RcCustomerInfo;
    },

    async logOut() {
      lastOffering = null;
      if (await Purchases.isAnonymous()) return;
      await Purchases.logOut();
    },

    currentAppUserId: () => Purchases.getAppUserID(),

    async getCustomerInfo() {
      return (await Purchases.getCustomerInfo()) as unknown as RcCustomerInfo;
    },

    async getCurrentOffering() {
      const offerings = await Purchases.getOfferings();
      lastOffering = offerings.current ?? null;
      return lastOffering as unknown as RcOffering | null;
    },

    async purchasePackage(packageId) {
      const pkg = lastOffering?.availablePackages.find((p) => p.identifier === packageId);
      if (!pkg) throw { code: '5', message: 'This plan is not available.' };
      const { customerInfo } = await Purchases.purchasePackage(pkg);
      return customerInfo as unknown as RcCustomerInfo;
    },

    async restorePurchases() {
      return (await Purchases.restorePurchases()) as unknown as RcCustomerInfo;
    },

    onCustomerInfoUpdate(listener) {
      const wrapped = (info: CustomerInfo) => listener(info as unknown as RcCustomerInfo);
      Purchases.addCustomerInfoUpdateListener(wrapped);
      return () => {
        Purchases.removeCustomerInfoUpdateListener(wrapped);
      };
    },
  };
}

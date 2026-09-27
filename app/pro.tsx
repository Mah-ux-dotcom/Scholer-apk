import { useCallback, useEffect, useState } from 'react';
import {
  StyleSheet,
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  Platform,
  ActivityIndicator,
  Linking,
} from 'react-native';
import { useRouter } from 'expo-router';
import { Crown, Check, ChevronLeft, BarChart3, Clock, TrendingUp, ListChecks, Shield, Info } from 'lucide-react-native';
import { Colors, Typography, Radius, Spacing } from '@/lib/theme';
import { useSubscription } from '@/lib/subscription/SubscriptionProvider';
import type { PlansResult } from '@/lib/subscription/service';
import {
  purchaseMessage,
  restoreMessage,
  unavailableMessage,
  type PlanOption,
} from '@/lib/subscription/model';

/** Only features that exist in this build (see app/insights.tsx). */
const PRO_FEATURES = [
  { icon: BarChart3, title: 'Study Insights', description: 'Your study time week by week for the last 8 weeks, plus your focus habits' },
  { icon: Clock, title: 'Best Time to Study', description: 'Your average session score by time of day' },
  { icon: TrendingUp, title: 'Subject Trends', description: 'How your mastery in each subject has changed over time' },
  { icon: ListChecks, title: 'Weak-Topic Study Plan', description: 'Your three weakest topics with a suggested next step (rule-based, not AI)' },
];

const ALWAYS_FREE = [
  'Study sessions and Prove It',
  'Scholar Score and Academic Record',
  'Leaderboards, seasons and competition rounds',
  'Opportunities, friends and challenges',
];

const PERIOD_LABEL: Record<PlanOption['period'], { title: string; per: string }> = {
  monthly: { title: 'Monthly', per: 'per month' },
  annual: { title: 'Annual', per: 'per year' },
};

const TERMS_URL = process.env.EXPO_PUBLIC_TERMS_URL;
const PRIVACY_URL = process.env.EXPO_PUBLIC_PRIVACY_URL;

function formatDate(iso: string | null): string {
  if (!iso) return '';
  return new Date(iso).toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' });
}

export default function ProScreen() {
  const router = useRouter();
  const sub = useSubscription();
  const [plans, setPlans] = useState<PlansResult | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [message, setMessage] = useState<{ text: string; ok: boolean } | null>(null);

  const loadPlans = useCallback(async () => {
    setPlans(null);
    const result = await sub.getPlans();
    setPlans(result);
    if (result.kind === 'ok') {
      setSelected((cur) => cur ?? (result.plans.find((p) => p.period === 'annual') ?? result.plans[0]).packageId);
    }
  }, [sub.getPlans]);

  // Plans can be fetched once RevenueCat knows who the student is.
  const ready = sub.state.kind === 'free' || sub.state.kind === 'unavailable' || sub.state.kind === 'error';
  useEffect(() => {
    if (ready && sub.state.kind !== 'error') void loadPlans();
  }, [ready, sub.state.kind, loadPlans]);

  const busy = sub.operation !== 'idle';

  const onPurchase = async () => {
    if (!selected) return;
    setMessage(null);
    const outcome = await sub.purchase(selected);
    setMessage({ text: purchaseMessage(outcome), ok: outcome.kind === 'activated' });
  };

  const onRestore = async () => {
    setMessage(null);
    const outcome = await sub.restore();
    setMessage({ text: restoreMessage(outcome), ok: outcome.kind === 'restored' });
  };

  const state = sub.state;
  const purchasesPossible = state.kind === 'free' || state.kind === 'pro';

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <TouchableOpacity
          style={styles.backButton}
          onPress={() => router.back()}
          hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
          accessibilityLabel="Close"
        >
          <ChevronLeft size={22} color={Colors.neutral[700]} strokeWidth={2} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>SCHOLAR PRO</Text>
        <View style={styles.backButtonPlaceholder} />
      </View>

      <ScrollView style={styles.scrollView} contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        <View style={styles.heroSection}>
          <View style={styles.crownContainer}>
            <Crown size={36} color={Colors.warning[500]} strokeWidth={2} />
          </View>
          <Text style={styles.heroTitle}>SCHOLAR PRO</Text>
          <Text style={styles.heroSubtitle}>Premium tools for students who want to study more effectively.</Text>
        </View>

        {state.kind === 'pro' ? (
          <View style={styles.activeCard} testID="paywall-pro-active">
            <Text style={styles.activeTitle}>SCHOLAR Pro is active</Text>
            {state.details.expiresAt ? (
              <Text style={styles.activeText}>
                {state.details.willRenew ? 'Renews' : 'Ends'} on {formatDate(state.details.expiresAt)}
                {state.details.isSandbox ? ' · sandbox (test) subscription' : ''}
              </Text>
            ) : null}
            {state.details.managementUrl ? (
              <TouchableOpacity onPress={() => Linking.openURL(state.details.managementUrl!)}>
                <Text style={styles.link}>Manage subscription</Text>
              </TouchableOpacity>
            ) : null}
            <TouchableOpacity style={styles.secondaryButton} onPress={() => router.push('/insights')}>
              <Text style={styles.secondaryButtonText}>OPEN STUDY INSIGHTS</Text>
            </TouchableOpacity>
          </View>
        ) : null}

        <View style={styles.featuresList}>
          {PRO_FEATURES.map((feature) => (
            <View key={feature.title} style={styles.featureItem}>
              <View style={styles.featureIconContainer}>
                <feature.icon size={18} color={Colors.primary[600]} strokeWidth={2} />
              </View>
              <View style={styles.featureInfo}>
                <Text style={styles.featureTitle}>{feature.title}</Text>
                <Text style={styles.featureDescription}>{feature.description}</Text>
              </View>
            </View>
          ))}
        </View>

        <View style={styles.freeBox}>
          <Text style={styles.freeTitle}>Always free</Text>
          {ALWAYS_FREE.map((f) => (
            <View key={f} style={styles.trustRow}>
              <Check size={14} color={Colors.success[600]} strokeWidth={2.5} />
              <Text style={styles.trustText}>{f}</Text>
            </View>
          ))}
        </View>

        {state.kind !== 'pro' ? (
          <View style={styles.plansSection}>
            <Text style={styles.plansTitle}>Choose your plan</Text>
            <PlanArea
              stateKind={state.kind}
              stateMessage={
                state.kind === 'unavailable'
                  ? unavailableMessage(state.reason)
                  : state.kind === 'error'
                  ? state.message
                  : null
              }
              plans={plans}
              selected={selected}
              onSelect={setSelected}
              onRetry={state.kind === 'error' ? sub.refresh : loadPlans}
            />
          </View>
        ) : null}

        {state.kind === 'free' && plans?.kind === 'ok' ? (
          <TouchableOpacity
            style={[styles.purchaseButton, (busy || !selected) && styles.disabled]}
            onPress={onPurchase}
            disabled={busy || !selected}
            activeOpacity={0.85}
            accessibilityLabel="Subscribe to SCHOLAR Pro"
          >
            {sub.operation === 'purchasing' ? (
              <ActivityIndicator color={Colors.neutral[0]} />
            ) : (
              <Crown size={20} color={Colors.neutral[0]} strokeWidth={2} />
            )}
            <Text style={styles.purchaseButtonText}>{sub.operation === 'purchasing' ? 'PROCESSING…' : 'SUBSCRIBE'}</Text>
          </TouchableOpacity>
        ) : null}

        {message ? (
          <Text style={[styles.message, message.ok ? styles.messageOk : styles.messageWarn]} testID="paywall-message">
            {message.text}
          </Text>
        ) : null}

        {purchasesPossible ? (
          <TouchableOpacity style={styles.restoreButton} onPress={onRestore} disabled={busy} accessibilityLabel="Restore purchases">
            <Text style={styles.restoreText}>{sub.operation === 'restoring' ? 'RESTORING…' : 'Restore Purchases'}</Text>
          </TouchableOpacity>
        ) : null}

        {purchasesPossible ? (
          <Text style={styles.disclosure}>
            SCHOLAR Pro is an auto-renewing subscription. Payment is charged to your{' '}
            {Platform.OS === 'ios' ? 'Apple ID' : 'Google Play'} account at confirmation of purchase. It renews
            automatically at the price shown unless cancelled at least 24 hours before the end of the current period.
            You can manage or cancel it at any time in your store account settings.
          </Text>
        ) : null}

        {TERMS_URL || PRIVACY_URL ? (
          <View style={styles.legalRow}>
            {TERMS_URL ? (
              <TouchableOpacity onPress={() => Linking.openURL(TERMS_URL)}>
                <Text style={styles.link}>Terms of Use</Text>
              </TouchableOpacity>
            ) : null}
            {PRIVACY_URL ? (
              <TouchableOpacity onPress={() => Linking.openURL(PRIVACY_URL)}>
                <Text style={styles.link}>Privacy Policy</Text>
              </TouchableOpacity>
            ) : null}
          </View>
        ) : null}

        <View style={styles.trustSection}>
          <View style={styles.trustRow}>
            <Shield size={14} color={Colors.neutral[400]} strokeWidth={2} />
            <Text style={styles.trustText}>Payments are processed by the App Store or Google Play through RevenueCat.</Text>
          </View>
          <View style={styles.trustRow}>
            <Check size={14} color={Colors.neutral[400]} strokeWidth={2} />
            <Text style={styles.trustText}>
              Pro never changes your Scholar Score, rank, qualification, competition results or achievements.
            </Text>
          </View>
        </View>

        <View style={styles.bottomSpacer} />
      </ScrollView>
    </View>
  );
}

function PlanArea({
  stateKind,
  stateMessage,
  plans,
  selected,
  onSelect,
  onRetry,
}: {
  stateKind: string;
  stateMessage: string | null;
  plans: PlansResult | null;
  selected: string | null;
  onSelect: (id: string) => void;
  onRetry: () => void;
}) {
  if (stateKind === 'loading' || stateKind === 'signed_out') {
    return (
      <View style={styles.planState}>
        <ActivityIndicator color={Colors.primary[500]} />
        <Text style={styles.planStateText}>Checking your subscription…</Text>
      </View>
    );
  }
  if (stateMessage) {
    return (
      <View style={styles.planState} testID="paywall-unavailable">
        <Info size={18} color={Colors.neutral[500]} strokeWidth={2} />
        <Text style={styles.planStateText}>{stateMessage}</Text>
        <Text style={styles.planStateSub}>No purchase was made and nothing has changed on your account.</Text>
        {stateKind === 'error' ? (
          <TouchableOpacity onPress={onRetry}>
            <Text style={styles.link}>Try again</Text>
          </TouchableOpacity>
        ) : null}
      </View>
    );
  }
  if (!plans) {
    return (
      <View style={styles.planState}>
        <ActivityIndicator color={Colors.primary[500]} />
        <Text style={styles.planStateText}>Loading plans…</Text>
      </View>
    );
  }
  if (plans.kind !== 'ok') {
    const text =
      plans.kind === 'none'
        ? 'No SCHOLAR Pro plans are available right now.'
        : plans.kind === 'unavailable'
        ? unavailableMessage(plans.reason)
        : plans.message;
    return (
      <View style={styles.planState} testID="paywall-unavailable">
        <Info size={18} color={Colors.neutral[500]} strokeWidth={2} />
        <Text style={styles.planStateText}>{text}</Text>
        {plans.kind !== 'unavailable' ? (
          <TouchableOpacity onPress={onRetry}>
            <Text style={styles.link}>Try again</Text>
          </TouchableOpacity>
        ) : null}
      </View>
    );
  }
  return (
    <View style={styles.planList}>
      {plans.plans.map((plan) => {
        const isSel = selected === plan.packageId;
        return (
          <TouchableOpacity
            key={plan.packageId}
            style={[styles.planCard, isSel && styles.planCardSelected]}
            onPress={() => onSelect(plan.packageId)}
            activeOpacity={0.7}
            accessibilityLabel={`${PERIOD_LABEL[plan.period].title} plan`}
          >
            <View style={styles.planLeft}>
              <View style={[styles.radioButton, isSel && styles.radioButtonSelected]}>
                {isSel && <Check size={14} color={Colors.neutral[0]} strokeWidth={3} />}
              </View>
              <Text style={styles.planTitle}>{PERIOD_LABEL[plan.period].title}</Text>
            </View>
            <View style={styles.planRight}>
              <Text style={styles.planPrice}>{plan.priceString}</Text>
              <Text style={styles.planPeriod}>{PERIOD_LABEL[plan.period].per}</Text>
            </View>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.neutral[50] },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.md,
    paddingTop: Platform.OS === 'web' ? Spacing.lg : Spacing.xl,
    paddingBottom: Spacing.sm,
    backgroundColor: Colors.neutral[0],
    borderBottomWidth: 1,
    borderBottomColor: Colors.neutral[200],
  },
  backButton: { width: 40, height: 40, justifyContent: 'center', alignItems: 'center' },
  backButtonPlaceholder: { width: 40 },
  headerTitle: { fontFamily: Typography.fontFamilyBold, fontSize: 16, color: Colors.neutral[900] },
  scrollView: { flex: 1 },
  scrollContent: { padding: Spacing.md, width: '100%', maxWidth: 560, alignSelf: 'center' },
  heroSection: { alignItems: 'center', paddingVertical: Spacing.xl },
  crownContainer: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: Colors.warning[50],
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: Spacing.md,
  },
  heroTitle: { fontFamily: Typography.fontFamilyBold, fontSize: 24, color: Colors.neutral[900], textAlign: 'center' },
  heroSubtitle: {
    fontFamily: Typography.fontFamilyRegular,
    fontSize: 14,
    color: Colors.neutral[500],
    textAlign: 'center',
    marginTop: 6,
    lineHeight: 20,
  },
  activeCard: {
    backgroundColor: Colors.success[50],
    borderColor: Colors.success[500],
    borderWidth: 1,
    borderRadius: Radius.lg,
    padding: Spacing.md,
    marginBottom: Spacing.lg,
    gap: 6,
  },
  activeTitle: { fontFamily: Typography.fontFamilyBold, fontSize: 15, color: Colors.success[700] },
  activeText: { fontFamily: Typography.fontFamilyRegular, fontSize: 13, color: Colors.neutral[700] },
  featuresList: { gap: Spacing.sm, marginBottom: Spacing.lg },
  featureItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: Colors.neutral[0],
    borderRadius: Radius.lg,
    padding: Spacing.md,
    borderWidth: 1,
    borderColor: Colors.neutral[200],
  },
  featureIconContainer: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: Colors.primary[50],
    justifyContent: 'center',
    alignItems: 'center',
  },
  featureInfo: { flex: 1 },
  featureTitle: { fontFamily: Typography.fontFamilySemiBold, fontSize: 14, color: Colors.neutral[900] },
  featureDescription: { fontFamily: Typography.fontFamilyRegular, fontSize: 12, color: Colors.neutral[500], marginTop: 2 },
  freeBox: {
    backgroundColor: Colors.neutral[0],
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: Colors.neutral[200],
    padding: Spacing.md,
    gap: 6,
    marginBottom: Spacing.lg,
  },
  freeTitle: { fontFamily: Typography.fontFamilyBold, fontSize: 14, color: Colors.neutral[900], marginBottom: 2 },
  plansSection: { marginBottom: Spacing.md },
  plansTitle: { fontFamily: Typography.fontFamilyBold, fontSize: 18, color: Colors.neutral[900], marginBottom: Spacing.md },
  planState: {
    alignItems: 'center',
    gap: 8,
    backgroundColor: Colors.neutral[0],
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: Colors.neutral[200],
    padding: Spacing.lg,
  },
  planStateText: { fontFamily: Typography.fontFamilyMedium, fontSize: 14, color: Colors.neutral[700], textAlign: 'center' },
  planStateSub: { fontFamily: Typography.fontFamilyRegular, fontSize: 12, color: Colors.neutral[500], textAlign: 'center' },
  planList: { gap: Spacing.sm },
  planCard: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: Colors.neutral[0],
    borderRadius: Radius.lg,
    padding: Spacing.md,
    borderWidth: 1.5,
    borderColor: Colors.neutral[200],
  },
  planCardSelected: { borderColor: Colors.primary[500], backgroundColor: Colors.primary[50] },
  planLeft: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  radioButton: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 2,
    borderColor: Colors.neutral[300],
    justifyContent: 'center',
    alignItems: 'center',
  },
  radioButtonSelected: { borderColor: Colors.primary[600], backgroundColor: Colors.primary[600] },
  planTitle: { fontFamily: Typography.fontFamilySemiBold, fontSize: 15, color: Colors.neutral[900] },
  planRight: { alignItems: 'flex-end' },
  planPrice: { fontFamily: Typography.fontFamilyBold, fontSize: 18, color: Colors.neutral[900] },
  planPeriod: { fontFamily: Typography.fontFamilyRegular, fontSize: 11, color: Colors.neutral[500] },
  purchaseButton: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 10,
    backgroundColor: Colors.primary[600],
    borderRadius: Radius.lg,
    paddingVertical: Spacing.md + 2,
    marginBottom: Spacing.sm,
  },
  purchaseButtonText: { fontFamily: Typography.fontFamilyBold, fontSize: 16, color: Colors.neutral[0], letterSpacing: 1 },
  disabled: { opacity: 0.5 },
  message: { fontFamily: Typography.fontFamilyMedium, fontSize: 13, textAlign: 'center', marginBottom: Spacing.sm, lineHeight: 18 },
  messageOk: { color: Colors.success[700] },
  messageWarn: { color: Colors.neutral[700] },
  restoreButton: { alignItems: 'center', paddingVertical: Spacing.sm },
  restoreText: { fontFamily: Typography.fontFamilySemiBold, fontSize: 14, color: Colors.primary[600] },
  secondaryButton: {
    marginTop: 6,
    borderWidth: 1.5,
    borderColor: Colors.primary[500],
    borderRadius: Radius.md,
    paddingVertical: 10,
    alignItems: 'center',
  },
  secondaryButtonText: { fontFamily: Typography.fontFamilyBold, fontSize: 13, color: Colors.primary[700], letterSpacing: 0.5 },
  disclosure: {
    fontFamily: Typography.fontFamilyRegular,
    fontSize: 11,
    color: Colors.neutral[500],
    lineHeight: 16,
    textAlign: 'center',
    marginVertical: Spacing.sm,
  },
  legalRow: { flexDirection: 'row', justifyContent: 'center', gap: Spacing.lg, marginBottom: Spacing.md },
  link: { fontFamily: Typography.fontFamilySemiBold, fontSize: 13, color: Colors.primary[600], textDecorationLine: 'underline' },
  trustSection: { gap: 8, backgroundColor: Colors.neutral[100], borderRadius: Radius.md, padding: Spacing.md },
  trustRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  trustText: { flex: 1, fontFamily: Typography.fontFamilyRegular, fontSize: 12, color: Colors.neutral[600], lineHeight: 16 },
  bottomSpacer: { height: Spacing.xxl },
});

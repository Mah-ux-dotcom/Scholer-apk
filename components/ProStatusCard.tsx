import { StyleSheet, View, Text, TouchableOpacity } from 'react-native';
import { useRouter } from 'expo-router';
import { Crown, ChevronRight, BarChart3, Lock } from 'lucide-react-native';
import { Colors, Typography, Radius, Spacing } from '@/lib/theme';
import { useSubscription } from '@/lib/subscription/SubscriptionProvider';
import { unavailableMessage, type SubscriptionState } from '@/lib/subscription/model';

function statusCopy(state: SubscriptionState): { status: string; detail: string; action: string } {
  switch (state.kind) {
    case 'pro':
      return {
        status: 'Active',
        detail: state.details.expiresAt
          ? `${state.details.willRenew ? 'Renews' : 'Ends'} ${new Date(state.details.expiresAt).toLocaleDateString()}`
          : 'Active',
        action: 'MANAGE',
      };
    case 'free':
      return { status: 'Free', detail: 'Study Insights, subject trends and a weak-topic plan', action: 'UPGRADE' };
    case 'unavailable':
      return { status: 'Not available here', detail: unavailableMessage(state.reason), action: 'DETAILS' };
    case 'error':
      return { status: 'Status unavailable', detail: state.message, action: 'DETAILS' };
    default:
      return { status: 'Checking…', detail: 'Loading your subscription status', action: '' };
  }
}

/** Profile: SCHOLAR Pro status (from RevenueCat only) and the path to the paywall. */
export function ProStatusCard() {
  const router = useRouter();
  const { state } = useSubscription();
  const copy = statusCopy(state);
  return (
    <TouchableOpacity
      style={styles.card}
      onPress={() => router.push('/pro')}
      activeOpacity={0.85}
      testID="pro-status-card"
      accessibilityLabel="SCHOLAR Pro status"
    >
      <View style={styles.left}>
        <Crown size={20} color={Colors.warning[600]} strokeWidth={2} />
        <View style={styles.info}>
          <Text style={styles.title}>
            SCHOLAR PRO · <Text testID="pro-status">{copy.status}</Text>
          </Text>
          <Text style={styles.detail}>{copy.detail}</Text>
        </View>
      </View>
      {copy.action ? <Text style={styles.action}>{copy.action}</Text> : null}
      <ChevronRight size={18} color={Colors.warning[600]} strokeWidth={2} />
    </TouchableOpacity>
  );
}

/** Profile overview: entry to the Pro Study Insights screen, locked unless Pro is confirmed. */
export function InsightsEntry() {
  const router = useRouter();
  const { isPro } = useSubscription();
  return (
    <TouchableOpacity
      style={styles.insights}
      onPress={() => router.push('/insights')}
      activeOpacity={0.85}
      testID="insights-entry"
      accessibilityLabel="Study Insights"
    >
      <BarChart3 size={18} color={Colors.primary[600]} strokeWidth={2} />
      <View style={styles.info}>
        <Text style={styles.insightsTitle}>Study Insights</Text>
        <Text style={styles.detail}>Weekly study time, focus habits, best time of day, subject trends</Text>
      </View>
      {isPro ? (
        <ChevronRight size={18} color={Colors.neutral[400]} strokeWidth={2} />
      ) : (
        <View style={styles.proTag}>
          <Lock size={11} color={Colors.warning[700]} strokeWidth={2.5} />
          <Text style={styles.proTagText}>PRO</Text>
        </View>
      )}
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    backgroundColor: Colors.warning[50],
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: Colors.warning[200],
    padding: Spacing.md,
    marginBottom: Spacing.md,
  },
  left: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12 },
  info: { flex: 1 },
  title: { fontFamily: Typography.fontFamilyBold, fontSize: 14, color: Colors.neutral[900] },
  detail: { fontFamily: Typography.fontFamilyRegular, fontSize: 12, color: Colors.neutral[600], marginTop: 2, lineHeight: 16 },
  action: { fontFamily: Typography.fontFamilyBold, fontSize: 12, color: Colors.warning[700], letterSpacing: 0.5 },
  insights: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: Colors.neutral[0],
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: Colors.neutral[200],
    padding: Spacing.md,
    marginTop: Spacing.md,
  },
  insightsTitle: { fontFamily: Typography.fontFamilySemiBold, fontSize: 14, color: Colors.neutral[900] },
  proTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: Colors.warning[100],
    borderRadius: Radius.full,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  proTagText: { fontFamily: Typography.fontFamilyBold, fontSize: 10, color: Colors.warning[700] },
});

import { useState, useCallback } from 'react';
import {
  StyleSheet,
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  Platform,
  Alert,
} from 'react-native';
import { useRouter } from 'expo-router';
import {
  Crown,
  Check,
  ChevronLeft,
  Brain,
  TrendingUp,
  Target,
  Sparkles,
  Award,
  Clock,
  Shield,
  X,
} from 'lucide-react-native';
import { Colors, Typography, Radius, Spacing } from '@/lib/theme';
import { Card } from '@/components/ui';
import { useStudentData } from '@/lib/useStudentData';

const PRO_FEATURES = [
  { icon: Brain, title: 'Advanced Assessments', description: 'Deeper question banks with adaptive difficulty' },
  { icon: TrendingUp, title: 'Detailed Mastery Analytics', description: 'Granular insights into every topic and skill' },
  { icon: Sparkles, title: 'AI Study Planning', description: 'Personalized study plans based on your patterns' },
  { icon: Target, title: 'Weak-Topic Analysis', description: 'Identify and target your knowledge gaps' },
  { icon: Award, title: 'Advanced Competition Modes', description: 'Premium competition features and tracking' },
  { icon: Clock, title: 'Advanced Historical Analytics', description: 'Full longitudinal performance tracking' },
  { icon: Shield, title: 'Ad-Free Experience', description: 'No interruptions, ever' },
  { icon: Brain, title: 'Exam Preparation Mode', description: 'Structured prep for upcoming exams' },
];

const PLANS = [
  {
    id: 'monthly',
    title: 'Monthly',
    price: '$7.99',
    period: '/ month',
    productId: 'scholar_pro_monthly',
    savings: null,
    popular: false,
  },
  {
    id: 'yearly',
    title: 'Yearly',
    price: '$59.99',
    period: '/ year',
    productId: 'scholar_pro_yearly',
    savings: 'Save 37%',
    popular: true,
  },
  {
    id: 'lifetime',
    title: 'Lifetime',
    price: '$199.99',
    period: ' one-time',
    productId: 'scholar_pro_lifetime',
    savings: 'Best Value',
    popular: false,
  },
];

export default function ProScreen() {
  const router = useRouter();
  const data = useStudentData();
  const [selectedPlan, setSelectedPlan] = useState('yearly');
  const [purchasing, setPurchasing] = useState(false);

  const handlePurchase = useCallback(async () => {
    setPurchasing(true);
    // RevenueCat integration point:
    // In production, this would call Purchases.purchasePackage() with the selected plan.
    // RevenueCat API keys are configured via environment variables:
    //   EXPO_PUBLIC_REVENUECAT_API_KEY_IOS / EXPO_PUBLIC_REVENUECAT_API_KEY_ANDROID
    // The actual SDK (react-native-purchases) requires a native build (EAS/Dev Client).
    // See: https://www.revenuecat.com/docs/getting-started/installation/expo

    // For the prototype, simulate the purchase flow:
    setTimeout(async () => {
      try {
        await data.updateProfile({ isPro: true });
      } catch (e) {
        setPurchasing(false);
        Alert.alert('Something went wrong', e instanceof Error ? e.message : String(e));
        return;
      }
      setPurchasing(false);
      Alert.alert(
        'SCHOLAR PRO Activated',
        'Welcome to SCHOLAR PRO. All premium features are now unlocked.',
        [{ text: 'Continue', onPress: () => router.replace('/(tabs)/profile') }],
      );
    }, 1500);
  }, [data, router]);

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <TouchableOpacity
          style={styles.backButton}
          onPress={() => router.back()}
          hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
        >
          <ChevronLeft size={22} color={Colors.neutral[700]} strokeWidth={2} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>SCHOLAR PRO</Text>
        <View style={styles.backButtonPlaceholder} />
      </View>

      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.heroSection}>
          <View style={styles.crownContainer}>
            <Crown size={36} color={Colors.warning[500]} strokeWidth={2} />
          </View>
          <Text style={styles.heroTitle}>Unlock Your Full Potential</Text>
          <Text style={styles.heroSubtitle}>
            Advanced tools to study smarter, prove deeper, and rise faster
          </Text>
        </View>

        <View style={styles.featuresList}>
          {PRO_FEATURES.map((feature, i) => (
            <View key={i} style={styles.featureItem}>
              <View style={styles.featureIconContainer}>
                <feature.icon size={18} color={Colors.primary[600]} strokeWidth={2} />
              </View>
              <View style={styles.featureInfo}>
                <Text style={styles.featureTitle}>{feature.title}</Text>
                <Text style={styles.featureDescription}>{feature.description}</Text>
              </View>
              <Check size={18} color={Colors.success[500]} strokeWidth={2.5} />
            </View>
          ))}
        </View>

        <View style={styles.plansSection}>
          <Text style={styles.plansTitle}>Choose Your Plan</Text>
          <View style={styles.planList}>
            {PLANS.map((plan) => (
              <TouchableOpacity
                key={plan.id}
                style={[
                  styles.planCard,
                  selectedPlan === plan.id && styles.planCardSelected,
                  plan.popular && styles.planCardPopular,
                ]}
                onPress={() => setSelectedPlan(plan.id)}
                activeOpacity={0.7}
              >
                <View style={styles.planLeft}>
                  <View
                    style={[
                      styles.radioButton,
                      selectedPlan === plan.id && styles.radioButtonSelected,
                    ]}
                  >
                    {selectedPlan === plan.id && (
                      <Check size={14} color={Colors.neutral[0]} strokeWidth={3} />
                    )}
                  </View>
                  <View>
                    <Text style={styles.planTitle}>{plan.title}</Text>
                    {plan.savings && (
                      <View style={styles.savingsBadge}>
                        <Text style={styles.savingsText}>{plan.savings}</Text>
                      </View>
                    )}
                  </View>
                </View>
                <View style={styles.planRight}>
                  <Text style={styles.planPrice}>{plan.price}</Text>
                  <Text style={styles.planPeriod}>{plan.period}</Text>
                </View>
              </TouchableOpacity>
            ))}
          </View>
        </View>

        <TouchableOpacity
          style={styles.purchaseButton}
          onPress={handlePurchase}
          disabled={purchasing}
          activeOpacity={0.85}
        >
          <Crown size={20} color={Colors.neutral[0]} strokeWidth={2} />
          <Text style={styles.purchaseButtonText}>
            {purchasing ? 'PROCESSING...' : 'START FREE TRIAL'}
          </Text>
        </TouchableOpacity>

        <Text style={styles.trialText}>
          7-day free trial. Cancel anytime. No commitment.
        </Text>

        <View style={styles.trustSection}>
          <View style={styles.trustRow}>
            <Shield size={14} color={Colors.neutral[400]} strokeWidth={2} />
            <Text style={styles.trustText}>
              Payment is processed securely by RevenueCat
            </Text>
          </View>
          <View style={styles.trustRow}>
            <Check size={14} color={Colors.neutral[400]} strokeWidth={2} />
            <Text style={styles.trustText}>
              Purchasing materials never increases your rank or score
            </Text>
          </View>
          <View style={styles.trustRow}>
            <Target size={14} color={Colors.neutral[400]} strokeWidth={2} />
            <Text style={styles.trustText}>
              Resources help you learn. Performance determines your rank.
            </Text>
          </View>
        </View>

        <View style={styles.bottomSpacer} />
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.neutral[50],
  },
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
  backButton: {
    width: 40,
    height: 40,
    justifyContent: 'center',
    alignItems: 'center',
  },
  backButtonPlaceholder: {
    width: 40,
  },
  headerTitle: {
    fontFamily: Typography.fontFamilyBold,
    fontSize: 16,
    color: Colors.neutral[900],
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    padding: Spacing.md,
  },
  heroSection: {
    alignItems: 'center',
    paddingVertical: Spacing.xl,
  },
  crownContainer: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: Colors.warning[50],
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: Spacing.md,
  },
  heroTitle: {
    fontFamily: Typography.fontFamilyBold,
    fontSize: 24,
    color: Colors.neutral[900],
    textAlign: 'center',
  },
  heroSubtitle: {
    fontFamily: Typography.fontFamilyRegular,
    fontSize: 14,
    color: Colors.neutral[500],
    textAlign: 'center',
    marginTop: 6,
    lineHeight: 20,
  },
  featuresList: {
    gap: Spacing.sm,
    marginBottom: Spacing.xl,
  },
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
  featureInfo: {
    flex: 1,
  },
  featureTitle: {
    fontFamily: Typography.fontFamilySemiBold,
    fontSize: 14,
    color: Colors.neutral[900],
  },
  featureDescription: {
    fontFamily: Typography.fontFamilyRegular,
    fontSize: 12,
    color: Colors.neutral[500],
    marginTop: 2,
  },
  plansSection: {
    marginBottom: Spacing.lg,
  },
  plansTitle: {
    fontFamily: Typography.fontFamilyBold,
    fontSize: 18,
    color: Colors.neutral[900],
    marginBottom: Spacing.md,
  },
  planList: {
    gap: Spacing.sm,
  },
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
  planCardSelected: {
    borderColor: Colors.primary[500],
    backgroundColor: Colors.primary[50],
  },
  planCardPopular: {
    borderWidth: 2,
  },
  planLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  radioButton: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 2,
    borderColor: Colors.neutral[300],
    justifyContent: 'center',
    alignItems: 'center',
  },
  radioButtonSelected: {
    borderColor: Colors.primary[600],
    backgroundColor: Colors.primary[600],
  },
  planTitle: {
    fontFamily: Typography.fontFamilySemiBold,
    fontSize: 15,
    color: Colors.neutral[900],
  },
  savingsBadge: {
    marginTop: 4,
  },
  savingsText: {
    fontFamily: Typography.fontFamilyBold,
    fontSize: 10,
    color: Colors.success[600],
  },
  planRight: {
    alignItems: 'flex-end',
  },
  planPrice: {
    fontFamily: Typography.fontFamilyBold,
    fontSize: 18,
    color: Colors.neutral[900],
  },
  planPeriod: {
    fontFamily: Typography.fontFamilyRegular,
    fontSize: 11,
    color: Colors.neutral[500],
  },
  purchaseButton: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 10,
    backgroundColor: Colors.primary[600],
    borderRadius: Radius.lg,
    paddingVertical: Spacing.md + 2,
    marginBottom: Spacing.sm,
    shadowColor: Colors.primary[600],
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.25,
    shadowRadius: 12,
    elevation: 4,
  },
  purchaseButtonText: {
    fontFamily: Typography.fontFamilyBold,
    fontSize: 16,
    color: Colors.neutral[0],
    letterSpacing: 1,
  },
  trialText: {
    fontFamily: Typography.fontFamilyRegular,
    fontSize: 12,
    color: Colors.neutral[500],
    textAlign: 'center',
    marginBottom: Spacing.xl,
  },
  trustSection: {
    gap: 8,
    backgroundColor: Colors.neutral[100],
    borderRadius: Radius.md,
    padding: Spacing.md,
  },
  trustRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  trustText: {
    flex: 1,
    fontFamily: Typography.fontFamilyRegular,
    fontSize: 12,
    color: Colors.neutral[500],
    lineHeight: 16,
  },
  bottomSpacer: {
    height: Spacing.xxl,
  },
});

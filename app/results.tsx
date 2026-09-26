import { useState } from 'react';
import {
  StyleSheet,
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  Platform,
} from 'react-native';
import { useRouter, useLocalSearchParams } from 'expo-router';
import {
  Trophy,
  TrendingUp,
  Brain,
  Clock,
  Target,
  Sparkles,
  ChevronRight,
  ArrowUpRight,
  ArrowDownRight,
  Minus,
} from 'lucide-react-native';
import { Colors, Typography, Radius, Spacing } from '@/lib/theme';
import { ScoreRing } from '@/components/ScoreRing';
import { Card, ProgressBar, Badge } from '@/components/ui';

export default function ResultsScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{
    subjectName: string;
    topicName: string;
    duration: string;
    focus: string;
    mastery: string;
    score: string;
    accuracy: string;
    correct: string;
    total: string;
    retention: string;
    oldScore: string;
    newScore: string;
    oldRank: string;
    newRank: string;
    color: string;
  }>();

  const sessionColor = params.color || Colors.primary[500];
  const score = parseFloat(params.score || '0');
  const focus = parseFloat(params.focus || '0');
  const mastery = parseFloat(params.mastery || '0');
  const accuracy = parseInt(params.accuracy || '0', 10);
  const correct = parseInt(params.correct || '0', 10);
  const total = parseInt(params.total || '0', 10);
  const oldScore = parseFloat(params.oldScore || '0');
  const newScore = parseFloat(params.newScore || '0');
  const oldRank = parseInt(params.oldRank || '0', 10);
  const newRank = parseInt(params.newRank || '0', 10);

  const scoreDelta = newScore - oldScore;
  const rankDelta = oldRank - newRank;

  return (
    <View style={styles.container}>
      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.celebrationHeader}>
          <View style={styles.celebrationIcon}>
            <Trophy size={32} color={Colors.warning[500]} strokeWidth={2} />
          </View>
          <Text style={styles.celebrationTitle}>SESSION COMPLETE</Text>
          <Text style={styles.celebrationSubtitle}>{params.subjectName}</Text>
          {params.topicName ? (
            <Text style={styles.celebrationTopic}>{params.topicName}</Text>
          ) : null}
        </View>

        <Card padding={Spacing.xl} style={styles.scoreCard}>
          <View style={styles.scoreRingContainer}>
            <ScoreRing
              score={score}
              size={140}
              label="Session Score"
              color={sessionColor}
            />
          </View>

          <View style={styles.scoreBreakdown}>
            <View style={styles.breakdownItem}>
              <View style={styles.breakdownHeader}>
                <Target size={16} color={Colors.neutral[500]} strokeWidth={2} />
                <Text style={styles.breakdownLabel}>Focus</Text>
              </View>
              <Text style={styles.breakdownValue}>
                {focus.toFixed(1)} <Text style={styles.breakdownMax}>/ 30</Text>
              </Text>
              <ProgressBar
                value={focus}
                max={30}
                color={Colors.success[500]}
                height={5}
              />
            </View>

            <View style={styles.breakdownDivider} />

            <View style={styles.breakdownItem}>
              <View style={styles.breakdownHeader}>
                <Brain size={16} color={Colors.neutral[500]} strokeWidth={2} />
                <Text style={styles.breakdownLabel}>Mastery</Text>
              </View>
              <Text style={styles.breakdownValue}>
                {mastery.toFixed(1)} <Text style={styles.breakdownMax}>/ 70</Text>
              </Text>
              <ProgressBar
                value={mastery}
                max={70}
                color={Colors.accent[500]}
                height={5}
              />
            </View>
          </View>
        </Card>

        <View style={styles.statsRow}>
          <View style={styles.statCard}>
            <Clock size={18} color={Colors.neutral[400]} strokeWidth={2} />
            <Text style={styles.statValue}>{params.duration} min</Text>
            <Text style={styles.statLabel}>Study Time</Text>
          </View>
          <View style={styles.statCard}>
            <Brain size={18} color={Colors.neutral[400]} strokeWidth={2} />
            <Text style={styles.statValue}>{accuracy}%</Text>
            <Text style={styles.statLabel}>Accuracy</Text>
          </View>
          <View style={styles.statCard}>
            <Sparkles size={18} color={Colors.neutral[400]} strokeWidth={2} />
            <Text style={styles.statValue}>{params.retention}</Text>
            <Text style={styles.statLabel}>Retention</Text>
          </View>
        </View>

        <Card padding={Spacing.lg} style={styles.impactCard}>
          <Text style={styles.impactTitle}>Your Impact</Text>

          <View style={styles.impactRow}>
            <View style={styles.impactLeft}>
              <TrendingUp size={18} color={Colors.primary[500]} strokeWidth={2} />
              <View>
                <Text style={styles.impactLabel}>Scholar Score</Text>
                <Text style={styles.impactOldValue}>{oldScore.toFixed(1)}</Text>
              </View>
            </View>
            <View style={styles.impactRight}>
              <Text style={styles.impactArrow}>→</Text>
              <Text style={styles.impactNewValue}>{newScore.toFixed(1)}</Text>
              {scoreDelta !== 0 && (
                <View
                  style={[
                    styles.deltaBadge,
                    scoreDelta > 0
                      ? { backgroundColor: Colors.success[100] }
                      : { backgroundColor: Colors.neutral[100] },
                  ]}
                >
                  <Text
                    style={[
                      styles.deltaText,
                      scoreDelta > 0 ? { color: Colors.success[700] } : { color: Colors.neutral[500] },
                    ]}
                  >
                    {scoreDelta > 0 ? '+' : ''}
                    {scoreDelta.toFixed(1)}
                  </Text>
                </View>
              )}
            </View>
          </View>

          <View style={styles.impactDivider} />

          <View style={styles.impactRow}>
            <View style={styles.impactLeft}>
              <Trophy size={18} color={Colors.warning[500]} strokeWidth={2} />
              <View>
                <Text style={styles.impactLabel}>Global Rank</Text>
                <Text style={styles.impactOldValue}>#{oldRank.toLocaleString()}</Text>
              </View>
            </View>
            <View style={styles.impactRight}>
              <Text style={styles.impactArrow}>→</Text>
              <Text style={styles.impactNewValue}>#{newRank.toLocaleString()}</Text>
              {rankDelta !== 0 && (
                <View
                  style={[
                    styles.deltaBadge,
                    rankDelta > 0
                      ? { backgroundColor: Colors.success[100] }
                      : { backgroundColor: Colors.error[100] },
                  ]}
                >
                  {rankDelta > 0 ? (
                    <ArrowUpRight size={12} color={Colors.success[700]} strokeWidth={2.5} />
                  ) : rankDelta < 0 ? (
                    <ArrowDownRight size={12} color={Colors.error[700]} strokeWidth={2.5} />
                  ) : (
                    <Minus size={12} color={Colors.neutral[500]} strokeWidth={2.5} />
                  )}
                  <Text
                    style={[
                      styles.deltaText,
                      rankDelta > 0 ? { color: Colors.success[700] } : { color: Colors.error[700] },
                    ]}
                  >
                    {rankDelta > 0 ? '+' : ''}
                    {rankDelta}
                  </Text>
                </View>
              )}
            </View>
          </View>
        </Card>

        <View style={styles.assessmentSummary}>
          <Card padding={Spacing.md}>
            <View style={styles.assessmentSummaryRow}>
              <Text style={styles.assessmentSummaryLabel}>Correct Answers</Text>
              <Text style={styles.assessmentSummaryValue}>
                {correct} / {total}
              </Text>
            </View>
            <View style={styles.assessmentSummaryDivider} />
            <View style={styles.assessmentSummaryRow}>
              <Text style={styles.assessmentSummaryLabel}>Accuracy</Text>
              <Text style={styles.assessmentSummaryValue}>{accuracy}%</Text>
            </View>
            <View style={styles.assessmentSummaryDivider} />
            <View style={styles.assessmentSummaryRow}>
              <Text style={styles.assessmentSummaryLabel}>Retention Level</Text>
              <Badge
                label={params.retention || 'Strong'}
                backgroundColor={
                  params.retention === 'Strong'
                    ? Colors.success[100]
                    : params.retention === 'Moderate'
                    ? Colors.warning[100]
                    : Colors.error[100]
                }
                color={
                  params.retention === 'Strong'
                    ? Colors.success[700]
                    : params.retention === 'Moderate'
                    ? Colors.warning[700]
                    : Colors.error[700]
                }
                size="md"
              />
            </View>
          </Card>
        </View>

        <View style={styles.actionsRow}>
          <TouchableOpacity
            style={styles.insightsButton}
            onPress={() => router.push('/(tabs)/profile')}
            activeOpacity={0.85}
          >
            <TrendingUp size={18} color={Colors.primary[600]} strokeWidth={2} />
            <Text style={styles.insightsButtonText}>VIEW INSIGHTS</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.continueButton}
            onPress={() => router.replace('/(tabs)/index')}
            activeOpacity={0.85}
          >
            <Text style={styles.continueButtonText}>CONTINUE JOURNEY</Text>
            <ChevronRight size={18} color={Colors.neutral[0]} strokeWidth={2.5} />
          </TouchableOpacity>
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
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    padding: Spacing.md,
    paddingTop: Platform.OS === 'web' ? Spacing.lg : Spacing.xl,
  },
  celebrationHeader: {
    alignItems: 'center',
    marginBottom: Spacing.lg,
  },
  celebrationIcon: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: Colors.warning[50],
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: Spacing.sm,
  },
  celebrationTitle: {
    fontFamily: Typography.fontFamilyBold,
    fontSize: 22,
    color: Colors.neutral[900],
    letterSpacing: 1,
  },
  celebrationSubtitle: {
    fontFamily: Typography.fontFamilySemiBold,
    fontSize: 16,
    color: Colors.neutral[600],
    marginTop: 4,
  },
  celebrationTopic: {
    fontFamily: Typography.fontFamilyRegular,
    fontSize: 14,
    color: Colors.neutral[400],
    marginTop: 2,
  },
  scoreCard: {
    alignItems: 'center',
    marginBottom: Spacing.md,
  },
  scoreRingContainer: {
    marginBottom: Spacing.lg,
  },
  scoreBreakdown: {
    width: '100%',
  },
  breakdownItem: {
    width: '100%',
  },
  breakdownHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 4,
  },
  breakdownLabel: {
    fontFamily: Typography.fontFamilyMedium,
    fontSize: 13,
    color: Colors.neutral[500],
  },
  breakdownValue: {
    fontFamily: Typography.fontFamilyBold,
    fontSize: 22,
    color: Colors.neutral[900],
    marginBottom: 6,
  },
  breakdownMax: {
    fontFamily: Typography.fontFamilyMedium,
    fontSize: 14,
    color: Colors.neutral[400],
  },
  breakdownDivider: {
    height: 1,
    backgroundColor: Colors.neutral[100],
    marginVertical: Spacing.md,
  },
  statsRow: {
    flexDirection: 'row',
    gap: Spacing.sm,
    marginBottom: Spacing.md,
  },
  statCard: {
    flex: 1,
    backgroundColor: Colors.neutral[0],
    borderRadius: Radius.lg,
    padding: Spacing.md,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: Colors.neutral[200],
    gap: 4,
  },
  statValue: {
    fontFamily: Typography.fontFamilyBold,
    fontSize: 16,
    color: Colors.neutral[900],
  },
  statLabel: {
    fontFamily: Typography.fontFamilyMedium,
    fontSize: 10,
    color: Colors.neutral[500],
    textAlign: 'center',
  },
  impactCard: {
    marginBottom: Spacing.md,
  },
  impactTitle: {
    fontFamily: Typography.fontFamilyBold,
    fontSize: 16,
    color: Colors.neutral[900],
    marginBottom: Spacing.md,
  },
  impactRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  impactLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  impactLabel: {
    fontFamily: Typography.fontFamilyMedium,
    fontSize: 13,
    color: Colors.neutral[500],
  },
  impactOldValue: {
    fontFamily: Typography.fontFamilySemiBold,
    fontSize: 18,
    color: Colors.neutral[400],
  },
  impactRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  impactArrow: {
    fontFamily: Typography.fontFamilyMedium,
    fontSize: 16,
    color: Colors.neutral[400],
  },
  impactNewValue: {
    fontFamily: Typography.fontFamilyBold,
    fontSize: 22,
    color: Colors.neutral[900],
  },
  deltaBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: Radius.full,
  },
  deltaText: {
    fontFamily: Typography.fontFamilyBold,
    fontSize: 11,
  },
  impactDivider: {
    height: 1,
    backgroundColor: Colors.neutral[100],
    marginVertical: Spacing.md,
  },
  assessmentSummary: {
    marginBottom: Spacing.md,
  },
  assessmentSummaryRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 8,
  },
  assessmentSummaryLabel: {
    fontFamily: Typography.fontFamilyMedium,
    fontSize: 14,
    color: Colors.neutral[600],
  },
  assessmentSummaryValue: {
    fontFamily: Typography.fontFamilyBold,
    fontSize: 15,
    color: Colors.neutral[900],
  },
  assessmentSummaryDivider: {
    height: 1,
    backgroundColor: Colors.neutral[100],
  },
  actionsRow: {
    flexDirection: 'row',
    gap: Spacing.sm,
    marginBottom: Spacing.md,
  },
  insightsButton: {
    flex: 1,
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 8,
    backgroundColor: Colors.neutral[0],
    borderRadius: Radius.lg,
    paddingVertical: Spacing.md,
    borderWidth: 1.5,
    borderColor: Colors.primary[200],
  },
  insightsButtonText: {
    fontFamily: Typography.fontFamilyBold,
    fontSize: 13,
    color: Colors.primary[600],
    letterSpacing: 0.5,
  },
  continueButton: {
    flex: 1.5,
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 6,
    backgroundColor: Colors.primary[600],
    borderRadius: Radius.lg,
    paddingVertical: Spacing.md,
  },
  continueButtonText: {
    fontFamily: Typography.fontFamilyBold,
    fontSize: 13,
    color: Colors.neutral[0],
    letterSpacing: 0.5,
  },
  bottomSpacer: {
    height: Spacing.xxl,
  },
});

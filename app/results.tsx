import { StyleSheet, View, Text, ScrollView, TouchableOpacity, Platform } from 'react-native';
import { useRouter, useLocalSearchParams } from 'expo-router';
import {
  Trophy,
  TrendingUp,
  Brain,
  Clock,
  Target,
  Sparkles,
  ChevronRight,
  Flame,
  CheckCircle2,
  XCircle,
} from 'lucide-react-native';
import { Colors, Typography, Radius, Spacing } from '@/lib/theme';
import { ScoreRing } from '@/components/ScoreRing';
import { Card, ProgressBar, Badge, ErrorState } from '@/components/ui';
import { useStudentData } from '@/lib/useStudentData';
import { useAsyncData } from '@/lib/useAsyncData';
import { getQuestionById } from '@/lib/questionBank';
import { formatStudyTime } from '@/lib/scoring';

export default function ResultsScreen() {
  const router = useRouter();
  const { sessionId } = useLocalSearchParams<{ sessionId: string }>();
  const data = useStudentData();
  const result = useAsyncData(
    async () => {
      if (!sessionId) throw new Error('No session was specified');
      const [session, answers] = await Promise.all([
        data.getSession(sessionId),
        data.getSessionAnswers(sessionId),
      ]);
      return { session, answers };
    },
    Number.POSITIVE_INFINITY,
  );

  const goHome = () => router.dismissTo('/');

  if (result.loading) {
    return (
      <View style={[styles.container, styles.centered]}>
        <Text style={styles.loadingText}>Loading your results...</Text>
      </View>
    );
  }

  if (!result.data) {
    return (
      <View style={[styles.container, styles.centered]}>
        <ErrorState message={result.error?.message ?? 'Results unavailable'} onRetry={result.reload} />
        <TouchableOpacity style={styles.continueButton} onPress={goHome} activeOpacity={0.85}>
          <Text style={styles.continueButtonText}>GO HOME</Text>
        </TouchableOpacity>
      </View>
    );
  }

  const { session, answers } = result.data;
  const sessionColor = Colors.primary[500];
  const score = Number(session.session_score);
  const focus = Number(session.focus_component);
  const mastery = Number(session.mastery_component);
  const accuracy = Number(session.assessment_accuracy);
  const oldScore = Number(session.scholar_score_before ?? 0);
  const newScore = Number(session.scholar_score_after ?? 0);
  const scoreDelta = Math.round((newScore - oldScore) * 10) / 10;
  const endedEarly = session.end_reason === 'prove_it_failed';
  const retention = session.retention_label || 'Needs Review';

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
          <Text style={styles.celebrationTitle}>
            {endedEarly ? 'SESSION ENDED EARLY' : 'SESSION COMPLETE'}
          </Text>
          <Text style={styles.celebrationSubtitle}>{session.subject_name}</Text>
          <Text style={styles.celebrationTopic}>{session.topic_name || 'General'}</Text>
          {session.end_reason === 'prove_it_passed' ? (
            <View style={styles.endReasonBadge}>
              <Badge label="COMPLETED EARLY VIA PROVE IT" backgroundColor={Colors.success[100]} color={Colors.success[700]} />
            </View>
          ) : null}
          {endedEarly ? (
            <Text style={styles.endedEarlyNote}>
              This session was recorded but does not count toward your Scholar Score or streak.
            </Text>
          ) : null}
        </View>

        <Card padding={Spacing.xl} style={styles.scoreCard}>
          <View style={styles.scoreRingContainer}>
            <ScoreRing score={score} size={140} label="Session Score" color={sessionColor} />
          </View>
          <Text style={styles.sessionScoreText} testID="result-session-score">
            {score.toFixed(1)} / 100
          </Text>

          <View style={styles.scoreBreakdown}>
            <View style={styles.breakdownItem}>
              <View style={styles.breakdownHeader}>
                <Target size={16} color={Colors.neutral[500]} strokeWidth={2} />
                <Text style={styles.breakdownLabel}>Focus</Text>
              </View>
              <Text style={styles.breakdownValue} testID="result-focus">
                {focus.toFixed(1)} <Text style={styles.breakdownMax}>/ 30</Text>
              </Text>
              <ProgressBar value={focus} max={30} color={Colors.success[500]} height={5} />
            </View>

            <View style={styles.breakdownDivider} />

            <View style={styles.breakdownItem}>
              <View style={styles.breakdownHeader}>
                <Brain size={16} color={Colors.neutral[500]} strokeWidth={2} />
                <Text style={styles.breakdownLabel}>Mastery</Text>
              </View>
              <Text style={styles.breakdownValue} testID="result-mastery">
                {mastery.toFixed(1)} <Text style={styles.breakdownMax}>/ 70</Text>
              </Text>
              <ProgressBar value={mastery} max={70} color={Colors.accent[500]} height={5} />
            </View>
          </View>
        </Card>

        <View style={styles.statsRow}>
          <View style={styles.statCard}>
            <Clock size={18} color={Colors.neutral[400]} strokeWidth={2} />
            <Text style={styles.statValue} testID="result-study-time">
              {formatStudyTime(session.actual_duration_sec)}
            </Text>
            <Text style={styles.statLabel}>Actual Study Time</Text>
          </View>
          <View style={styles.statCard}>
            <Brain size={18} color={Colors.neutral[400]} strokeWidth={2} />
            <Text style={styles.statValue} testID="result-accuracy">
              {Math.round(accuracy)}%
            </Text>
            <Text style={styles.statLabel}>Assessment Accuracy</Text>
          </View>
          <View style={styles.statCard}>
            <Sparkles size={18} color={Colors.neutral[400]} strokeWidth={2} />
            <Text style={styles.statValue}>{retention}</Text>
            <Text style={styles.statLabel}>Retention</Text>
          </View>
        </View>

        <Card padding={Spacing.lg} style={styles.impactCard}>
          <Text style={styles.impactTitle}>Your Progress</Text>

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
              <Text style={styles.impactNewValue} testID="result-scholar-score">
                {newScore.toFixed(1)}
              </Text>
              {scoreDelta !== 0 ? (
                <View
                  style={[
                    styles.deltaBadge,
                    { backgroundColor: scoreDelta > 0 ? Colors.success[100] : Colors.error[100] },
                  ]}
                >
                  <Text
                    style={[
                      styles.deltaText,
                      { color: scoreDelta > 0 ? Colors.success[700] : Colors.error[700] },
                    ]}
                  >
                    {scoreDelta > 0 ? '+' : ''}
                    {scoreDelta.toFixed(1)}
                  </Text>
                </View>
              ) : null}
            </View>
          </View>

          <View style={styles.impactDivider} />

          <View style={styles.impactRow}>
            <View style={styles.impactLeft}>
              <Flame size={18} color={Colors.warning[500]} strokeWidth={2} />
              <Text style={styles.impactLabel}>Streak</Text>
            </View>
            <Text style={styles.impactNewValue} testID="result-streak">
              {session.streak_after ?? 0} {session.streak_after === 1 ? 'day' : 'days'}
            </Text>
          </View>
        </Card>

        <View style={styles.assessmentSummary}>
          <Card padding={Spacing.md}>
            <View style={styles.assessmentSummaryRow}>
              <Text style={styles.assessmentSummaryLabel}>Correct Answers</Text>
              <Text style={styles.assessmentSummaryValue}>
                {session.assessment_correct} / {session.assessment_total}
              </Text>
            </View>
            <View style={styles.assessmentSummaryDivider} />
            <View style={styles.assessmentSummaryRow}>
              <Text style={styles.assessmentSummaryLabel}>Mastery (difficulty-weighted)</Text>
              <Text style={styles.assessmentSummaryValue}>{Math.round(Number(session.mastery_pct))}%</Text>
            </View>
            <View style={styles.assessmentSummaryDivider} />
            <View style={styles.assessmentSummaryRow}>
              <Text style={styles.assessmentSummaryLabel}>Retention Level</Text>
              <Badge
                label={retention}
                backgroundColor={
                  retention === 'Strong'
                    ? Colors.success[100]
                    : retention === 'Moderate'
                    ? Colors.warning[100]
                    : Colors.error[100]
                }
                color={
                  retention === 'Strong'
                    ? Colors.success[700]
                    : retention === 'Moderate'
                    ? Colors.warning[700]
                    : Colors.error[700]
                }
                size="md"
              />
            </View>
          </Card>
        </View>

        <View style={styles.assessmentSummary}>
          <Text style={styles.impactTitle}>Answer Review</Text>
          {answers.map((answer, i) => {
            const explanation = answer.question_id
              ? getQuestionById(answer.question_id)?.explanation
              : undefined;
            return (
              <Card key={answer.id} padding={Spacing.md} style={styles.reviewCard}>
                <View style={styles.reviewHeader}>
                  {answer.is_correct ? (
                    <CheckCircle2 size={18} color={Colors.success[500]} strokeWidth={2} />
                  ) : (
                    <XCircle size={18} color={Colors.error[500]} strokeWidth={2} />
                  )}
                  <Text style={styles.reviewQuestion}>
                    {i + 1}. {answer.question_text}
                  </Text>
                </View>
                <Text style={styles.reviewLine}>
                  Your answer:{' '}
                  {answer.chosen_index !== null ? answer.options[answer.chosen_index] : '—'}
                </Text>
                {!answer.is_correct ? (
                  <Text style={styles.reviewLine}>
                    Correct answer: {answer.options[answer.correct_index]}
                  </Text>
                ) : null}
                {explanation ? <Text style={styles.reviewExplanation}>{explanation}</Text> : null}
              </Card>
            );
          })}
        </View>

        <View style={styles.actionsRow}>
          <TouchableOpacity
            style={styles.insightsButton}
            onPress={() => router.dismissTo('/profile')}
            activeOpacity={0.85}
          >
            <TrendingUp size={18} color={Colors.primary[600]} strokeWidth={2} />
            <Text style={styles.insightsButtonText}>VIEW RECORD</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.continueButton} onPress={goHome} activeOpacity={0.85}>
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
  centered: {
    justifyContent: 'center',
    alignItems: 'center',
    padding: Spacing.md,
    gap: Spacing.md,
  },
  loadingText: {
    fontFamily: Typography.fontFamilyMedium,
    fontSize: 15,
    color: Colors.neutral[500],
  },
  endReasonBadge: {
    marginTop: Spacing.sm,
  },
  endedEarlyNote: {
    fontFamily: Typography.fontFamilyRegular,
    fontSize: 12,
    color: Colors.neutral[500],
    textAlign: 'center',
    marginTop: Spacing.sm,
    maxWidth: 320,
  },
  sessionScoreText: {
    fontFamily: Typography.fontFamilyBold,
    fontSize: 16,
    color: Colors.neutral[700],
    marginTop: -Spacing.sm,
    marginBottom: Spacing.md,
  },
  reviewCard: {
    marginBottom: Spacing.sm,
  },
  reviewHeader: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 6,
  },
  reviewQuestion: {
    flex: 1,
    fontFamily: Typography.fontFamilySemiBold,
    fontSize: 14,
    color: Colors.neutral[900],
  },
  reviewLine: {
    fontFamily: Typography.fontFamilyMedium,
    fontSize: 13,
    color: Colors.neutral[600],
    marginTop: 2,
  },
  reviewExplanation: {
    fontFamily: Typography.fontFamilyRegular,
    fontSize: 12,
    color: Colors.neutral[500],
    marginTop: 6,
    lineHeight: 17,
  },
});

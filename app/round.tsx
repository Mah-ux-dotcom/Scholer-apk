import { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, View, Text, TouchableOpacity, ScrollView, Platform, ActivityIndicator } from 'react-native';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { ChevronLeft, ChevronRight, CheckCircle2, Trophy, Clock } from 'lucide-react-native';
import { Colors, Typography, Radius, Spacing } from '@/lib/theme';
import { formatTimer } from '@/lib/scoring';
import { useStudentData } from '@/lib/useStudentData';
import { ErrorState } from '@/components/ui';
import type { RoundSubmission, StartedRound } from '@/lib/types';

/**
 * A competition round attempt. Questions come from the server without answer
 * keys; the server enforces the deadline, grades the answers and ranks the
 * entry. Leaving and coming back resumes the same attempt until the deadline.
 */
export default function RoundScreen() {
  const router = useRouter();
  const { roundId } = useLocalSearchParams<{ roundId: string }>();
  const data = useStudentData();
  const [round, setRound] = useState<StartedRound | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [index, setIndex] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<RoundSubmission | null>(null);
  const startedRef = useRef(false);

  const load = useCallback(async () => {
    if (!roundId) {
      setError('No round was selected.');
      return;
    }
    setError(null);
    try {
      setRound(await data.startCompetitionRound(roundId));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, [data, roundId]);

  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;
    load();
  }, [load]);

  useEffect(() => {
    if (!round || result) return;
    const id = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(id);
  }, [round, result]);

  const submit = useCallback(async () => {
    if (!round || !roundId) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await data.submitCompetitionRound(
        roundId,
        round.questions.map((q) => ({ questionId: q.id, chosenDisplayIndex: answers[q.id] ?? -1 })),
      );
      setResult(res);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSubmitting(false);
    }
  }, [answers, data, round, roundId]);

  if (result) {
    return (
      <View style={[styles.container, styles.centered]}>
        <View style={styles.resultCard}>
          <Trophy size={32} color={Colors.warning[500]} strokeWidth={2} />
          {result.status === 'submitted' ? (
            <>
              <Text style={styles.resultTitle}>ROUND SUBMITTED</Text>
              <Text style={styles.resultScore} testID="round-score">
                {Number(result.score).toFixed(1)}
              </Text>
              <Text style={styles.resultLine}>
                {result.correct} / {result.total} correct · {formatTimer(result.time_taken_sec ?? 0)} taken
              </Text>
              <Text style={styles.resultLine} testID="round-rank">
                Provisional rank #{result.provisional_rank} of {result.participants}
              </Text>
              <Text style={styles.resultNote}>
                Scores are calculated on the server. Final ranks are confirmed when the round closes.
              </Text>
            </>
          ) : (
            <>
              <Text style={styles.resultTitle}>TIME EXPIRED</Text>
              <Text style={styles.resultNote}>The time limit passed before your answers were submitted.</Text>
            </>
          )}
          <TouchableOpacity style={styles.primaryButton} onPress={() => router.back()} activeOpacity={0.85}>
            <Text style={styles.primaryButtonText}>BACK TO COMPETE</Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  }

  if (!round) {
    return (
      <View style={[styles.container, styles.centered]}>
        {error ? (
          <>
            <ErrorState message={error} onRetry={load} />
            <TouchableOpacity style={styles.secondaryButton} onPress={() => router.back()}>
              <Text style={styles.secondaryButtonText}>BACK</Text>
            </TouchableOpacity>
          </>
        ) : (
          <>
            <ActivityIndicator size="large" color={Colors.primary[500]} />
            <Text style={styles.loadingText}>Preparing your round...</Text>
          </>
        )}
      </View>
    );
  }

  const q = round.questions[index];
  const answered = round.questions.filter((x) => answers[x.id] !== undefined).length;
  const allAnswered = answered === round.questions.length;
  const remaining = (new Date(round.deadline_at).getTime() - now) / 1000;
  const isLast = index === round.questions.length - 1;

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <Text style={styles.headerTitle}>{round.round_name}</Text>
        <View style={styles.timerRow}>
          <Clock size={14} color={remaining < 60 ? Colors.error[600] : Colors.neutral[500]} strokeWidth={2} />
          <Text style={[styles.timerText, remaining < 60 && { color: Colors.error[600] }]} testID="round-timer">
            {remaining > 0 ? `${formatTimer(remaining)} left` : 'Time is up — submit now'}
          </Text>
        </View>
        <Text style={styles.headerNote}>
          {answered} of {round.questions.length} answered{round.resumed ? ' · resumed' : ''}
        </Text>
      </View>

      <View style={styles.dotsRow}>
        {round.questions.map((x, i) => (
          <TouchableOpacity
            key={x.id}
            onPress={() => setIndex(i)}
            style={[
              styles.dot,
              answers[x.id] !== undefined && styles.dotAnswered,
              i === index && styles.dotCurrent,
            ]}
            accessibilityLabel={`Question ${i + 1}`}
          >
            <Text style={[styles.dotText, answers[x.id] !== undefined && { color: Colors.neutral[0] }]}>{i + 1}</Text>
          </TouchableOpacity>
        ))}
      </View>

      <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollContent}>
        <View style={styles.questionCard}>
          <Text style={styles.questionMeta}>
            Question {index + 1} · {q.topic}
          </Text>
          <Text style={styles.questionText}>{q.question}</Text>
          {q.options.map((opt, i) => {
            const selected = answers[q.id] === i;
            return (
              <TouchableOpacity
                key={`${q.id}-${i}`}
                style={[styles.option, selected && styles.optionSelected]}
                onPress={() => setAnswers((prev) => ({ ...prev, [q.id]: i }))}
                testID={`option-${i}`}
                activeOpacity={0.7}
              >
                <Text style={[styles.optionText, selected && styles.optionTextSelected]}>{opt}</Text>
                {selected ? <CheckCircle2 size={20} color={Colors.primary[600]} strokeWidth={2} /> : null}
              </TouchableOpacity>
            );
          })}
        </View>
        {error ? <Text style={styles.errorText}>{error}</Text> : null}
      </ScrollView>

      <View style={styles.bottomBar}>
        <TouchableOpacity
          style={[styles.navButton, index === 0 && styles.disabled]}
          onPress={() => setIndex(index - 1)}
          disabled={index === 0}
        >
          <ChevronLeft size={18} color={Colors.neutral[700]} strokeWidth={2.5} />
          <Text style={styles.navButtonText}>Previous</Text>
        </TouchableOpacity>
        {isLast ? (
          <TouchableOpacity
            style={[styles.submitButton, (!allAnswered || submitting) && styles.disabled]}
            onPress={submit}
            disabled={!allAnswered || submitting}
          >
            <Text style={styles.submitText}>{submitting ? 'Submitting...' : 'Submit round'}</Text>
          </TouchableOpacity>
        ) : (
          <TouchableOpacity style={styles.submitButton} onPress={() => setIndex(index + 1)}>
            <Text style={styles.submitText}>Next</Text>
            <ChevronRight size={18} color={Colors.neutral[0]} strokeWidth={2.5} />
          </TouchableOpacity>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.neutral[50] },
  centered: { justifyContent: 'center', alignItems: 'center', padding: Spacing.lg, gap: Spacing.md },
  loadingText: { fontFamily: Typography.fontFamilyMedium, fontSize: 15, color: Colors.neutral[500] },
  header: {
    alignItems: 'center',
    paddingTop: Platform.OS === 'web' ? Spacing.lg : Spacing.xl,
    paddingBottom: Spacing.md,
    paddingHorizontal: Spacing.md,
  },
  headerTitle: { fontFamily: Typography.fontFamilyBold, fontSize: 22, color: Colors.neutral[900] },
  timerRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 4 },
  timerText: { fontFamily: Typography.fontFamilySemiBold, fontSize: 13, color: Colors.neutral[600] },
  headerNote: { fontFamily: Typography.fontFamilyRegular, fontSize: 12, color: Colors.neutral[500], marginTop: 4 },
  dotsRow: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: Spacing.sm, paddingHorizontal: Spacing.md },
  dot: {
    width: 30,
    height: 30,
    borderRadius: 15,
    borderWidth: 1.5,
    borderColor: Colors.neutral[300],
    backgroundColor: Colors.neutral[0],
    justifyContent: 'center',
    alignItems: 'center',
  },
  dotAnswered: { backgroundColor: Colors.primary[600], borderColor: Colors.primary[600] },
  dotCurrent: { borderColor: Colors.neutral[900], borderWidth: 2 },
  dotText: { fontFamily: Typography.fontFamilySemiBold, fontSize: 12, color: Colors.neutral[600] },
  scroll: { flex: 1 },
  scrollContent: { padding: Spacing.md, paddingBottom: Spacing.xxl },
  questionCard: {
    backgroundColor: Colors.neutral[0],
    borderRadius: Radius.xl,
    padding: Spacing.lg,
    borderWidth: 1,
    borderColor: Colors.neutral[200],
    gap: Spacing.sm,
  },
  questionMeta: { fontFamily: Typography.fontFamilyMedium, fontSize: 12, color: Colors.neutral[400] },
  questionText: {
    fontFamily: Typography.fontFamilySemiBold,
    fontSize: 18,
    color: Colors.neutral[900],
    lineHeight: 26,
    marginBottom: Spacing.sm,
  },
  option: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 14,
    paddingHorizontal: Spacing.md,
    borderRadius: Radius.md,
    backgroundColor: Colors.neutral[50],
    borderWidth: 1.5,
    borderColor: Colors.neutral[200],
  },
  optionSelected: { borderColor: Colors.primary[500], backgroundColor: Colors.primary[50] },
  optionText: { flex: 1, fontFamily: Typography.fontFamilyMedium, fontSize: 15, color: Colors.neutral[700] },
  optionTextSelected: { color: Colors.primary[700] },
  errorText: {
    fontFamily: Typography.fontFamilyMedium,
    fontSize: 13,
    color: Colors.error[600],
    textAlign: 'center',
    marginTop: Spacing.md,
  },
  bottomBar: {
    backgroundColor: Colors.neutral[0],
    borderTopWidth: 1,
    borderTopColor: Colors.neutral[200],
    padding: Spacing.md,
    paddingBottom: Spacing.md + 8,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  navButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: Spacing.md,
    paddingVertical: 12,
    borderRadius: Radius.lg,
    backgroundColor: Colors.neutral[100],
  },
  navButtonText: { fontFamily: Typography.fontFamilySemiBold, fontSize: 14, color: Colors.neutral[700] },
  submitButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: Colors.primary[600],
    paddingHorizontal: Spacing.lg,
    paddingVertical: 12,
    borderRadius: Radius.lg,
  },
  submitText: { fontFamily: Typography.fontFamilyBold, fontSize: 14, color: Colors.neutral[0] },
  disabled: { opacity: 0.4 },
  resultCard: {
    backgroundColor: Colors.neutral[0],
    borderRadius: Radius.xl,
    padding: Spacing.xl,
    width: '100%',
    maxWidth: 380,
    alignItems: 'center',
    gap: Spacing.sm,
    borderWidth: 1,
    borderColor: Colors.neutral[200],
  },
  resultTitle: { fontFamily: Typography.fontFamilyBold, fontSize: 18, color: Colors.neutral[900], letterSpacing: 0.5 },
  resultScore: { fontFamily: Typography.fontFamilyBold, fontSize: 40, color: Colors.primary[600] },
  resultLine: { fontFamily: Typography.fontFamilyMedium, fontSize: 14, color: Colors.neutral[700] },
  resultNote: {
    fontFamily: Typography.fontFamilyRegular,
    fontSize: 12,
    color: Colors.neutral[500],
    textAlign: 'center',
    lineHeight: 17,
  },
  primaryButton: {
    width: '100%',
    backgroundColor: Colors.primary[600],
    borderRadius: Radius.lg,
    paddingVertical: Spacing.md,
    alignItems: 'center',
    marginTop: Spacing.sm,
  },
  primaryButtonText: { fontFamily: Typography.fontFamilyBold, fontSize: 14, color: Colors.neutral[0], letterSpacing: 0.5 },
  secondaryButton: {
    backgroundColor: Colors.neutral[100],
    borderRadius: Radius.lg,
    paddingVertical: 12,
    paddingHorizontal: Spacing.xl,
  },
  secondaryButtonText: { fontFamily: Typography.fontFamilyBold, fontSize: 14, color: Colors.neutral[700] },
});

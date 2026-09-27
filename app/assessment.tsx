import { useCallback, useEffect, useRef, useState } from 'react';
import {
  StyleSheet,
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  Platform,
  ActivityIndicator,
} from 'react-native';
import { useRouter, useNavigation } from 'expo-router';
import { Brain, ChevronLeft, ChevronRight, AlertTriangle, CheckCircle2 } from 'lucide-react-native';
import { Colors, Typography, Radius, Spacing } from '@/lib/theme';
import type { Assessment, GradeResult } from '@/lib/assessment';
import {
  clearPendingSession,
  getPendingSession,
  sessionConfigToParams,
  type SessionDraft,
} from '@/lib/activeSession';
import { PROVE_IT_PASS_PCT } from '@/lib/scoring';
import { resolveSubject, resolveTopic } from '@/lib/topics';
import { useStudentData } from '@/lib/useStudentData';
import { ErrorState } from '@/components/ui';

const QUESTION_DIFFICULTY = ['Easy', 'Medium', 'Hard', 'Expert'];

type Stage =
  | { kind: 'answering' }
  | { kind: 'grading' }
  | { kind: 'prove_it_failed'; graded: GradeResult }
  | { kind: 'saving' }
  | { kind: 'save_failed'; message: string };

export default function AssessmentScreen() {
  const router = useRouter();
  const [draft] = useState<SessionDraft | null>(() => getPendingSession());

  if (!draft) {
    return (
      <View style={styles.loadingContainer}>
        <Text style={styles.loadingText}>There is no study session waiting for an assessment.</Text>
        <TouchableOpacity style={styles.nextButton} onPress={() => router.replace('/study')}>
          <Text style={styles.nextButtonText}>START A SESSION</Text>
        </TouchableOpacity>
      </View>
    );
  }

  return <AssessmentLoader draft={draft} />;
}

/** Requests the assessment from the server (questions without answer keys). */
function AssessmentLoader({ draft }: { draft: SessionDraft }) {
  const data = useStudentData();
  const [assessment, setAssessment] = useState<Assessment | null>(null);
  const [error, setError] = useState<string | null>(null);
  const requestedRef = useRef(false);

  const load = useCallback(async () => {
    setError(null);
    const subject = resolveSubject(draft.config.subjectName);
    const topic = subject ? resolveTopic(subject, draft.config.topicName) : null;
    try {
      setAssessment(
        await data.startAssessment(draft.runId, draft.exit === 'completed' ? 'completion' : 'prove_it', topic),
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, [data, draft]);

  useEffect(() => {
    if (requestedRef.current) return;
    requestedRef.current = true;
    load();
  }, [load]);

  if (assessment) return <AssessmentRunner draft={draft} assessment={assessment} />;
  return (
    <View style={styles.loadingContainer}>
      {error ? (
        <ErrorState message={error} onRetry={load} />
      ) : (
        <>
          <ActivityIndicator size="large" color={Colors.primary[500]} />
          <Text style={styles.loadingText}>Preparing your assessment...</Text>
        </>
      )}
    </View>
  );
}

function AssessmentRunner({ draft, assessment }: { draft: SessionDraft; assessment: Assessment }) {
  const router = useRouter();
  const navigation = useNavigation();
  const data = useStudentData();
  const { questions } = assessment;
  const { config } = draft;

  const [currentIndex, setCurrentIndex] = useState(0);
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [timeSpent, setTimeSpent] = useState<Record<string, number>>({});
  const [stage, setStage] = useState<Stage>({ kind: 'answering' });
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [leaveBlocked, setLeaveBlocked] = useState(false);
  const questionStartRef = useRef(Date.now());
  const leavingRef = useRef(false);

  // The session is only recorded once the assessment is completed, so leaving
  // this screen by gesture/back is blocked.
  useEffect(() => {
    return navigation.addListener('beforeRemove', (e) => {
      if (leavingRef.current) return;
      e.preventDefault();
      setLeaveBlocked(true);
    });
  }, [navigation]);

  const answeredCount = questions.filter((q) => answers[q.id] !== undefined).length;
  const allAnswered = answeredCount === questions.length;

  /** Adds the time spent on the current question and moves to another one. */
  const goTo = useCallback(
    (index: number) => {
      const q = questions[currentIndex];
      const elapsed = (Date.now() - questionStartRef.current) / 1000;
      setTimeSpent((prev) => ({ ...prev, [q.id]: (prev[q.id] ?? 0) + elapsed }));
      questionStartRef.current = Date.now();
      setCurrentIndex(index);
    },
    [questions, currentIndex],
  );

  /** The server derives completion status and every score when recording. */
  const save = useCallback(async () => {
    setStage({ kind: 'saving' });
    try {
      const sessionId = await data.recordSession(draft);
      clearPendingSession();
      leavingRef.current = true;
      router.replace(`/results?sessionId=${encodeURIComponent(sessionId)}`);
    } catch (e) {
      setStage({ kind: 'save_failed', message: e instanceof Error ? e.message : String(e) });
    }
  }, [data, draft, router]);

  const handleSubmit = useCallback(async () => {
    if (!allAnswered) {
      setSubmitError('Answer every question before submitting.');
      return;
    }
    const q = questions[currentIndex];
    const elapsed = (Date.now() - questionStartRef.current) / 1000;
    const finalTimes = { ...timeSpent, [q.id]: (timeSpent[q.id] ?? 0) + elapsed };

    setTimeSpent(finalTimes);
    questionStartRef.current = Date.now();
    setSubmitError(null);
    setStage({ kind: 'grading' });

    let graded: GradeResult;
    try {
      graded = await data.gradeAssessment(
        assessment.attemptId,
        questions.map((question) => ({
          questionId: question.id,
          chosenDisplayIndex: answers[question.id] ?? -1,
          timeSpentSec: finalTimes[question.id] ?? 0,
        })),
      );
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      // A retry after a lost response: the server already graded it, so record.
      if (/already been submitted/i.test(message)) {
        save();
        return;
      }
      setStage({ kind: 'answering' });
      setSubmitError(message);
      return;
    }

    if (graded.kind === 'prove_it' && !graded.passed) {
      setStage({ kind: 'prove_it_failed', graded });
    } else {
      save();
    }
  }, [allAnswered, questions, currentIndex, timeSpent, answers, assessment.attemptId, data, save]);

  const handleReturnToStudy = useCallback(() => {
    leavingRef.current = true;
    const params = new URLSearchParams({ ...sessionConfigToParams(config), resume: '1' });
    router.replace(`/session?${params.toString()}`);
  }, [config, router]);

  if (stage.kind === 'saving' || stage.kind === 'grading') {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" color={Colors.primary[500]} />
        <Text style={styles.loadingText}>
          {stage.kind === 'grading' ? 'Checking your answers...' : 'Saving your results...'}
        </Text>
      </View>
    );
  }

  if (stage.kind === 'save_failed') {
    return (
      <View style={styles.loadingContainer}>
        <ErrorState
          message={`${stage.message}. Your answers are kept — try again.`}
          onRetry={save}
        />
      </View>
    );
  }

  if (stage.kind === 'prove_it_failed') {
    const { graded } = stage;
    return (
      <View style={[styles.loadingContainer, styles.failedContainer]}>
        <View style={styles.failedCard}>
          <AlertTriangle size={32} color={Colors.warning[500]} strokeWidth={2} />
          <Text style={styles.failedTitle}>Not quite yet</Text>
          <Text style={styles.failedText}>
            You scored {graded.correct} / {graded.total} ({Math.round(graded.accuracyPct)}%). Ending a
            session early requires at least {PROVE_IT_PASS_PCT}%.
          </Text>
          <TouchableOpacity style={styles.primaryButton} onPress={handleReturnToStudy} activeOpacity={0.85}>
            <Text style={styles.primaryButtonText}>RETURN TO STUDYING</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.secondaryButton}
            onPress={save}
            activeOpacity={0.85}
          >
            <Text style={styles.secondaryButtonText}>END SESSION ANYWAY</Text>
          </TouchableOpacity>
          <Text style={styles.failedNote}>
            Ending now records the session as ended early. It won't count toward your Scholar Score or
            streak.
          </Text>
        </View>
      </View>
    );
  }

  const q = questions[currentIndex];
  const chosen = answers[q.id];
  const isLast = currentIndex === questions.length - 1;
  const progress = (answeredCount / questions.length) * 100;
  const sessionColor = config.color || Colors.primary[500];

  let topicNote: string | null = null;
  if (config.topicName && !assessment.topic) {
    topicNote = `No ${config.topicName} questions yet — these are general ${assessment.subject} questions.`;
  } else if (assessment.topic && assessment.topicQuestionCount < questions.length) {
    topicNote = `${assessment.topicQuestionCount} ${assessment.topic} questions, plus general ${assessment.subject} questions.`;
  }

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <Text style={styles.headerTitle}>
          {draft.exit === 'prove_it' ? 'Prove What You Know' : 'Assessment'}
        </Text>
        <Text style={styles.headerSubtitle}>
          {config.subjectName} — {config.topicName || 'General'}
        </Text>
        {draft.exit === 'prove_it' ? (
          <Text style={styles.headerNote}>
            Score at least {PROVE_IT_PASS_PCT}% to end your session early.
          </Text>
        ) : null}
        {topicNote ? <Text style={styles.headerNote}>{topicNote}</Text> : null}
      </View>

      <View style={styles.progressBarContainer}>
        <View style={styles.progressTrack}>
          <View style={[styles.progressFill, { width: `${progress}%`, backgroundColor: sessionColor }]} />
        </View>
        <Text style={styles.progressText}>
          {answeredCount} of {questions.length} answered
        </Text>
      </View>

      <View style={styles.dotsRow}>
        {questions.map((question, i) => (
          <TouchableOpacity
            key={question.id}
            onPress={() => goTo(i)}
            style={[
              styles.dot,
              answers[question.id] !== undefined && { backgroundColor: sessionColor, borderColor: sessionColor },
              i === currentIndex && styles.dotCurrent,
            ]}
            accessibilityLabel={`Question ${i + 1}`}
          >
            <Text
              style={[
                styles.dotText,
                answers[question.id] !== undefined && { color: Colors.neutral[0] },
              ]}
            >
              {i + 1}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      {leaveBlocked ? (
        <Text style={styles.leaveNotice}>
          Finish the assessment to record your session.
        </Text>
      ) : null}

      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.questionCard}>
          <View style={styles.questionHeader}>
            <View style={[styles.difficultyBadge, { backgroundColor: sessionColor + '20' }]}>
              <Text style={[styles.difficultyText, { color: sessionColor }]}>
                {QUESTION_DIFFICULTY[q.difficulty - 1] ?? 'Medium'}
              </Text>
            </View>
            <Text style={styles.questionNumber}>
              Question {currentIndex + 1} · {q.topic}
            </Text>
          </View>

          <Text style={styles.questionText}>{q.question}</Text>

          <View style={styles.optionsContainer}>
            {q.options.map((opt, i) => {
              const isSelected = chosen === i;
              return (
                <TouchableOpacity
                  key={`${q.id}-${i}`}
                  style={[
                    styles.option,
                    isSelected && { borderColor: sessionColor, backgroundColor: sessionColor + '10' },
                  ]}
                  onPress={() => {
                    setSubmitError(null);
                    setAnswers((prev) => ({ ...prev, [q.id]: i }));
                  }}
                  activeOpacity={0.7}
                  testID={`option-${i}`}
                >
                  <Text style={[styles.optionText, isSelected && { color: sessionColor }]}>{opt}</Text>
                  {isSelected ? <CheckCircle2 size={20} color={sessionColor} strokeWidth={2} /> : null}
                </TouchableOpacity>
              );
            })}
          </View>

          <View style={styles.explanationCard}>
            <View style={styles.explanationHeader}>
              <Brain size={16} color={Colors.neutral[600]} strokeWidth={2} />
              <Text style={styles.explanationTitle}>How this works</Text>
            </View>
            <Text style={styles.explanationText}>
              You can change answers until you submit. Correct answers and explanations are shown
              on your results.
            </Text>
          </View>
        </View>
      </ScrollView>

      <View style={styles.bottomBar}>
        <TouchableOpacity
          style={[styles.backButton, currentIndex === 0 && styles.buttonDisabled]}
          onPress={() => goTo(currentIndex - 1)}
          disabled={currentIndex === 0}
          activeOpacity={0.85}
        >
          <ChevronLeft size={18} color={Colors.neutral[700]} strokeWidth={2.5} />
          <Text style={styles.backButtonText}>Previous</Text>
        </TouchableOpacity>
        {submitError ? <Text style={styles.submitError}>{submitError}</Text> : null}
        {isLast ? (
          <TouchableOpacity
            style={[styles.nextButton, !allAnswered && styles.buttonDisabled]}
            onPress={handleSubmit}
            disabled={!allAnswered}
            activeOpacity={0.85}
          >
            <Text style={styles.nextButtonText}>Submit</Text>
            <ChevronRight size={18} color={Colors.neutral[0]} strokeWidth={2.5} />
          </TouchableOpacity>
        ) : (
          <TouchableOpacity
            style={styles.nextButton}
            onPress={() => goTo(currentIndex + 1)}
            activeOpacity={0.85}
          >
            <Text style={styles.nextButtonText}>Next</Text>
            <ChevronRight size={18} color={Colors.neutral[0]} strokeWidth={2.5} />
          </TouchableOpacity>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.neutral[50],
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    gap: Spacing.md,
    padding: Spacing.md,
    backgroundColor: Colors.neutral[50],
  },
  loadingText: {
    fontFamily: Typography.fontFamilyMedium,
    fontSize: 15,
    color: Colors.neutral[500],
    textAlign: 'center',
  },
  header: {
    alignItems: 'center',
    paddingTop: Platform.OS === 'web' ? Spacing.lg : Spacing.xl,
    paddingBottom: Spacing.md,
    paddingHorizontal: Spacing.md,
  },
  headerTitle: {
    fontFamily: Typography.fontFamilyBold,
    fontSize: 22,
    color: Colors.neutral[900],
  },
  headerSubtitle: {
    fontFamily: Typography.fontFamilyRegular,
    fontSize: 13,
    color: Colors.neutral[500],
    marginTop: 2,
  },
  headerNote: {
    fontFamily: Typography.fontFamilyMedium,
    fontSize: 12,
    color: Colors.primary[700],
    marginTop: 6,
    textAlign: 'center',
  },
  progressBarContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Spacing.md,
    marginBottom: Spacing.sm,
    gap: Spacing.sm,
  },
  progressTrack: {
    flex: 1,
    height: 6,
    backgroundColor: Colors.neutral[200],
    borderRadius: Radius.full,
    overflow: 'hidden',
  },
  progressFill: {
    height: 6,
    borderRadius: Radius.full,
  },
  progressText: {
    fontFamily: Typography.fontFamilyMedium,
    fontSize: 12,
    color: Colors.neutral[500],
  },
  dotsRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: Spacing.sm,
    paddingHorizontal: Spacing.md,
  },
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
  dotCurrent: {
    borderColor: Colors.neutral[900],
    borderWidth: 2,
  },
  dotText: {
    fontFamily: Typography.fontFamilySemiBold,
    fontSize: 12,
    color: Colors.neutral[600],
  },
  leaveNotice: {
    fontFamily: Typography.fontFamilyMedium,
    fontSize: 12,
    color: Colors.warning[700],
    textAlign: 'center',
    marginTop: Spacing.sm,
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    padding: Spacing.md,
    paddingBottom: Spacing.xxl,
  },
  questionCard: {
    backgroundColor: Colors.neutral[0],
    borderRadius: Radius.xl,
    padding: Spacing.lg,
    borderWidth: 1,
    borderColor: Colors.neutral[200],
  },
  questionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: Spacing.md,
    gap: Spacing.sm,
  },
  difficultyBadge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: Radius.full,
  },
  difficultyText: {
    fontFamily: Typography.fontFamilySemiBold,
    fontSize: 11,
  },
  questionNumber: {
    flexShrink: 1,
    fontFamily: Typography.fontFamilyMedium,
    fontSize: 12,
    color: Colors.neutral[400],
    textAlign: 'right',
  },
  questionText: {
    fontFamily: Typography.fontFamilySemiBold,
    fontSize: 18,
    color: Colors.neutral[900],
    lineHeight: 26,
    marginBottom: Spacing.lg,
  },
  optionsContainer: {
    gap: Spacing.sm,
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
  optionText: {
    flex: 1,
    fontFamily: Typography.fontFamilyMedium,
    fontSize: 15,
    color: Colors.neutral[700],
  },
  explanationCard: {
    marginTop: Spacing.md,
    backgroundColor: Colors.neutral[100],
    borderRadius: Radius.md,
    padding: Spacing.md,
  },
  explanationHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 6,
  },
  explanationTitle: {
    fontFamily: Typography.fontFamilySemiBold,
    fontSize: 13,
    color: Colors.neutral[700],
  },
  explanationText: {
    fontFamily: Typography.fontFamilyRegular,
    fontSize: 13,
    color: Colors.neutral[600],
    lineHeight: 18,
  },
  bottomBar: {
    backgroundColor: Colors.neutral[0],
    borderTopWidth: 1,
    borderTopColor: Colors.neutral[200],
    padding: Spacing.md,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: Spacing.sm,
    paddingBottom: Spacing.md + 8,
  },
  submitError: {
    flex: 1,
    fontFamily: Typography.fontFamilyMedium,
    fontSize: 12,
    color: Colors.error[600],
    textAlign: 'center',
  },
  backButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: Spacing.md,
    paddingVertical: 12,
    borderRadius: Radius.lg,
    backgroundColor: Colors.neutral[100],
  },
  backButtonText: {
    fontFamily: Typography.fontFamilySemiBold,
    fontSize: 14,
    color: Colors.neutral[700],
  },
  buttonDisabled: {
    opacity: 0.4,
  },
  nextButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: Colors.primary[600],
    paddingHorizontal: Spacing.lg,
    paddingVertical: 12,
    borderRadius: Radius.lg,
  },
  nextButtonText: {
    fontFamily: Typography.fontFamilyBold,
    fontSize: 14,
    color: Colors.neutral[0],
  },
  failedContainer: {
    padding: Spacing.lg,
  },
  failedCard: {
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
  failedTitle: {
    fontFamily: Typography.fontFamilyBold,
    fontSize: 20,
    color: Colors.neutral[900],
  },
  failedText: {
    fontFamily: Typography.fontFamilyRegular,
    fontSize: 14,
    color: Colors.neutral[600],
    textAlign: 'center',
    lineHeight: 20,
    marginBottom: Spacing.sm,
  },
  primaryButton: {
    width: '100%',
    backgroundColor: Colors.primary[600],
    borderRadius: Radius.lg,
    paddingVertical: Spacing.md,
    alignItems: 'center',
  },
  primaryButtonText: {
    fontFamily: Typography.fontFamilyBold,
    fontSize: 14,
    color: Colors.neutral[0],
    letterSpacing: 0.5,
  },
  secondaryButton: {
    width: '100%',
    backgroundColor: Colors.neutral[100],
    borderRadius: Radius.lg,
    paddingVertical: Spacing.md,
    alignItems: 'center',
  },
  secondaryButtonText: {
    fontFamily: Typography.fontFamilyBold,
    fontSize: 14,
    color: Colors.neutral[700],
    letterSpacing: 0.5,
  },
  failedNote: {
    fontFamily: Typography.fontFamilyRegular,
    fontSize: 12,
    color: Colors.neutral[400],
    textAlign: 'center',
    marginTop: Spacing.xs,
  },
});

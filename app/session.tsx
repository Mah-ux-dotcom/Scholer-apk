import { useEffect, useState, useRef, useCallback } from 'react';
import {
  StyleSheet,
  View,
  Text,
  TouchableOpacity,
  Platform,
  Modal,
  Alert,
  ScrollView,
} from 'react-native';
import { useRouter, useLocalSearchParams } from 'expo-router';
import {
  X,
  Pause,
  Play,
  Brain,
  Shield,
  CheckCircle2,
  AlertTriangle,
} from 'lucide-react-native';
import { Colors, Typography, Radius, Spacing } from '@/lib/theme';
import { formatTimer } from '@/lib/scoring';
import { getFocusQuestions } from '@/lib/questionBank';
import { useStudentData } from '@/lib/useStudentData';
import type { QuizQuestion } from '@/lib/types';

export default function SessionScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{
    subjectId: string;
    subjectName: string;
    topicId: string;
    topicName: string;
    mode: string;
    duration: string;
    color: string;
  }>();

  const data = useStudentData();
  const totalSeconds = (parseInt(params.duration || '25', 10)) * 60;
  const sessionColor = params.color || Colors.primary[500];

  const [remaining, setRemaining] = useState(totalSeconds);
  const [isPaused, setIsPaused] = useState(false);
  const [showExitModal, setShowExitModal] = useState(false);
  const [showFocusQuiz, setShowFocusQuiz] = useState(false);
  const [focusQuestions, setFocusQuestions] = useState<QuizQuestion[]>([]);
  const [focusAnswers, setFocusAnswers] = useState<number[]>([]);
  const [interactionCount, setInteractionCount] = useState(0);
  const [prematureExits, setPrematureExits] = useState(0);
  const [focusPassed, setFocusPassed] = useState(false);
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    if (isPaused || showExitModal || showFocusQuiz) return;

    intervalRef.current = setInterval(() => {
      setRemaining((prev) => {
        if (prev <= 1) {
          if (intervalRef.current) clearInterval(intervalRef.current);
          handleComplete();
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => {
      if (intervalRef.current) clearInterval(intervalRef.current);
    };
  }, [isPaused, showExitModal, showFocusQuiz]);

  const handleInteraction = useCallback(() => {
    setInteractionCount((c) => c + 1);
  }, []);

  const handleExitAttempt = useCallback(() => {
    setShowExitModal(true);
    setPrematureExits((e) => e + 1);
  }, []);

  const handleProveIt = useCallback(() => {
    const qs = getFocusQuestions(params.subjectName || 'Mathematics', 3);
    setFocusQuestions(qs);
    setFocusAnswers(new Array(qs.length).fill(-1));
    setShowExitModal(false);
    setShowFocusQuiz(true);
  }, [params.subjectName]);

  const handleFocusAnswer = useCallback(
    (qIndex: number, optionIndex: number) => {
      setFocusAnswers((prev) => {
        const next = [...prev];
        next[qIndex] = optionIndex;
        return next;
      });
      handleInteraction();

      const allAnswered = focusAnswers.every((a) => a >= 0) || qIndex === focusQuestions.length - 1;
      if (allAnswered || (qIndex === focusQuestions.length - 1 && optionIndex >= 0)) {
        setTimeout(() => {
          const correct = focusQuestions.filter(
            (q, i) => (i === qIndex ? optionIndex : focusAnswers[i]) === q.correctIndex,
          ).length;
          if (correct >= Math.ceil(focusQuestions.length / 2)) {
            setFocusPassed(true);
            setShowFocusQuiz(false);
            router.back();
          } else {
            setShowFocusQuiz(false);
            setShowExitModal(true);
          }
        }, 300);
      }
    },
    [focusQuestions, focusAnswers, router],
  );

  const handleComplete = useCallback(async () => {
    const actualDuration = totalSeconds - remaining;
    router.replace({
      pathname: '/assessment',
      params: {
        subjectId: params.subjectId,
        subjectName: params.subjectName,
        topicId: params.topicId,
        topicName: params.topicName,
        mode: params.mode,
        duration: params.duration,
        actualDuration: String(actualDuration),
        interactionCount: String(interactionCount),
        prematureExits: String(prematureExits),
        color: params.color,
      },
    });
  }, [totalSeconds, remaining, interactionCount, prematureExits, params, router]);

  const handleContinue = useCallback(() => {
    setShowExitModal(false);
    setIsPaused(false);
  }, []);

  const progress = 1 - remaining / totalSeconds;

  return (
    <View style={[styles.container, { backgroundColor: Colors.neutral[950] }]}>
      <View style={styles.topBar}>
        <TouchableOpacity
          style={styles.exitButton}
          onPress={handleExitAttempt}
          hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
        >
          <X size={24} color={Colors.neutral[400]} strokeWidth={2} />
        </TouchableOpacity>
        <View style={styles.sessionInfo}>
          <Text style={styles.sessionSubject}>{params.subjectName}</Text>
          {params.topicName ? (
            <Text style={styles.sessionTopic}>{params.topicName}</Text>
          ) : null}
        </View>
        <View style={styles.focusBadge}>
          <Shield size={14} color={Colors.accent[400]} strokeWidth={2} />
          <Text style={styles.focusBadgeText}>FOCUS</Text>
        </View>
      </View>

      <View style={styles.timerSection}>
        <View style={styles.progressRingContainer}>
          <View style={[styles.progressRingBg, { borderColor: Colors.neutral[800] }]} />
          <View
            style={[
              styles.progressRingFill,
              {
                borderColor: sessionColor,
                borderTopColor: sessionColor,
                borderRightColor: progress > 0.25 ? sessionColor : 'transparent',
                borderBottomColor: progress > 0.5 ? sessionColor : 'transparent',
                borderLeftColor: progress > 0.75 ? sessionColor : 'transparent',
              },
            ]}
          />
          <View style={styles.timerContent}>
            <Text style={styles.timerText}>{formatTimer(remaining)}</Text>
            <Text style={styles.timerLabel}>
              {isPaused ? 'PAUSED' : 'FOCUS MODE ACTIVE'}
            </Text>
          </View>
        </View>

        <TouchableOpacity
          style={styles.pauseButton}
          onPress={() => {
            setIsPaused(!isPaused);
            handleInteraction();
          }}
        >
          {isPaused ? (
            <Play size={20} color={Colors.neutral[300]} strokeWidth={2} />
          ) : (
            <Pause size={20} color={Colors.neutral[300]} strokeWidth={2} />
          )}
          <Text style={styles.pauseButtonText}>
            {isPaused ? 'Resume' : 'Pause'}
          </Text>
        </TouchableOpacity>
      </View>

      <View style={styles.engagementSection}>
        <Text style={styles.engagementTitle}>Study Material</Text>
        <View style={styles.materialCard}>
          <View style={styles.materialHeader}>
            <Brain size={20} color={sessionColor} strokeWidth={2} />
            <Text style={styles.materialTitle}>
              {params.topicName || params.subjectName} — Key Concepts
            </Text>
          </View>
          <Text style={styles.materialText}>
            Review the core principles and formulas for this topic. Take notes, work through examples,
            and engage actively with the material. Your interaction counts toward your Focus Score.
          </Text>
          <TouchableOpacity
            style={styles.engagementButton}
            onPress={handleInteraction}
            activeOpacity={0.7}
          >
            <CheckCircle2 size={16} color={Colors.neutral[300]} strokeWidth={2} />
            <Text style={styles.engagementButtonText}>Mark as Reviewed</Text>
          </TouchableOpacity>
          <Text style={styles.interactionCount}>
            Interactions: {interactionCount}
          </Text>
        </View>
      </View>

      <View style={styles.sessionMeta}>
        <View style={styles.metaItem}>
          <Text style={styles.metaLabel}>Mode</Text>
          <Text style={styles.metaValue}>{params.mode}</Text>
        </View>
        <View style={styles.metaItem}>
          <Text style={styles.metaLabel}>Elapsed</Text>
          <Text style={styles.metaValue}>
            {formatTimer(totalSeconds - remaining)}
          </Text>
        </View>
        <View style={styles.metaItem}>
          <Text style={styles.metaLabel}>Remaining</Text>
          <Text style={styles.metaValue}>{formatTimer(remaining)}</Text>
        </View>
      </View>

      <Modal
        visible={showExitModal}
        transparent
        animationType="fade"
        onRequestClose={() => setShowExitModal(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <View style={styles.modalIconContainer}>
              <Shield size={32} color={Colors.primary[500]} strokeWidth={2} />
            </View>
            <Text style={styles.modalTitle}>You're in a Focus Session</Text>
            <Text style={styles.modalMessage}>
              Don't break your streak. Knowledge is the price of distraction.
            </Text>
            <View style={styles.modalButtons}>
              <TouchableOpacity
                style={styles.continueButton}
                onPress={handleContinue}
                activeOpacity={0.85}
              >
                <Text style={styles.continueButtonText}>CONTINUE STUDYING</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.proveItButton}
                onPress={handleProveIt}
                activeOpacity={0.85}
              >
                <Text style={styles.proveItButtonText}>PROVE IT</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      <Modal
        visible={showFocusQuiz}
        transparent
        animationType="slide"
        onRequestClose={() => setShowFocusQuiz(false)}
      >
        <View style={styles.quizOverlay}>
          <View style={styles.quizCard}>
            <View style={styles.quizHeader}>
              <AlertTriangle size={24} color={Colors.warning[500]} strokeWidth={2} />
              <Text style={styles.quizTitle}>Prove What You Know</Text>
            </View>
            <Text style={styles.quizSubtitle}>
              Answer these questions to end your session early
            </Text>
            <ScrollView style={styles.quizScroll} showsVerticalScrollIndicator={false}>
              {focusQuestions.map((q, qi) => (
                <View key={qi} style={styles.focusQuestionBlock}>
                  <Text style={styles.focusQuestionText}>{q.question}</Text>
                  {q.options.map((opt, oi) => (
                    <TouchableOpacity
                      key={oi}
                      style={[
                        styles.focusOption,
                        focusAnswers[qi] === oi && styles.focusOptionSelected,
                      ]}
                      onPress={() => handleFocusAnswer(qi, oi)}
                    >
                      <Text
                        style={[
                          styles.focusOptionText,
                          focusAnswers[qi] === oi && styles.focusOptionTextSelected,
                        ]}
                      >
                        {opt}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>
              ))}
            </ScrollView>
            <TouchableOpacity
              style={styles.quizCancelButton}
              onPress={() => {
                setShowFocusQuiz(false);
                setShowExitModal(true);
              }}
            >
              <Text style={styles.quizCancelText}>Go Back to Studying</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    paddingTop: Platform.OS === 'web' ? Spacing.lg : Spacing.xl,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.md,
    paddingBottom: Spacing.md,
  },
  exitButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: Colors.neutral[900],
    justifyContent: 'center',
    alignItems: 'center',
  },
  sessionInfo: {
    flex: 1,
    alignItems: 'center',
  },
  sessionSubject: {
    fontFamily: Typography.fontFamilySemiBold,
    fontSize: 15,
    color: Colors.neutral[200],
  },
  sessionTopic: {
    fontFamily: Typography.fontFamilyRegular,
    fontSize: 12,
    color: Colors.neutral[500],
    marginTop: 2,
  },
  focusBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: Colors.neutral[900],
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: Radius.full,
  },
  focusBadgeText: {
    fontFamily: Typography.fontFamilySemiBold,
    fontSize: 10,
    color: Colors.accent[400],
    letterSpacing: 0.5,
  },
  timerSection: {
    alignItems: 'center',
    paddingVertical: Spacing.xl,
  },
  progressRingContainer: {
    width: 220,
    height: 220,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  progressRingBg: {
    position: 'absolute',
    width: 220,
    height: 220,
    borderRadius: 110,
    borderWidth: 6,
  },
  progressRingFill: {
    position: 'absolute',
    width: 220,
    height: 220,
    borderRadius: 110,
    borderWidth: 6,
    transform: [{ rotate: '-90deg' }],
  },
  timerContent: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  timerText: {
    fontFamily: Typography.fontFamilyBold,
    fontSize: 52,
    color: Colors.neutral[0],
    fontVariant: ['tabular-nums'],
  },
  timerLabel: {
    fontFamily: Typography.fontFamilySemiBold,
    fontSize: 11,
    color: Colors.neutral[500],
    letterSpacing: 1.5,
    marginTop: 4,
  },
  pauseButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: Spacing.lg,
    backgroundColor: Colors.neutral[900],
    paddingHorizontal: Spacing.lg,
    paddingVertical: 10,
    borderRadius: Radius.full,
  },
  pauseButtonText: {
    fontFamily: Typography.fontFamilyMedium,
    fontSize: 14,
    color: Colors.neutral[300],
  },
  engagementSection: {
    flex: 1,
    paddingHorizontal: Spacing.md,
  },
  engagementTitle: {
    fontFamily: Typography.fontFamilySemiBold,
    fontSize: 13,
    color: Colors.neutral[400],
    marginBottom: Spacing.sm,
    paddingHorizontal: Spacing.xs,
  },
  materialCard: {
    backgroundColor: Colors.neutral[900],
    borderRadius: Radius.lg,
    padding: Spacing.lg,
    borderWidth: 1,
    borderColor: Colors.neutral[800],
  },
  materialHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 8,
  },
  materialTitle: {
    flex: 1,
    fontFamily: Typography.fontFamilySemiBold,
    fontSize: 15,
    color: Colors.neutral[200],
  },
  materialText: {
    fontFamily: Typography.fontFamilyRegular,
    fontSize: 13,
    color: Colors.neutral[400],
    lineHeight: 20,
  },
  engagementButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: Spacing.md,
    backgroundColor: Colors.neutral[800],
    paddingVertical: 10,
    paddingHorizontal: Spacing.md,
    borderRadius: Radius.md,
    alignSelf: 'flex-start',
  },
  engagementButtonText: {
    fontFamily: Typography.fontFamilyMedium,
    fontSize: 13,
    color: Colors.neutral[300],
  },
  interactionCount: {
    fontFamily: Typography.fontFamilyRegular,
    fontSize: 11,
    color: Colors.neutral[600],
    marginTop: 8,
  },
  sessionMeta: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.md,
    borderTopWidth: 1,
    borderTopColor: Colors.neutral[800],
    marginTop: Spacing.md,
  },
  metaItem: {
    alignItems: 'center',
  },
  metaLabel: {
    fontFamily: Typography.fontFamilyRegular,
    fontSize: 11,
    color: Colors.neutral[600],
    marginBottom: 2,
  },
  metaValue: {
    fontFamily: Typography.fontFamilySemiBold,
    fontSize: 14,
    color: Colors.neutral[300],
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.7)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: Spacing.lg,
  },
  modalCard: {
    backgroundColor: Colors.neutral[0],
    borderRadius: Radius.xl,
    padding: Spacing.xl,
    width: '100%',
    maxWidth: 360,
    alignItems: 'center',
  },
  modalIconContainer: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: Colors.primary[50],
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: Spacing.md,
  },
  modalTitle: {
    fontFamily: Typography.fontFamilyBold,
    fontSize: 20,
    color: Colors.neutral[900],
    textAlign: 'center',
    marginBottom: 6,
  },
  modalMessage: {
    fontFamily: Typography.fontFamilyRegular,
    fontSize: 14,
    color: Colors.neutral[500],
    textAlign: 'center',
    lineHeight: 20,
    marginBottom: Spacing.lg,
  },
  modalButtons: {
    gap: Spacing.sm,
    width: '100%',
  },
  continueButton: {
    backgroundColor: Colors.primary[600],
    borderRadius: Radius.lg,
    paddingVertical: Spacing.md,
    alignItems: 'center',
  },
  continueButtonText: {
    fontFamily: Typography.fontFamilyBold,
    fontSize: 14,
    color: Colors.neutral[0],
    letterSpacing: 0.5,
  },
  proveItButton: {
    backgroundColor: Colors.neutral[100],
    borderRadius: Radius.lg,
    paddingVertical: Spacing.md,
    alignItems: 'center',
  },
  proveItButtonText: {
    fontFamily: Typography.fontFamilyBold,
    fontSize: 14,
    color: Colors.neutral[700],
    letterSpacing: 0.5,
  },
  quizOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.85)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: Spacing.md,
  },
  quizCard: {
    backgroundColor: Colors.neutral[0],
    borderRadius: Radius.xl,
    padding: Spacing.lg,
    width: '100%',
    maxWidth: 380,
    maxHeight: '85%',
  },
  quizHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 6,
  },
  quizTitle: {
    fontFamily: Typography.fontFamilyBold,
    fontSize: 18,
    color: Colors.neutral[900],
  },
  quizSubtitle: {
    fontFamily: Typography.fontFamilyRegular,
    fontSize: 13,
    color: Colors.neutral[500],
    marginBottom: Spacing.md,
  },
  quizScroll: {
    maxHeight: 300,
  },
  focusQuestionBlock: {
    marginBottom: Spacing.md,
  },
  focusQuestionText: {
    fontFamily: Typography.fontFamilySemiBold,
    fontSize: 14,
    color: Colors.neutral[900],
    marginBottom: 8,
  },
  focusOption: {
    paddingVertical: 10,
    paddingHorizontal: Spacing.md,
    borderRadius: Radius.md,
    backgroundColor: Colors.neutral[50],
    marginBottom: 6,
    borderWidth: 1,
    borderColor: Colors.neutral[200],
  },
  focusOptionSelected: {
    backgroundColor: Colors.primary[50],
    borderColor: Colors.primary[500],
  },
  focusOptionText: {
    fontFamily: Typography.fontFamilyMedium,
    fontSize: 13,
    color: Colors.neutral[700],
  },
  focusOptionTextSelected: {
    color: Colors.primary[700],
  },
  quizCancelButton: {
    alignItems: 'center',
    paddingVertical: Spacing.sm,
    marginTop: Spacing.sm,
  },
  quizCancelText: {
    fontFamily: Typography.fontFamilyMedium,
    fontSize: 13,
    color: Colors.neutral[400],
  },
});

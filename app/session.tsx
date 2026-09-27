import { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, View, Text, TouchableOpacity, Platform, Modal, ActivityIndicator } from 'react-native';
import { useRouter, useLocalSearchParams, useNavigation } from 'expo-router';
import { X, Pause, Play, Brain, Shield, CheckCircle2, Coffee } from 'lucide-react-native';
import { Colors, Typography, Radius, Spacing } from '@/lib/theme';
import {
  CHECK_IN_INTERVAL_SEC,
  expectedCheckIns,
  formatTimer,
  getStudyModeLabel,
} from '@/lib/scoring';
import {
  getPendingSession,
  parseSessionConfig,
  setPendingSession,
  type SessionConfig,
  type SessionDraft,
} from '@/lib/activeSession';
import {
  breakElapsedMs,
  createTimer,
  restoreTimer,
  studyElapsedMs,
  suspendTimer,
} from '@/lib/studyTimer';
import { useStudyTimer } from '@/lib/useStudyTimer';
import { useStudentData } from '@/lib/useStudentData';
import { userMessage } from '@/lib/errors';

export default function SessionScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<Record<string, string>>();
  const [setup] = useState(() => {
    const config = parseSessionConfig(params);
    const pending = getPendingSession();
    const resumeDraft =
      params.resume === '1' &&
      pending &&
      pending.exit === 'prove_it' &&
      config &&
      pending.config.subjectId === config.subjectId
        ? pending
        : null;
    return { config, resumeDraft };
  });

  if (!setup.config) {
    return (
      <View style={[styles.container, styles.invalidContainer]}>
        <Text style={styles.invalidTitle}>This study session could not be started.</Text>
        <TouchableOpacity style={styles.continueButton} onPress={() => router.replace('/study')}>
          <Text style={styles.continueButtonText}>CHOOSE A SUBJECT</Text>
        </TouchableOpacity>
      </View>
    );
  }

  if (setup.resumeDraft) {
    return (
      <ActiveSession
        config={setup.resumeDraft.config}
        runId={setup.resumeDraft.runId}
        resumeDraft={setup.resumeDraft}
      />
    );
  }

  return <StartingSession config={setup.config} />;
}

/**
 * Creates the study run on the server first: the server records the start
 * time and fixes the planned duration for the mode. The timer starts only
 * once that has succeeded.
 */
function StartingSession({ config }: { config: SessionConfig }) {
  const router = useRouter();
  const data = useStudentData();
  const [run, setRun] = useState<{ runId: string; config: SessionConfig } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const startedRef = useRef(false);

  const start = useCallback(async () => {
    setError(null);
    try {
      const started = await data.startStudySession({
        subjectId: config.subjectId,
        topicId: config.topicId,
        mode: config.mode,
        plannedMin: config.plannedStudyMin,
      });
      setRun({
        runId: started.runId,
        config: { ...config, plannedStudyMin: started.plannedDurationMin, breakMin: started.breakMin },
      });
    } catch (e) {
      setError(userMessage(e));
    }
  }, [config, data]);

  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;
    start();
  }, [start]);

  if (run) return <ActiveSession config={run.config} runId={run.runId} resumeDraft={null} />;

  return (
    <View style={[styles.container, styles.invalidContainer]}>
      {error ? (
        <>
          <Text style={styles.invalidTitle}>{error}</Text>
          <TouchableOpacity style={styles.continueButton} onPress={start}>
            <Text style={styles.continueButtonText}>TRY AGAIN</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.proveItButton} onPress={() => router.back()}>
            <Text style={styles.proveItButtonText}>GO BACK</Text>
          </TouchableOpacity>
        </>
      ) : (
        <>
          <ActivityIndicator size="large" color={Colors.primary[400]} />
          <Text style={styles.invalidTitle}>Starting your session...</Text>
        </>
      )}
    </View>
  );
}

function ActiveSession({
  config,
  runId,
  resumeDraft,
}: {
  config: SessionConfig;
  runId: string;
  resumeDraft: SessionDraft | null;
}) {
  const router = useRouter();
  const navigation = useNavigation();
  const sessionColor = config.color || Colors.primary[500];

  const timer = useStudyTimer(() =>
    resumeDraft
      ? restoreTimer(resumeDraft.timer, Date.now())
      : createTimer(config.plannedStudyMin * 60_000, config.breakMin * 60_000, Date.now()),
  );
  const { state, now } = timer;

  const [exitAttempts, setExitAttempts] = useState(resumeDraft?.exitAttempts ?? 0);
  const [checkIns, setCheckIns] = useState(resumeDraft?.checkIns ?? 0);
  const [lastCheckInAt, setLastCheckInAt] = useState<number | null>(
    resumeDraft?.lastCheckInAt ?? null,
  );
  const [showExitModal, setShowExitModal] = useState(false);

  // Set once the session hands over to the assessment; guarantees a single hand-over.
  const finishedRef = useRef(false);

  const goToAssessment = useCallback(
    (draft: SessionDraft) => {
      setPendingSession(draft);
      router.replace('/assessment');
    },
    [router],
  );

  // Session completion logic, kept separate from timer state updates:
  // runs exactly once when the timer reaches COMPLETED.
  useEffect(() => {
    if (state.phase !== 'completed' || finishedRef.current) return;
    finishedRef.current = true;
    setShowExitModal(false);
    goToAssessment({
      config,
      runId,
      exit: 'completed',
      timer: state,
      exitAttempts,
      checkIns,
      lastCheckInAt,
    });
  }, [state, config, runId, exitAttempts, checkIns, lastCheckInAt, goToAssessment]);

  const handleExitAttempt = useCallback(() => {
    if (finishedRef.current) return;
    if (state.phase === 'break') {
      // Study time is already complete; leaving the break just starts the assessment.
      timer.skipBreak();
      return;
    }
    setExitAttempts((n) => n + 1);
    setShowExitModal(true);
  }, [state.phase, timer]);

  // Hardware back / swipe-back also goes through the exit prompt.
  useEffect(() => {
    return navigation.addListener('beforeRemove', (e) => {
      if (finishedRef.current) return;
      e.preventDefault();
      handleExitAttempt();
    });
  }, [navigation, handleExitAttempt]);

  const handleContinue = useCallback(() => {
    setShowExitModal(false);
  }, []);

  const handleProveIt = useCallback(() => {
    if (finishedRef.current) return;
    finishedRef.current = true;
    const snapshot = suspendTimer(state, Date.now());
    timer.setState(snapshot);
    setShowExitModal(false);
    goToAssessment({
      config,
      runId,
      exit: snapshot.phase === 'completed' ? 'completed' : 'prove_it',
      timer: snapshot,
      exitAttempts,
      checkIns,
      lastCheckInAt,
    });
  }, [state, timer, config, runId, exitAttempts, checkIns, lastCheckInAt, goToAssessment]);

  const checkInReadyAt =
    lastCheckInAt === null ? 0 : lastCheckInAt + CHECK_IN_INTERVAL_SEC * 1000;
  const canCheckIn = state.phase === 'studying' && now >= checkInReadyAt;

  const handleCheckIn = useCallback(() => {
    if (!canCheckIn) return;
    setCheckIns((n) => n + 1);
    setLastCheckInAt(Date.now());
  }, [canCheckIn]);

  const isBreak = state.phase === 'break';
  const isPaused = state.phase === 'paused';
  const studiedMs = studyElapsedMs(state, now);
  const remainingSec = isBreak
    ? (state.plannedBreakMs - breakElapsedMs(state, now)) / 1000
    : (state.plannedStudyMs - studiedMs) / 1000;
  const progress = isBreak
    ? breakElapsedMs(state, now) / Math.max(1, state.plannedBreakMs)
    : studiedMs / state.plannedStudyMs;
  const ringColor = isBreak ? Colors.success[500] : sessionColor;

  return (
    <View style={[styles.container, { backgroundColor: Colors.neutral[950] }]}>
      <View style={styles.topBar}>
        <TouchableOpacity
          style={styles.exitButton}
          onPress={handleExitAttempt}
          hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
          accessibilityLabel="Leave session"
        >
          <X size={24} color={Colors.neutral[400]} strokeWidth={2} />
        </TouchableOpacity>
        <View style={styles.sessionInfo}>
          <Text style={styles.sessionSubject}>{config.subjectName}</Text>
          {config.topicName ? <Text style={styles.sessionTopic}>{config.topicName}</Text> : null}
        </View>
        <View style={styles.focusBadge}>
          {isBreak ? (
            <Coffee size={14} color={Colors.success[400]} strokeWidth={2} />
          ) : (
            <Shield size={14} color={Colors.accent[400]} strokeWidth={2} />
          )}
          <Text style={[styles.focusBadgeText, isBreak && { color: Colors.success[400] }]}>
            {isBreak ? 'BREAK' : 'FOCUS'}
          </Text>
        </View>
      </View>

      <View style={styles.timerSection}>
        <View style={styles.progressRingContainer}>
          <View style={[styles.progressRingBg, { borderColor: Colors.neutral[800] }]} />
          <View
            style={[
              styles.progressRingFill,
              {
                borderColor: ringColor,
                borderTopColor: ringColor,
                borderRightColor: progress > 0.25 ? ringColor : 'transparent',
                borderBottomColor: progress > 0.5 ? ringColor : 'transparent',
                borderLeftColor: progress > 0.75 ? ringColor : 'transparent',
              },
            ]}
          />
          <View style={styles.timerContent}>
            <Text style={styles.timerText} testID="session-timer">
              {formatTimer(remainingSec)}
            </Text>
            <Text style={styles.timerLabel}>
              {isBreak ? 'BREAK' : isPaused ? 'PAUSED' : 'FOCUS MODE ACTIVE'}
            </Text>
          </View>
        </View>

        {isBreak ? (
          <TouchableOpacity style={styles.pauseButton} onPress={timer.skipBreak}>
            <CheckCircle2 size={20} color={Colors.neutral[300]} strokeWidth={2} />
            <Text style={styles.pauseButtonText}>Skip break — start assessment</Text>
          </TouchableOpacity>
        ) : (
          <TouchableOpacity
            style={styles.pauseButton}
            onPress={isPaused ? timer.resume : timer.pause}
          >
            {isPaused ? (
              <Play size={20} color={Colors.neutral[300]} strokeWidth={2} />
            ) : (
              <Pause size={20} color={Colors.neutral[300]} strokeWidth={2} />
            )}
            <Text style={styles.pauseButtonText}>{isPaused ? 'Resume' : 'Pause'}</Text>
          </TouchableOpacity>
        )}
      </View>

      <View style={styles.engagementSection}>
        <Text style={styles.engagementTitle}>{isBreak ? 'Break' : 'Study Material'}</Text>
        <View style={styles.materialCard}>
          {isBreak ? (
            <>
              <View style={styles.materialHeader}>
                <Coffee size={20} color={Colors.success[500]} strokeWidth={2} />
                <Text style={styles.materialTitle}>Study time complete</Text>
              </View>
              <Text style={styles.materialText}>
                Take a short break. Your assessment starts when the break ends, or skip ahead
                whenever you're ready.
              </Text>
            </>
          ) : (
            <>
              <View style={styles.materialHeader}>
                <Brain size={20} color={sessionColor} strokeWidth={2} />
                <Text style={styles.materialTitle}>
                  {config.topicName || config.subjectName} — Key Concepts
                </Text>
              </View>
              <Text style={styles.materialText}>
                Review the core principles and formulas for this topic. Take notes, work through
                examples, and engage actively with the material. Check in as you complete each
                part — check-ins count toward your Focus Score.
              </Text>
              <TouchableOpacity
                style={[styles.engagementButton, !canCheckIn && styles.engagementButtonDisabled]}
                onPress={handleCheckIn}
                disabled={!canCheckIn}
                activeOpacity={0.7}
              >
                <CheckCircle2 size={16} color={Colors.neutral[300]} strokeWidth={2} />
                <Text style={styles.engagementButtonText}>
                  {canCheckIn || isPaused
                    ? 'Mark as Reviewed'
                    : `Next check-in in ${formatTimer((checkInReadyAt - now) / 1000)}`}
                </Text>
              </TouchableOpacity>
              <Text style={styles.interactionCount}>
                Check-ins: {checkIns} / {expectedCheckIns(config.plannedStudyMin * 60)}
              </Text>
            </>
          )}
        </View>
      </View>

      <View style={styles.sessionMeta}>
        <View style={styles.metaItem}>
          <Text style={styles.metaLabel}>Mode</Text>
          <Text style={styles.metaValue}>{getStudyModeLabel(config.mode)}</Text>
        </View>
        <View style={styles.metaItem}>
          <Text style={styles.metaLabel}>Studied</Text>
          <Text style={styles.metaValue}>{formatTimer(studiedMs / 1000)}</Text>
        </View>
        <View style={styles.metaItem}>
          <Text style={styles.metaLabel}>Planned</Text>
          <Text style={styles.metaValue}>{config.plannedStudyMin} min</Text>
        </View>
      </View>

      <Modal
        visible={showExitModal}
        transparent
        animationType="fade"
        onRequestClose={handleContinue}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <View style={styles.modalIconContainer}>
              <Shield size={32} color={Colors.primary[500]} strokeWidth={2} />
            </View>
            <Text style={styles.modalTitle}>You're in a Focus Session</Text>
            <Text style={styles.modalMessage}>
              Don't break your streak. To end early, prove what you've learned with the session
              assessment.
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
  invalidContainer: {
    justifyContent: 'center',
    alignItems: 'center',
    padding: Spacing.lg,
    gap: Spacing.md,
    backgroundColor: Colors.neutral[950],
  },
  invalidTitle: {
    fontFamily: Typography.fontFamilySemiBold,
    fontSize: 16,
    color: Colors.neutral[200],
    textAlign: 'center',
  },
  engagementButtonDisabled: {
    opacity: 0.5,
  },
});

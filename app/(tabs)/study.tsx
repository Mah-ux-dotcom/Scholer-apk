import { useState, useCallback } from 'react';
import {
  StyleSheet,
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  Platform,
  RefreshControl,
} from 'react-native';
import { useRouter } from 'expo-router';
import {
  ChevronRight,
  ChevronLeft,
  Clock,
  Coffee,
  Zap,
  Settings2,
  Atom,
  Sigma,
  FlaskConical,
  Dna,
  BookOpen,
  Landmark,
  Code,
  TrendingUp,
} from 'lucide-react-native';
import { Colors, Typography, Radius, Spacing } from '@/lib/theme';
import { useStudentData } from '@/lib/useStudentData';
import { useAsyncData } from '@/lib/useAsyncData';
import { CUSTOM_DURATION_OPTIONS, STUDY_MODES } from '@/lib/scoring';
import { hasQuestionsForSubject } from '@/lib/topics';
import { sessionConfigToParams } from '@/lib/activeSession';
import { Card, SectionHeader, Badge, ErrorState } from '@/components/ui';
import type { Subject, Topic, StudyMode } from '@/lib/types';
import { userMessage } from '@/lib/errors';

const ICON_MAP: Record<string, React.ComponentType<{ size?: number; color?: string; strokeWidth?: number }>> = {
  sigma: Sigma,
  atom: Atom,
  'flask-conical': FlaskConical,
  dna: Dna,
  'book-open': BookOpen,
  landmark: Landmark,
  code: Code,
  'trending-up': TrendingUp,
};

export default function StudyScreen() {
  const router = useRouter();
  const data = useStudentData();
  const subjectsQuery = useAsyncData(data.getSubjects, 5 * 60_000);
  const subjects = subjectsQuery.data ?? [];
  const [selectedSubject, setSelectedSubject] = useState<Subject | null>(null);
  const [topics, setTopics] = useState<Topic[]>([]);
  const [topicsError, setTopicsError] = useState<string | null>(null);
  const [selectedTopic, setSelectedTopic] = useState<Topic | null>(null);
  const [selectedMode, setSelectedMode] = useState<StudyMode>('pomodoro');
  const [customMinutes, setCustomMinutes] = useState(30);

  const loadTopics = useCallback(
    async (subject: Subject) => {
      setTopicsError(null);
      try {
        setTopics(await data.getTopics(subject.id));
      } catch (e) {
        setTopics([]);
        setTopicsError(userMessage(e));
      }
    },
    [data],
  );

  const handleSubjectSelect = (subject: Subject) => {
    if (!hasQuestionsForSubject(subject.name)) return;
    setSelectedSubject(subject);
    setSelectedTopic(null);
    loadTopics(subject);
  };

  const modeConfig = STUDY_MODES.find((m) => m.id === selectedMode)!;
  const plannedMinutes = selectedMode === 'custom' ? customMinutes : modeConfig.studyMin;

  const handleBack = () => {
    if (selectedTopic) {
      setSelectedTopic(null);
    } else if (selectedSubject) {
      setSelectedSubject(null);
      setTopics([]);
    }
  };

  const handleStart = () => {
    if (!selectedSubject) return;
    const params = new URLSearchParams(
      sessionConfigToParams({
        subjectId: selectedSubject.id,
        subjectName: selectedSubject.name,
        topicId: selectedTopic?.id ?? null,
        topicName: selectedTopic?.name ?? null,
        mode: selectedMode,
        plannedStudyMin: plannedMinutes,
        breakMin: modeConfig.breakMin,
        color: selectedSubject.color,
      }),
    );
    router.push(`/session?${params.toString()}`);
  };

  if (subjectsQuery.loading) {
    return (
      <View style={styles.loadingContainer}>
        <Text style={styles.loadingText}>Loading...</Text>
      </View>
    );
  }

  if (subjectsQuery.error && !subjectsQuery.data) {
    return (
      <View style={styles.loadingContainer}>
        <ErrorState message={subjectsQuery.error.message} onRetry={subjectsQuery.reload} />
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        {selectedSubject ? (
          <TouchableOpacity style={styles.backButton} onPress={handleBack} accessibilityLabel="Back">
            <ChevronLeft size={22} color={Colors.neutral[700]} strokeWidth={2} />
          </TouchableOpacity>
        ) : (
          <View style={styles.backButtonPlaceholder} />
        )}
        <Text style={styles.headerTitle}>
          {selectedTopic ? 'Confirm Session' : selectedSubject ? selectedSubject.name : 'Start Studying'}
        </Text>
        <View style={styles.backButtonPlaceholder} />
      </View>

      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl refreshing={subjectsQuery.refreshing} onRefresh={subjectsQuery.refresh} />
        }
      >
        {subjectsQuery.error ? (
          <ErrorState compact message={subjectsQuery.error.message} onRetry={subjectsQuery.reload} />
        ) : null}
        {!selectedSubject && (
          <>
            <Text style={styles.sectionDescription}>
              Choose a subject to begin your study session
            </Text>
            <View style={styles.subjectGrid}>
              {subjects.map((subject) => {
                const Icon = ICON_MAP[subject.icon] || BookOpen;
                const assessable = hasQuestionsForSubject(subject.name);
                return (
                  <TouchableOpacity
                    key={subject.id}
                    style={[styles.subjectCard, !assessable && styles.subjectCardDisabled]}
                    onPress={() => handleSubjectSelect(subject)}
                    disabled={!assessable}
                    activeOpacity={0.7}
                  >
                    <View
                      style={[
                        styles.subjectIconContainer,
                        { backgroundColor: subject.color + '20' },
                      ]}
                    >
                      <Icon size={28} color={subject.color} strokeWidth={2} />
                    </View>
                    <Text style={styles.subjectName}>{subject.name}</Text>
                    {assessable ? (
                      <View style={styles.subjectArrow}>
                        <ChevronRight size={16} color={Colors.neutral[400]} strokeWidth={2} />
                      </View>
                    ) : (
                      <Badge
                        label="NO ASSESSMENT YET"
                        backgroundColor={Colors.neutral[100]}
                        color={Colors.neutral[500]}
                      />
                    )}
                  </TouchableOpacity>
                );
              })}
            </View>
          </>
        )}

        {selectedSubject && !selectedTopic && (
          <>
            <Text style={styles.sectionDescription}>
              Select a topic within {selectedSubject.name}
            </Text>
            {topicsError ? (
              <ErrorState
                compact
                message={topicsError}
                onRetry={() => selectedSubject && loadTopics(selectedSubject)}
              />
            ) : null}
            <View style={styles.topicList}>
              {topics.map((topic) => (
                <TouchableOpacity
                  key={topic.id}
                  style={styles.topicCard}
                  onPress={() => setSelectedTopic(topic)}
                  activeOpacity={0.7}
                >
                  <View style={styles.topicInfo}>
                    <Text style={styles.topicName}>{topic.name}</Text>
                    {topic.description ? (
                      <Text style={styles.topicDescription}>{topic.description}</Text>
                    ) : null}
                    <View style={styles.topicMeta}>
                      <Badge
                        label={difficultyLabel(topic.difficulty)}
                        backgroundColor={difficultyColor(topic.difficulty, true)}
                        color={difficultyColor(topic.difficulty)}
                      />
                    </View>
                  </View>
                  <ChevronRight size={20} color={Colors.neutral[400]} strokeWidth={2} />
                </TouchableOpacity>
              ))}
            </View>

            <View style={styles.modeSection}>
              <SectionHeader title="Study Mode" />
              <View style={styles.modeList}>
                {STUDY_MODES.map((mode) => {
                  const Icon = mode.id === 'pomodoro' ? Clock : mode.id === 'deep_focus' ? Zap : mode.id === 'exam_sprint' ? Zap : Settings2;
                  const isSelected = selectedMode === mode.id;
                  return (
                    <TouchableOpacity
                      key={mode.id}
                      style={[
                        styles.modeCard,
                        isSelected && { borderColor: mode.color, borderWidth: 2 },
                      ]}
                      onPress={() => setSelectedMode(mode.id)}
                      activeOpacity={0.7}
                    >
                      <View
                        style={[
                          styles.modeIcon,
                          { backgroundColor: (isSelected ? mode.color : Colors.neutral[200]) },
                        ]}
                      >
                        <Icon size={18} color={isSelected ? Colors.neutral[0] : Colors.neutral[500]} strokeWidth={2} />
                      </View>
                      <View style={styles.modeInfo}>
                        <Text style={styles.modeLabel}>{mode.label}</Text>
                        <Text style={styles.modeDescription}>
                          {mode.id === 'custom' && isSelected
                            ? `${customMinutes} min continuous study`
                            : mode.description}
                        </Text>
                      </View>
                    </TouchableOpacity>
                  );
                })}
              </View>
              {selectedMode === 'custom' ? (
                <View style={styles.customDurations}>
                  {CUSTOM_DURATION_OPTIONS.map((minutes) => (
                    <TouchableOpacity
                      key={minutes}
                      style={[
                        styles.durationChip,
                        customMinutes === minutes && styles.durationChipSelected,
                      ]}
                      onPress={() => setCustomMinutes(minutes)}
                      activeOpacity={0.7}
                    >
                      <Text
                        style={[
                          styles.durationChipText,
                          customMinutes === minutes && styles.durationChipTextSelected,
                        ]}
                      >
                        {minutes} min
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>
              ) : null}
            </View>
          </>
        )}

        {selectedSubject && selectedTopic && (
          <>
            <View style={styles.confirmSection}>
              <Card padding={Spacing.lg}>
                <View style={styles.confirmRow}>
                  <Text style={styles.confirmLabel}>Subject</Text>
                  <Text style={styles.confirmValue}>{selectedSubject.name}</Text>
                </View>
                <View style={styles.confirmDivider} />
                <View style={styles.confirmRow}>
                  <Text style={styles.confirmLabel}>Topic</Text>
                  <Text style={styles.confirmValue}>{selectedTopic.name}</Text>
                </View>
                <View style={styles.confirmDivider} />
                <View style={styles.confirmRow}>
                  <Text style={styles.confirmLabel}>Mode</Text>
                  <Text style={styles.confirmValue}>{modeConfig.label}</Text>
                </View>
                <View style={styles.confirmDivider} />
                <View style={styles.confirmRow}>
                  <Text style={styles.confirmLabel}>Duration</Text>
                  <Text style={styles.confirmValue}>
                    {plannedMinutes} min{modeConfig.breakMin > 0 ? ` + ${modeConfig.breakMin} min break` : ''}
                  </Text>
                </View>
                <View style={styles.confirmDivider} />
                <View style={styles.confirmRow}>
                  <Text style={styles.confirmLabel}>Difficulty</Text>
                  <Text style={styles.confirmValue}>
                    {difficultyLabel(selectedTopic.difficulty)}
                  </Text>
                </View>
              </Card>

              <View style={styles.focusNote}>
                <Text style={styles.focusNoteTitle}>Focus Mode Active</Text>
                <Text style={styles.focusNoteText}>
                  A short assessment follows every session. To end early, you'll need to prove what you learned. Don't just count the hours — prove what you learned.
                </Text>
              </View>
            </View>
          </>
        )}

        <View style={styles.bottomSpacer} />
      </ScrollView>

      {selectedSubject && (
        <View style={styles.bottomBar}>
          <TouchableOpacity
            style={styles.startSessionButton}
            onPress={handleStart}
            activeOpacity={0.85}
            disabled={!selectedSubject}
          >
            <Text style={styles.startSessionText}>
              {selectedTopic ? 'START STUDY SESSION' : 'CONTINUE'}
            </Text>
            <ChevronRight size={20} color={Colors.neutral[0]} strokeWidth={2.5} />
          </TouchableOpacity>
        </View>
      )}
    </View>
  );
}

const DIFFICULTY_LABELS = ['Intro', 'Basic', 'Intermediate', 'Advanced', 'Expert'];

function difficultyLabel(difficulty: number): string {
  return DIFFICULTY_LABELS[difficulty] ?? 'Basic';
}

function difficultyColor(difficulty: number, bg: boolean = false): string {
  const colors = [
    Colors.success[bg ? 50 : 600],
    Colors.success[bg ? 100 : 700],
    Colors.warning[bg ? 100 : 700],
    Colors.error[bg ? 100 : 600],
    Colors.error[bg ? 50 : 700],
  ];
  return colors[difficulty] || colors[1];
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
  },
  loadingText: {
    fontFamily: Typography.fontFamilyMedium,
    fontSize: 16,
    color: Colors.neutral[400],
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
    fontSize: 18,
    color: Colors.neutral[900],
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    padding: Spacing.md,
  },
  sectionDescription: {
    fontFamily: Typography.fontFamilyRegular,
    fontSize: 14,
    color: Colors.neutral[500],
    marginBottom: Spacing.md,
  },
  subjectGrid: {
    gap: Spacing.sm,
  },
  subjectCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.neutral[0],
    borderRadius: Radius.lg,
    padding: Spacing.md,
    borderWidth: 1,
    borderColor: Colors.neutral[200],
    gap: 14,
  },
  subjectIconContainer: {
    width: 52,
    height: 52,
    borderRadius: 14,
    justifyContent: 'center',
    alignItems: 'center',
  },
  subjectName: {
    flex: 1,
    fontFamily: Typography.fontFamilySemiBold,
    fontSize: 16,
    color: Colors.neutral[900],
  },
  subjectArrow: {
    padding: 4,
  },
  subjectCardDisabled: {
    opacity: 0.55,
  },
  customDurations: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.sm,
    marginTop: Spacing.sm,
  },
  durationChip: {
    paddingVertical: 8,
    paddingHorizontal: 14,
    borderRadius: Radius.full,
    borderWidth: 1,
    borderColor: Colors.neutral[200],
    backgroundColor: Colors.neutral[0],
  },
  durationChipSelected: {
    borderColor: '#10b981',
    backgroundColor: '#ecfdf5',
  },
  durationChipText: {
    fontFamily: Typography.fontFamilyMedium,
    fontSize: 13,
    color: Colors.neutral[600],
  },
  durationChipTextSelected: {
    color: '#047857',
  },
  topicList: {
    gap: Spacing.sm,
    marginBottom: Spacing.lg,
  },
  topicCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.neutral[0],
    borderRadius: Radius.lg,
    padding: Spacing.md,
    borderWidth: 1,
    borderColor: Colors.neutral[200],
  },
  topicInfo: {
    flex: 1,
  },
  topicName: {
    fontFamily: Typography.fontFamilySemiBold,
    fontSize: 15,
    color: Colors.neutral[900],
  },
  topicDescription: {
    fontFamily: Typography.fontFamilyRegular,
    fontSize: 13,
    color: Colors.neutral[500],
    marginTop: 2,
  },
  topicMeta: {
    marginTop: 6,
  },
  modeSection: {
    marginTop: Spacing.sm,
  },
  modeList: {
    gap: Spacing.sm,
  },
  modeCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.neutral[0],
    borderRadius: Radius.md,
    padding: Spacing.md,
    borderWidth: 1,
    borderColor: Colors.neutral[200],
    gap: 12,
  },
  modeIcon: {
    width: 40,
    height: 40,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
  },
  modeInfo: {
    flex: 1,
  },
  modeLabel: {
    fontFamily: Typography.fontFamilySemiBold,
    fontSize: 15,
    color: Colors.neutral[900],
  },
  modeDescription: {
    fontFamily: Typography.fontFamilyRegular,
    fontSize: 12,
    color: Colors.neutral[500],
    marginTop: 2,
  },
  confirmSection: {
    gap: Spacing.md,
  },
  confirmRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 6,
  },
  confirmLabel: {
    fontFamily: Typography.fontFamilyMedium,
    fontSize: 14,
    color: Colors.neutral[500],
  },
  confirmValue: {
    fontFamily: Typography.fontFamilySemiBold,
    fontSize: 14,
    color: Colors.neutral[900],
  },
  confirmDivider: {
    height: 1,
    backgroundColor: Colors.neutral[100],
  },
  focusNote: {
    backgroundColor: Colors.primary[50],
    borderRadius: Radius.md,
    padding: Spacing.md,
    borderWidth: 1,
    borderColor: Colors.primary[200],
  },
  focusNoteTitle: {
    fontFamily: Typography.fontFamilySemiBold,
    fontSize: 13,
    color: Colors.primary[700],
    marginBottom: 4,
  },
  focusNoteText: {
    fontFamily: Typography.fontFamilyRegular,
    fontSize: 13,
    color: Colors.primary[600],
    lineHeight: 18,
  },
  bottomSpacer: {
    height: Spacing.xxl,
  },
  bottomBar: {
    backgroundColor: Colors.neutral[0],
    borderTopWidth: 1,
    borderTopColor: Colors.neutral[200],
    padding: Spacing.md,
    paddingBottom: Spacing.md + 8,
  },
  startSessionButton: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 8,
    backgroundColor: Colors.primary[600],
    borderRadius: Radius.lg,
    paddingVertical: Spacing.md + 2,
    shadowColor: Colors.primary[600],
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.25,
    shadowRadius: 12,
    elevation: 4,
  },
  startSessionText: {
    fontFamily: Typography.fontFamilyBold,
    fontSize: 15,
    color: Colors.neutral[0],
    letterSpacing: 0.8,
  },
});

import { useEffect, useState, useRef, useCallback } from 'react';
import {
  StyleSheet,
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  Platform,
  ActivityIndicator,
} from 'react-native';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { Brain, CheckCircle2, XCircle, ChevronRight } from 'lucide-react-native';
import { Colors, Typography, Radius, Spacing } from '@/lib/theme';
import { getQuestionsForSubject } from '@/lib/questionBank';
import {
  calculateFocusScore,
  calculateMasteryScore,
  calculateSessionScore,
  getRetentionLabel,
} from '@/lib/scoring';
import { useStudentData } from '@/lib/useStudentData';
import type { QuizQuestion } from '@/lib/types';

export default function AssessmentScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{
    subjectId: string;
    subjectName: string;
    topicId: string;
    topicName: string;
    mode: string;
    duration: string;
    actualDuration: string;
    interactionCount: string;
    prematureExits: string;
    color: string;
  }>();

  const data = useStudentData();
  const [questions, setQuestions] = useState<QuizQuestion[]>([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [answers, setAnswers] = useState<number[]>([]);
  const [timeSpent, setTimeSpent] = useState<number[]>([]);
  const [showResult, setShowResult] = useState(false);
  const [saving, setSaving] = useState(false);
  const questionStartRef = useRef(Date.now());

  useEffect(() => {
    const qs = getQuestionsForSubject(params.subjectName || 'Mathematics', 5);
    setQuestions(qs);
    setAnswers(new Array(qs.length).fill(-1));
    setTimeSpent(new Array(qs.length).fill(0));
  }, [params.subjectName]);

  const handleAnswer = useCallback(
    (optionIndex: number) => {
      if (showResult) return;
      const elapsed = Math.round((Date.now() - questionStartRef.current) / 1000);
      const newTimeSpent = [...timeSpent];
      newTimeSpent[currentIndex] = elapsed;
      setTimeSpent(newTimeSpent);

      const newAnswers = [...answers];
      newAnswers[currentIndex] = optionIndex;
      setAnswers(newAnswers);
      setShowResult(true);
    },
    [showResult, timeSpent, answers, currentIndex],
  );

  const handleNext = useCallback(async () => {
    setShowResult(false);
    questionStartRef.current = Date.now();

    if (currentIndex + 1 < questions.length) {
      setCurrentIndex(currentIndex + 1);
    } else {
      setSaving(true);
      const actualDuration = parseInt(params.actualDuration || '0', 10);
      const plannedDuration = parseInt(params.duration || '25', 10) * 60;
      const interactions = parseInt(params.interactionCount || '0', 10);
      const exits = parseInt(params.prematureExits || '0', 10);

      const correct = questions.filter((q, i) => answers[i] === q.correctIndex).length;
      const focusComponent = calculateFocusScore(
        actualDuration,
        plannedDuration,
        exits,
        interactions,
      );
      const masteryComponent = calculateMasteryScore(
        correct,
        questions.length,
        questions.map((q) => q.difficulty),
        timeSpent,
      );
      const sessionScore = calculateSessionScore(focusComponent, masteryComponent);
      const accuracy = Math.round((correct / questions.length) * 100);
      const retentionLabel = getRetentionLabel(correct / questions.length);

      const { result } = await data.saveSession(
        params.subjectId,
        params.subjectName,
        params.topicId || null,
        params.topicName || null,
        params.mode,
        parseInt(params.duration || '25', 10),
        actualDuration,
        focusComponent,
        masteryComponent,
        sessionScore,
        accuracy,
        correct,
        questions.length,
        retentionLabel,
        questions,
        answers,
        timeSpent,
      );

      setSaving(false);

      const qp = new URLSearchParams({
        subjectName: params.subjectName || '',
        topicName: params.topicName || '',
        duration: params.duration || '25',
        focus: String(focusComponent),
        mastery: String(masteryComponent),
        score: String(sessionScore),
        accuracy: String(accuracy),
        correct: String(correct),
        total: String(questions.length),
        retention: retentionLabel,
        oldScore: String(result.oldScholarScore),
        newScore: String(result.newScholarScore),
        oldRank: String(result.oldRank),
        newRank: String(result.newRank),
        color: params.color || Colors.primary[500],
      });

      router.replace(`/results?${qp.toString()}`);
    }
  }, [showResult, currentIndex, questions, answers, timeSpent, params, data, router]);

  if (questions.length === 0) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" color={Colors.primary[500]} />
        <Text style={styles.loadingText}>Preparing assessment...</Text>
      </View>
    );
  }

  if (saving) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" color={Colors.primary[500]} />
        <Text style={styles.loadingText}>Saving your results...</Text>
      </View>
    );
  }

  const q = questions[currentIndex];
  const chosen = answers[currentIndex];
  const isCorrect = chosen === q.correctIndex;
  const progress = ((currentIndex + (showResult ? 1 : 0)) / questions.length) * 100;
  const sessionColor = params.color || Colors.primary[500];

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <Text style={styles.headerTitle}>Assessment</Text>
        <Text style={styles.headerSubtitle}>
          {params.subjectName} — {params.topicName || 'General'}
        </Text>
      </View>

      <View style={styles.progressBarContainer}>
        <View style={styles.progressTrack}>
          <View
            style={[styles.progressFill, { width: `${progress}%`, backgroundColor: sessionColor }]}
          />
        </View>
        <Text style={styles.progressText}>
          {currentIndex + 1} of {questions.length}
        </Text>
      </View>

      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.questionCard}>
          <View style={styles.questionHeader}>
            <View style={[styles.difficultyBadge, { backgroundColor: sessionColor + '20' }]}>
              <Text style={[styles.difficultyText, { color: sessionColor }]}>
                {['Easy', 'Basic', 'Medium', 'Hard', 'Expert'][q.difficulty] || 'Medium'}
              </Text>
            </View>
            <Text style={styles.questionNumber}>Question {currentIndex + 1}</Text>
          </View>

          <Text style={styles.questionText}>{q.question}</Text>

          <View style={styles.optionsContainer}>
            {q.options.map((opt, i) => {
              const isSelected = chosen === i;
              const isCorrectOption = i === q.correctIndex;
              const showCorrect = showResult && isCorrectOption;
              const showWrong = showResult && isSelected && !isCorrectOption;

              return (
                <TouchableOpacity
                  key={i}
                  style={[
                    styles.option,
                    isSelected && !showResult && { borderColor: sessionColor, backgroundColor: sessionColor + '10' },
                    showCorrect && { borderColor: Colors.success[500], backgroundColor: Colors.success[50] },
                    showWrong && { borderColor: Colors.error[500], backgroundColor: Colors.error[50] },
                  ]}
                  onPress={() => !showResult && handleAnswer(i)}
                  disabled={showResult}
                  activeOpacity={0.7}
                >
                  <Text
                    style={[
                      styles.optionText,
                      isSelected && !showResult && { color: sessionColor },
                      showCorrect && { color: Colors.success[700] },
                      showWrong && { color: Colors.error[700] },
                    ]}
                  >
                    {opt}
                  </Text>
                  {showCorrect && (
                    <CheckCircle2 size={20} color={Colors.success[500]} strokeWidth={2} />
                  )}
                  {showWrong && (
                    <XCircle size={20} color={Colors.error[500]} strokeWidth={2} />
                  )}
                </TouchableOpacity>
              );
            })}
          </View>

          {showResult && (
            <View style={styles.explanationCard}>
              <View style={styles.explanationHeader}>
                <Brain size={16} color={Colors.neutral[600]} strokeWidth={2} />
                <Text style={styles.explanationTitle}>Explanation</Text>
              </View>
              <Text style={styles.explanationText}>{q.explanation}</Text>
            </View>
          )}
        </View>
      </ScrollView>

      {showResult && (
        <View style={styles.bottomBar}>
          <View style={styles.resultIndicator}>
            {isCorrect ? (
              <>
                <CheckCircle2 size={20} color={Colors.success[500]} strokeWidth={2} />
                <Text style={styles.resultText}>Correct!</Text>
              </>
            ) : (
              <>
                <XCircle size={20} color={Colors.error[500]} strokeWidth={2} />
                <Text style={styles.resultText}>Not quite right</Text>
              </>
            )}
          </View>
          <TouchableOpacity
            style={styles.nextButton}
            onPress={handleNext}
            activeOpacity={0.85}
          >
            <Text style={styles.nextButtonText}>
              {currentIndex + 1 < questions.length ? 'Next Question' : 'See Results'}
            </Text>
            <ChevronRight size={18} color={Colors.neutral[0]} strokeWidth={2.5} />
          </TouchableOpacity>
        </View>
      )}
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
  },
  loadingText: {
    fontFamily: Typography.fontFamilyMedium,
    fontSize: 15,
    color: Colors.neutral[500],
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
  progressBarContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Spacing.md,
    marginBottom: Spacing.md,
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
    fontFamily: Typography.fontFamilyMedium,
    fontSize: 12,
    color: Colors.neutral[400],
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
    paddingBottom: Spacing.md + 8,
  },
  resultIndicator: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  resultText: {
    fontFamily: Typography.fontFamilySemiBold,
    fontSize: 15,
    color: Colors.neutral[700],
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
});

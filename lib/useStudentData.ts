import { useCallback } from 'react';
import { supabase } from './supabase';
import type {
  Subject,
  Topic,
  StudySession,
  MasteryRecord,
  Achievement,
  LeaderboardEntry,
  Opportunity,
  Friend,
  Challenge,
  Competition,
  CompetitionResult,
  StudentProfile,
  SessionResult,
  QuizQuestion,
} from './types';
import { buildSessionResult } from './scoring';

export function useStudentData() {
  const getProfile = useCallback(async (): Promise<StudentProfile | null> => {
    const { data, error } = await supabase
      .from('app_settings')
      .select('key, value');
    if (error || !data) return null;
    const map: Record<string, string> = {};
    data.forEach((row: { key: string; value: string }) => {
      map[row.key] = row.value;
    });
    return {
      name: map['student_name'] || 'Student',
      country: map['country'] || '',
      countryCode: map['country_code'] || '',
      educationalStage: map['educational_stage'] || 'high_school',
      scholarScore: parseFloat(map['scholar_score'] || '0'),
      focusScore: parseFloat(map['focus_score'] || '0'),
      masteryScore: parseFloat(map['mastery_score'] || '0'),
      streak: parseInt(map['streak'] || '0', 10),
      totalSessions: parseInt(map['total_sessions'] || '0', 10),
      totalStudyHours: parseInt(map['total_study_hours'] || '0', 10),
      avgMastery: parseFloat(map['avg_mastery'] || '0'),
      globalRank: parseInt(map['global_rank'] || '0', 10),
      isPro: map['is_pro'] === 'true',
      nextGoalScore: parseFloat(map['next_goal_score'] || '90'),
      targetOpportunity: map['target_opportunity'] || '',
      targetRequiredScore: parseFloat(map['target_required_score'] || '0'),
    };
  }, []);

  const updateProfile = useCallback(async (updates: Partial<StudentProfile>) => {
    const entries: { key: string; value: string }[] = [];
    if (updates.name !== undefined) entries.push({ key: 'student_name', value: updates.name });
    if (updates.country !== undefined) entries.push({ key: 'country', value: updates.country });
    if (updates.countryCode !== undefined) entries.push({ key: 'country_code', value: updates.countryCode });
    if (updates.educationalStage !== undefined) entries.push({ key: 'educational_stage', value: updates.educationalStage });
    if (updates.scholarScore !== undefined) entries.push({ key: 'scholar_score', value: String(updates.scholarScore) });
    if (updates.focusScore !== undefined) entries.push({ key: 'focus_score', value: String(updates.focusScore) });
    if (updates.masteryScore !== undefined) entries.push({ key: 'mastery_score', value: String(updates.masteryScore) });
    if (updates.streak !== undefined) entries.push({ key: 'streak', value: String(updates.streak) });
    if (updates.totalSessions !== undefined) entries.push({ key: 'total_sessions', value: String(updates.totalSessions) });
    if (updates.totalStudyHours !== undefined) entries.push({ key: 'total_study_hours', value: String(updates.totalStudyHours) });
    if (updates.avgMastery !== undefined) entries.push({ key: 'avg_mastery', value: String(updates.avgMastery) });
    if (updates.globalRank !== undefined) entries.push({ key: 'global_rank', value: String(updates.globalRank) });
    if (updates.isPro !== undefined) entries.push({ key: 'is_pro', value: String(updates.isPro) });
    if (updates.nextGoalScore !== undefined) entries.push({ key: 'next_goal_score', value: String(updates.nextGoalScore) });
    if (updates.targetOpportunity !== undefined) entries.push({ key: 'target_opportunity', value: updates.targetOpportunity });
    if (updates.targetRequiredScore !== undefined) entries.push({ key: 'target_required_score', value: String(updates.targetRequiredScore) });

    for (const entry of entries) {
      await supabase
        .from('app_settings')
        .upsert({ key: entry.key, value: entry.value }, { onConflict: 'key' });
    }
  }, []);

  const getSubjects = useCallback(async (): Promise<Subject[]> => {
    const { data, error } = await supabase
      .from('subjects')
      .select('*')
      .order('sort_order');
    if (error || !data) return [];
    return data as Subject[];
  }, []);

  const getTopics = useCallback(async (subjectId: string): Promise<Topic[]> => {
    const { data, error } = await supabase
      .from('topics')
      .select('*')
      .eq('subject_id', subjectId)
      .order('name');
    if (error || !data) return [];
    return data as Topic[];
  }, []);

  const getSessions = useCallback(async (limit: number = 50): Promise<StudySession[]> => {
    const { data, error } = await supabase
      .from('study_sessions')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(limit);
    if (error || !data) return [];
    return data as StudySession[];
  }, []);

  const getMasteryRecords = useCallback(async (): Promise<MasteryRecord[]> => {
    const { data, error } = await supabase
      .from('mastery_records')
      .select('*')
      .order('mastery_pct', { ascending: false });
    if (error || !data) return [];
    return data as MasteryRecord[];
  }, []);

  const getAchievements = useCallback(async (): Promise<{ all: Achievement[]; earned: string[] }> => {
    const [allRes, earnedRes] = await Promise.all([
      supabase.from('achievements').select('*'),
      supabase.from('student_achievements').select('achievement_id'),
    ]);
    const all = (allRes.data as Achievement[]) || [];
    const earned = (earnedRes.data || []).map((r: { achievement_id: string }) => r.achievement_id);
    return { all, earned };
  }, []);

  const getLeaderboard = useCallback(async (scope: string): Promise<LeaderboardEntry[]> => {
    const { data, error } = await supabase
      .from('leaderboard_entries')
      .select('*')
      .eq('scope', scope)
      .order('scholar_score', { ascending: false });
    if (error || !data) return [];
    return data as LeaderboardEntry[];
  }, []);

  const getOpportunities = useCallback(async (): Promise<Opportunity[]> => {
    const { data, error } = await supabase
      .from('opportunities')
      .select('*')
      .order('deadline', { ascending: true });
    if (error || !data) return [];
    return data as Opportunity[];
  }, []);

  const getFriends = useCallback(async (): Promise<Friend[]> => {
    const { data, error } = await supabase
      .from('friends')
      .select('*')
      .order('scholar_score', { ascending: false });
    if (error || !data) return [];
    return data as Friend[];
  }, []);

  const getChallenges = useCallback(async (): Promise<Challenge[]> => {
    const { data, error } = await supabase
      .from('challenges')
      .select('*')
      .order('created_at', { ascending: false });
    if (error || !data) return [];
    return data as Challenge[];
  }, []);

  const getCompetitions = useCallback(async (): Promise<Competition[]> => {
    const { data, error } = await supabase
      .from('competitions')
      .select('*')
      .order('created_at', { ascending: false });
    if (error || !data) return [];
    return data as Competition[];
  }, []);

  const getCompetitionResults = useCallback(async (): Promise<CompetitionResult[]> => {
    const { data, error } = await supabase
      .from('competition_results')
      .select('*, competition:competitions(*)')
      .eq('is_current_student', true);
    if (error || !data) return [];
    return data as CompetitionResult[];
  }, []);

  const saveSession = useCallback(
    async (
      subjectId: string,
      subjectName: string,
      topicId: string | null,
      topicName: string | null,
      studyMode: string,
      plannedDurationMin: number,
      actualDurationSec: number,
      focusComponent: number,
      masteryComponent: number,
      sessionScore: number,
      accuracy: number,
      correct: number,
      total: number,
      retentionLabel: string,
      questions: QuizQuestion[],
      answers: number[],
      timeSpent: number[],
    ): Promise<{ result: SessionResult; sessionId: string | null }> => {
      const profile = await getProfile();
      const sessions = await getSessions(50);

      const result = buildSessionResult(
        focusComponent,
        masteryComponent,
        correct,
        total,
        questions.map((q) => q.difficulty),
        timeSpent,
        profile?.scholarScore || 0,
        profile?.globalRank || 50000,
        sessions,
      );

      const { data: sessionData } = await supabase
        .from('study_sessions')
        .insert({
          subject_id: subjectId,
          topic_id: topicId,
          subject_name: subjectName,
          topic_name: topicName,
          study_mode: studyMode,
          planned_duration_min: plannedDurationMin,
          actual_duration_sec: actualDurationSec,
          focus_score: focusComponent,
          mastery_score: masteryComponent,
          session_score: sessionScore,
          assessment_accuracy: accuracy,
          assessment_total: total,
          assessment_correct: correct,
          focus_component: focusComponent,
          mastery_component: masteryComponent,
          retention_label: retentionLabel,
          completed: true,
          completed_at: new Date().toISOString(),
        })
        .select('id')
        .maybeSingle();

      if (sessionData?.id && questions.length > 0) {
        const answerRows = questions.map((q, i) => ({
          session_id: sessionData.id,
          question_text: q.question,
          options: q.options,
          correct_index: q.correctIndex,
          chosen_index: answers[i] ?? null,
          difficulty: q.difficulty,
          is_correct: answers[i] === q.correctIndex,
          time_spent_sec: timeSpent[i] || 0,
        }));
        await supabase.from('assessment_answers').insert(answerRows);
      }

      await updateProfile({
        scholarScore: result.newScholarScore,
        globalRank: result.newRank,
        totalSessions: (profile?.totalSessions || 0) + 1,
        totalStudyHours: Math.round(
          ((profile?.totalStudyHours || 0) * 3600 + actualDurationSec) / 3600,
        ),
      });

      return { result, sessionId: sessionData?.id || null };
    },
    [getProfile, getSessions, updateProfile],
  );

  return {
    getProfile,
    updateProfile,
    getSubjects,
    getTopics,
    getSessions,
    getMasteryRecords,
    getAchievements,
    getLeaderboard,
    getOpportunities,
    getFriends,
    getChallenges,
    getCompetitions,
    getCompetitionResults,
    saveSession,
  };
}

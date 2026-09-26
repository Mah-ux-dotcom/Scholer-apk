import { StyleSheet, View, Text } from 'react-native';
import { Colors, Typography, Spacing } from '@/lib/theme';
import { formatStudyTime } from '@/lib/scoring';
import type { StudySession } from '@/lib/types';

interface SessionHistoryRowProps {
  session: StudySession;
  showYear?: boolean;
}

/** One recorded study session: subject/topic, date, duration, focus, mastery, score. */
export function SessionHistoryRow({ session, showYear = false }: SessionHistoryRowProps) {
  const date = new Date(session.ended_at ?? session.started_at).toLocaleDateString('en-US', {
    ...(showYear ? { year: 'numeric' as const } : {}),
    month: 'short',
    day: 'numeric',
  });
  const endedEarly = session.end_reason === 'prove_it_failed';

  return (
    <View style={styles.row}>
      <View style={styles.left}>
        <Text style={styles.subject} numberOfLines={1}>
          {session.subject_name}
          {session.topic_name ? ` — ${session.topic_name}` : ''}
        </Text>
        <Text style={styles.meta}>
          {date} · {formatStudyTime(session.actual_duration_sec)}
          {session.end_reason === 'prove_it_passed' ? ' · Proved early' : ''}
          {endedEarly ? ' · Ended early' : ''}
        </Text>
        <Text style={styles.components}>
          Focus {Number(session.focus_component).toFixed(1)}/30 · Mastery{' '}
          {Number(session.mastery_component).toFixed(1)}/70
        </Text>
      </View>
      <View style={styles.right}>
        <Text style={[styles.score, endedEarly && styles.scoreMuted]}>
          {Number(session.session_score).toFixed(1)}
        </Text>
        <Text style={styles.scoreLabel}>{endedEarly ? 'not counted' : 'score'}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 10,
    paddingHorizontal: Spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: Colors.neutral[100],
    gap: Spacing.sm,
  },
  left: {
    flex: 1,
  },
  subject: {
    fontFamily: Typography.fontFamilySemiBold,
    fontSize: 14,
    color: Colors.neutral[900],
  },
  meta: {
    fontFamily: Typography.fontFamilyRegular,
    fontSize: 12,
    color: Colors.neutral[500],
    marginTop: 2,
  },
  components: {
    fontFamily: Typography.fontFamilyMedium,
    fontSize: 11,
    color: Colors.neutral[400],
    marginTop: 2,
  },
  right: {
    alignItems: 'flex-end',
  },
  score: {
    fontFamily: Typography.fontFamilyBold,
    fontSize: 16,
    color: Colors.primary[600],
  },
  scoreMuted: {
    color: Colors.neutral[400],
  },
  scoreLabel: {
    fontFamily: Typography.fontFamilyRegular,
    fontSize: 10,
    color: Colors.neutral[400],
  },
});

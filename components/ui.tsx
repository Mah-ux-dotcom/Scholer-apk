import { StyleSheet, View, Text, TouchableOpacity, ViewStyle } from 'react-native';
import { Colors, Typography, Radius, Spacing } from '@/lib/theme';

interface CardProps {
  children: React.ReactNode;
  style?: ViewStyle | ViewStyle[];
  padding?: number;
}

export function Card({ children, style, padding = Spacing.md }: CardProps) {
  return (
    <View style={[styles.card, { padding }, style as any]}>{children}</View>
  );
}

interface SectionHeaderProps {
  title: string;
  subtitle?: string;
  action?: string;
  onAction?: () => void;
}

export function SectionHeader({ title, subtitle, action, onAction }: SectionHeaderProps) {
  return (
    <View style={styles.sectionHeader}>
      <View style={styles.sectionHeaderLeft}>
        <Text style={styles.sectionTitle}>{title}</Text>
        {subtitle ? <Text style={styles.sectionSubtitle}>{subtitle}</Text> : null}
      </View>
      {action ? (
        <Text style={styles.sectionAction} onPress={onAction}>
          {action}
        </Text>
      ) : null}
    </View>
  );
}

interface BadgeProps {
  label: string;
  color?: string;
  backgroundColor?: string;
  size?: 'sm' | 'md';
}

export function Badge({ label, color, backgroundColor, size = 'sm' }: BadgeProps) {
  return (
    <View
      style={[
        styles.badge,
        {
          backgroundColor: backgroundColor || Colors.primary[50],
          paddingVertical: size === 'sm' ? 2 : 4,
          paddingHorizontal: size === 'sm' ? 8 : 12,
        },
      ]}
    >
      <Text
        style={[
          styles.badgeText,
          { color: color || Colors.primary[700], fontSize: size === 'sm' ? 10 : 12 },
        ]}
      >
        {label}
      </Text>
    </View>
  );
}

interface ProgressBarProps {
  value: number;
  max: number;
  color?: string;
  height?: number;
  showValue?: boolean;
  label?: string;
}

export function ProgressBar({
  value,
  max,
  color = Colors.primary[500],
  height = 8,
  showValue = false,
  label,
}: ProgressBarProps) {
  const progress = max > 0 ? Math.min(Math.max(value / max, 0), 1) : 0;
  return (
    <View style={styles.progressContainer}>
      {label ? (
        <View style={styles.progressLabelRow}>
          <Text style={styles.progressLabel}>{label}</Text>
          {showValue ? (
            <Text style={styles.progressValue}>
              {value.toFixed(1)} / {max}
            </Text>
          ) : null}
        </View>
      ) : null}
      <View style={[styles.progressTrack, { height }]}>
        <View
          style={[
            styles.progressFill,
            { width: `${progress * 100}%`, backgroundColor: color, height },
          ]}
        />
      </View>
    </View>
  );
}

interface StatItemProps {
  label: string;
  value: string | number;
  icon?: React.ReactNode;
  color?: string;
}

export function StatItem({ label, value, icon, color }: StatItemProps) {
  return (
    <View style={styles.statItem}>
      {icon ? <View style={styles.statIcon}>{icon}</View> : null}
      <Text style={[styles.statValue, color ? { color } : undefined]}>{value}</Text>
      <Text style={styles.statLabel}>{label}</Text>
    </View>
  );
}

interface EmptyStateProps {
  title: string;
  message: string;
  icon?: React.ReactNode;
}

export function EmptyState({ title, message, icon }: EmptyStateProps) {
  return (
    <View style={styles.emptyState}>
      {icon ? <View style={styles.emptyIcon}>{icon}</View> : null}
      <Text style={styles.emptyTitle}>{title}</Text>
      <Text style={styles.emptyMessage}>{message}</Text>
    </View>
  );
}

interface ErrorStateProps {
  message: string;
  onRetry?: () => void;
  compact?: boolean;
}

/** Shows a data error with an optional retry action. */
export function ErrorState({ message, onRetry, compact = false }: ErrorStateProps) {
  return (
    <View style={[styles.errorState, compact && styles.errorStateCompact]}>
      <Text style={styles.errorTitle}>Something went wrong</Text>
      <Text style={styles.errorMessage}>{message}</Text>
      {onRetry ? (
        <TouchableOpacity style={styles.errorButton} onPress={onRetry} activeOpacity={0.8}>
          <Text style={styles.errorButtonText}>TRY AGAIN</Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: Colors.neutral[0],
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: Colors.neutral[200],
  },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: Spacing.sm,
    paddingHorizontal: Spacing.xs,
  },
  sectionHeaderLeft: {
    flex: 1,
  },
  sectionTitle: {
    fontFamily: Typography.fontFamilyBold,
    fontSize: 18,
    color: Colors.neutral[900],
  },
  sectionSubtitle: {
    fontFamily: Typography.fontFamilyRegular,
    fontSize: 13,
    color: Colors.neutral[500],
    marginTop: 2,
  },
  sectionAction: {
    fontFamily: Typography.fontFamilySemiBold,
    fontSize: 13,
    color: Colors.primary[600],
  },
  badge: {
    borderRadius: Radius.full,
    alignSelf: 'flex-start',
  },
  badgeText: {
    fontFamily: Typography.fontFamilySemiBold,
    letterSpacing: 0.3,
  },
  progressContainer: {
    width: '100%',
  },
  progressLabelRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 4,
  },
  progressLabel: {
    fontFamily: Typography.fontFamilyMedium,
    fontSize: 12,
    color: Colors.neutral[600],
  },
  progressValue: {
    fontFamily: Typography.fontFamilySemiBold,
    fontSize: 12,
    color: Colors.neutral[700],
  },
  progressTrack: {
    backgroundColor: Colors.neutral[200],
    borderRadius: Radius.full,
    overflow: 'hidden',
  },
  progressFill: {
    borderRadius: Radius.full,
  },
  statItem: {
    alignItems: 'center',
    flex: 1,
  },
  statIcon: {
    marginBottom: 4,
  },
  statValue: {
    fontFamily: Typography.fontFamilyBold,
    fontSize: 22,
    color: Colors.neutral[900],
  },
  statLabel: {
    fontFamily: Typography.fontFamilyMedium,
    fontSize: 11,
    color: Colors.neutral[500],
    marginTop: 2,
    textAlign: 'center',
  },
  emptyState: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: Spacing.xxl,
    paddingHorizontal: Spacing.lg,
  },
  emptyIcon: {
    marginBottom: Spacing.md,
  },
  emptyTitle: {
    fontFamily: Typography.fontFamilyBold,
    fontSize: 16,
    color: Colors.neutral[700],
    marginBottom: 4,
  },
  emptyMessage: {
    fontFamily: Typography.fontFamilyRegular,
    fontSize: 14,
    color: Colors.neutral[500],
    textAlign: 'center',
    lineHeight: 20,
  },
  errorState: {
    backgroundColor: Colors.error[50],
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: Colors.error[200],
    padding: Spacing.lg,
    margin: Spacing.md,
    alignItems: 'center',
  },
  errorStateCompact: {
    margin: 0,
    marginBottom: Spacing.md,
    padding: Spacing.md,
  },
  errorTitle: {
    fontFamily: Typography.fontFamilyBold,
    fontSize: 15,
    color: Colors.error[700],
    marginBottom: 4,
  },
  errorMessage: {
    fontFamily: Typography.fontFamilyRegular,
    fontSize: 13,
    color: Colors.error[700],
    textAlign: 'center',
    lineHeight: 19,
  },
  errorButton: {
    marginTop: Spacing.md,
    backgroundColor: Colors.error[600],
    borderRadius: Radius.md,
    paddingVertical: 8,
    paddingHorizontal: Spacing.lg,
  },
  errorButtonText: {
    fontFamily: Typography.fontFamilyBold,
    fontSize: 12,
    color: Colors.neutral[0],
    letterSpacing: 0.5,
  },
});

import { StyleSheet, View, Text, ViewStyle } from 'react-native';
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
        {subtitle && <Text style={styles.sectionSubtitle}>{subtitle}</Text>}
      </View>
      {action && (
        <Text style={styles.sectionAction} onPress={onAction}>
          {action}
        </Text>
      )}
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
  const progress = Math.min(value / max, 1);
  return (
    <View style={styles.progressContainer}>
      {label && (
        <View style={styles.progressLabelRow}>
          <Text style={styles.progressLabel}>{label}</Text>
          {showValue && (
            <Text style={styles.progressValue}>
              {value.toFixed(1)} / {max}
            </Text>
          )}
        </View>
      )}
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
      {icon && <View style={styles.statIcon}>{icon}</View>}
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
      {icon && <View style={styles.emptyIcon}>{icon}</View>}
      <Text style={styles.emptyTitle}>{title}</Text>
      <Text style={styles.emptyMessage}>{message}</Text>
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
});

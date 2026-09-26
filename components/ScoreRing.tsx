import { StyleSheet, View, Text, Platform, TouchableOpacity } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Colors, Typography, Radius, Spacing } from '@/lib/theme';

interface ScoreRingProps {
  score: number;
  max?: number;
  size?: number;
  label?: string;
  sublabel?: string;
  color?: string;
  showLabel?: boolean;
}

export function ScoreRing({
  score,
  max = 100,
  size = 120,
  label,
  sublabel,
  color = Colors.primary[500],
  showLabel = true,
}: ScoreRingProps) {
  const strokeWidth = size * 0.06;
  const radius = (size - strokeWidth * 2) / 2;
  const circumference = 2 * Math.PI * radius;
  const progress = Math.min(score / max, 1);
  const strokeDashoffset = circumference * (1 - progress);

  return (
    <View style={[styles.container, { width: size, height: size }]}>
      <View style={[styles.ringContainer, { width: size, height: size }]}>
        <View
          style={[
            styles.backgroundRing,
            {
              width: size,
              height: size,
              borderRadius: size / 2,
              borderWidth: strokeWidth,
              borderColor: Colors.neutral[200],
            },
          ]}
        />
        <View
          style={[
            styles.progressRing,
            {
              width: size,
              height: size,
              borderRadius: size / 2,
              borderWidth: strokeWidth,
              borderColor: color,
              borderTopColor: color,
              borderRightColor: progress > 0.25 ? color : 'transparent',
              borderBottomColor: progress > 0.5 ? color : 'transparent',
              borderLeftColor: progress > 0.75 ? color : 'transparent',
              transform: [{ rotate: '-90deg' }],
            },
          ]}
        />
        <View style={styles.scoreContainer}>
          <Text style={[styles.scoreText, { fontSize: size * 0.28 }]}>
            {score.toFixed(1)}
          </Text>
          {showLabel && (
            <Text style={[styles.maxText, { fontSize: size * 0.12 }]}>
              / {max}
            </Text>
          )}
          {label ? (
            <Text style={[styles.label, { fontSize: size * 0.1 }]}>{label}</Text>
          ) : null}
        </View>
      </View>
      {sublabel ? <Text style={styles.sublabel}>{sublabel}</Text> : null}
    </View>
  );
}

interface ProgressRingProps {
  value: number;
  max: number;
  size?: number;
  color?: string;
  label?: string;
  unit?: string;
}

export function ProgressRing({
  value,
  max,
  size = 80,
  color = Colors.primary[500],
  label,
  unit = '%',
}: ProgressRingProps) {
  const strokeWidth = size * 0.08;
  const radius = (size - strokeWidth * 2) / 2;
  const circumference = 2 * Math.PI * radius;
  const progress = Math.min(value / max, 1);
  const strokeDashoffset = circumference * (1 - progress);

  return (
    <View style={[styles.container, { width: size, height: size }]}>
      <View style={[styles.ringContainer, { width: size, height: size }]}>
        <View
          style={[
            styles.backgroundRing,
            {
              width: size,
              height: size,
              borderRadius: size / 2,
              borderWidth: strokeWidth,
              borderColor: Colors.neutral[200],
            },
          ]}
        />
        <View
          style={[
            styles.progressRing,
            {
              width: size,
              height: size,
              borderRadius: size / 2,
              borderWidth: strokeWidth,
              borderColor: color,
              borderTopColor: color,
              borderRightColor: progress > 0.25 ? color : 'transparent',
              borderBottomColor: progress > 0.5 ? color : 'transparent',
              borderLeftColor: progress > 0.75 ? color : 'transparent',
              transform: [{ rotate: '-90deg' }],
            },
          ]}
        />
        <View style={styles.scoreContainer}>
          {label ? (
            <Text style={[styles.scoreText, { fontSize: size * 0.22 }]}>{label}</Text>
          ) : (
            <Text style={[styles.scoreText, { fontSize: size * 0.26 }]}>
              {Math.round(value)}
              <Text style={styles.unitText}>{unit}</Text>
            </Text>
          )}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  ringContainer: {
    position: 'relative',
    alignItems: 'center',
    justifyContent: 'center',
  },
  backgroundRing: {
    position: 'absolute',
  },
  progressRing: {
    position: 'absolute',
  },
  scoreContainer: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  scoreText: {
    fontFamily: Typography.fontFamilyBold,
    color: Colors.neutral[900],
    lineHeight: size40(),
  },
  maxText: {
    fontFamily: Typography.fontFamilyMedium,
    color: Colors.neutral[400],
    marginTop: 2,
  },
  label: {
    fontFamily: Typography.fontFamilyMedium,
    color: Colors.neutral[500],
    marginTop: 4,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  sublabel: {
    fontFamily: Typography.fontFamilyMedium,
    color: Colors.neutral[500],
    fontSize: 12,
    marginTop: Spacing.xs,
  },
  unitText: {
    fontSize: 10,
    fontFamily: Typography.fontFamilyMedium,
    color: Colors.neutral[400],
  },
});

function size40() {
  return 40;
}

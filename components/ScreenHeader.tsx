import { StyleSheet, View, Text, TouchableOpacity, Platform } from 'react-native';
import { useRouter } from 'expo-router';
import { ChevronLeft } from 'lucide-react-native';
import { Colors, Typography, Spacing } from '@/lib/theme';

/** Back button + centered title, as used by SCHOLAR's stacked screens. */
export function ScreenHeader({ title }: { title: string }) {
  const router = useRouter();
  return (
    <View style={styles.header}>
      <TouchableOpacity style={styles.back} onPress={() => router.back()} accessibilityLabel="Back">
        <ChevronLeft size={22} color={Colors.neutral[700]} strokeWidth={2} />
      </TouchableOpacity>
      <Text style={styles.title}>{title}</Text>
      <View style={styles.back} />
    </View>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.md,
    paddingTop: Platform.OS === 'web' ? Spacing.lg : Spacing.xl,
    paddingBottom: Spacing.sm,
  },
  back: { width: 40, height: 40, justifyContent: 'center', alignItems: 'center' },
  title: { fontFamily: Typography.fontFamilyBold, fontSize: 18, color: Colors.neutral[900] },
});

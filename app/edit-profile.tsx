import { useEffect, useMemo, useState } from 'react';
import {
  StyleSheet,
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  Switch,
  Platform,
  ActivityIndicator,
} from 'react-native';
import { useRouter } from 'expo-router';
import { ChevronLeft, Check } from 'lucide-react-native';
import { Colors, Typography, Radius, Spacing } from '@/lib/theme';
import { useStudentData } from '@/lib/useStudentData';
import { useAsyncData } from '@/lib/useAsyncData';
import { getStageLabel } from '@/lib/scoring';
import { COUNTRIES } from '@/lib/countries';
import { ErrorState } from '@/components/ui';
import { userMessage } from '@/lib/errors';

const STAGES = ['primary', 'junior', 'high_school', 'university', 'masters', 'doctoral'];

/**
 * Edits identity fields only (name, country, stage, leaderboard visibility).
 * Scores, streak, rank and Pro status are not editable here — nor by the
 * database's column privileges.
 */
export default function EditProfileScreen() {
  const router = useRouter();
  const data = useStudentData();
  const profile = useAsyncData(data.getProfile, 0);
  const [name, setName] = useState('');
  const [stage, setStage] = useState('high_school');
  const [countryCode, setCountryCode] = useState('');
  const [visible, setVisible] = useState(true);
  const [search, setSearch] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!profile.data) return;
    setName(profile.data.name);
    setStage(profile.data.educationalStage);
    setCountryCode(profile.data.countryCode);
    setVisible(profile.data.showOnLeaderboards);
  }, [profile.data]);

  const matches = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return [];
    return COUNTRIES.filter((c) => c.name.toLowerCase().includes(term) || c.code.toLowerCase() === term).slice(0, 8);
  }, [search]);
  const selectedCountry = COUNTRIES.find((c) => c.code === countryCode);

  const save = async () => {
    if (!name.trim()) {
      setError('Enter your name.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await data.updateProfile({
        name: name.trim(),
        educationalStage: stage,
        countryCode,
        country: selectedCountry?.name ?? '',
        showOnLeaderboards: visible,
      });
      router.back();
    } catch (e) {
      setError(userMessage(e));
    } finally {
      setSaving(false);
    }
  };

  if (!profile.data) {
    return (
      <View style={[styles.container, styles.centered]}>
        {profile.loading ? (
          <ActivityIndicator color={Colors.primary[500]} />
        ) : (
          <ErrorState message={profile.error?.message ?? 'Could not load your profile'} onRetry={profile.reload} />
        )}
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <TouchableOpacity style={styles.backButton} onPress={() => router.back()} accessibilityLabel="Back">
          <ChevronLeft size={22} color={Colors.neutral[700]} strokeWidth={2} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Edit Profile</Text>
        <View style={styles.backButton} />
      </View>

      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Text style={styles.label}>Name</Text>
        <TextInput
          style={styles.input}
          value={name}
          onChangeText={setName}
          maxLength={80}
          accessibilityLabel="Name"
        />

        <Text style={styles.label}>Education stage</Text>
        <View style={styles.chips}>
          {STAGES.map((s) => (
            <TouchableOpacity
              key={s}
              style={[styles.chip, stage === s && styles.chipSelected]}
              onPress={() => setStage(s)}
            >
              <Text style={[styles.chipText, stage === s && styles.chipTextSelected]}>{getStageLabel(s)}</Text>
            </TouchableOpacity>
          ))}
        </View>

        <Text style={styles.label}>Country</Text>
        <Text style={styles.current} testID="selected-country">
          {selectedCountry ? `${selectedCountry.name} (${selectedCountry.code})` : 'Not set'}
        </Text>
        <TextInput
          style={styles.input}
          value={search}
          onChangeText={setSearch}
          placeholder="Search countries"
          placeholderTextColor={Colors.neutral[400]}
          accessibilityLabel="Search countries"
          autoCorrect={false}
        />
        {matches.map((c) => (
          <TouchableOpacity
            key={c.code}
            style={styles.countryRow}
            onPress={() => {
              setCountryCode(c.code);
              setSearch('');
            }}
          >
            <Text style={styles.countryText}>{c.name}</Text>
            {c.code === countryCode ? <Check size={16} color={Colors.primary[600]} strokeWidth={2.5} /> : null}
          </TouchableOpacity>
        ))}
        <Text style={styles.hint}>Used for the national leaderboard and opportunity eligibility.</Text>

        <View style={styles.switchRow}>
          <View style={styles.switchInfo}>
            <Text style={styles.switchLabel}>Show me on leaderboards</Text>
            <Text style={styles.hint}>
              Other students see only your name, country and Scholar Score. Turning this off also removes you from
              competition rankings.
            </Text>
          </View>
          <Switch value={visible} onValueChange={setVisible} accessibilityLabel="Show me on leaderboards" />
        </View>

        {error ? <Text style={styles.error}>{error}</Text> : null}
        <TouchableOpacity style={[styles.saveButton, saving && styles.disabled]} onPress={save} disabled={saving}>
          <Text style={styles.saveText}>{saving ? 'SAVING...' : 'SAVE'}</Text>
        </TouchableOpacity>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.neutral[50] },
  centered: { justifyContent: 'center', alignItems: 'center' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.md,
    paddingTop: Platform.OS === 'web' ? Spacing.lg : Spacing.xl,
    paddingBottom: Spacing.md,
  },
  backButton: { width: 40, height: 40, justifyContent: 'center', alignItems: 'center' },
  headerTitle: { fontFamily: Typography.fontFamilyBold, fontSize: 18, color: Colors.neutral[900] },
  content: { padding: Spacing.md, paddingBottom: Spacing.xxl, width: '100%', maxWidth: 520, alignSelf: 'center' },
  label: {
    fontFamily: Typography.fontFamilySemiBold,
    fontSize: 13,
    color: Colors.neutral[700],
    marginTop: Spacing.md,
    marginBottom: 6,
  },
  input: {
    fontFamily: Typography.fontFamilyRegular,
    fontSize: 15,
    color: Colors.neutral[900],
    borderWidth: 1.5,
    borderColor: Colors.neutral[200],
    borderRadius: Radius.md,
    paddingHorizontal: Spacing.md,
    paddingVertical: 12,
    backgroundColor: Colors.neutral[0],
  },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm },
  chip: {
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: Radius.full,
    borderWidth: 1,
    borderColor: Colors.neutral[200],
    backgroundColor: Colors.neutral[0],
  },
  chipSelected: { borderColor: Colors.primary[500], backgroundColor: Colors.primary[50] },
  chipText: { fontFamily: Typography.fontFamilyMedium, fontSize: 13, color: Colors.neutral[600] },
  chipTextSelected: { color: Colors.primary[700] },
  current: { fontFamily: Typography.fontFamilyMedium, fontSize: 14, color: Colors.neutral[800], marginBottom: 6 },
  countryRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 10,
    paddingHorizontal: Spacing.md,
    backgroundColor: Colors.neutral[0],
    borderBottomWidth: 1,
    borderBottomColor: Colors.neutral[100],
  },
  countryText: { fontFamily: Typography.fontFamilyRegular, fontSize: 14, color: Colors.neutral[800] },
  hint: { fontFamily: Typography.fontFamilyRegular, fontSize: 12, color: Colors.neutral[500], marginTop: 6, lineHeight: 17 },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    marginTop: Spacing.lg,
    backgroundColor: Colors.neutral[0],
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: Colors.neutral[200],
    padding: Spacing.md,
  },
  switchInfo: { flex: 1 },
  switchLabel: { fontFamily: Typography.fontFamilySemiBold, fontSize: 14, color: Colors.neutral[900] },
  error: { fontFamily: Typography.fontFamilyMedium, fontSize: 13, color: Colors.error[600], marginTop: Spacing.md },
  saveButton: {
    marginTop: Spacing.lg,
    backgroundColor: Colors.primary[600],
    borderRadius: Radius.lg,
    paddingVertical: Spacing.md,
    alignItems: 'center',
  },
  saveText: { fontFamily: Typography.fontFamilyBold, fontSize: 14, color: Colors.neutral[0], letterSpacing: 0.5 },
  disabled: { opacity: 0.6 },
});

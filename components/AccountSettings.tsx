import { useState } from 'react';
import { StyleSheet, View, Text, TextInput, TouchableOpacity, Linking, ActivityIndicator } from 'react-native';
import { Colors, Typography, Radius, Spacing } from '@/lib/theme';
import { useAuth } from '@/lib/auth';
import { useSubscription } from '@/lib/subscription/SubscriptionProvider';
import { PRIVACY_URL, TERMS_URL } from '@/lib/legal';
import { userMessage } from '@/lib/errors';

/** Profile: legal links and permanent account deletion. */
export function AccountSettings() {
  const { deleteAccount } = useAuth();
  const { state } = useSubscription();
  const [open, setOpen] = useState(false);
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const onDelete = async () => {
    setBusy(true);
    setError(null);
    try {
      await deleteAccount();
    } catch (e) {
      setError(userMessage(e));
      setBusy(false);
    }
  };

  return (
    <View style={styles.card}>
      <Text style={styles.heading}>Legal</Text>
      <View style={styles.links}>
        {PRIVACY_URL ? (
          <TouchableOpacity onPress={() => Linking.openURL(PRIVACY_URL!)}>
            <Text style={styles.link}>Privacy Policy</Text>
          </TouchableOpacity>
        ) : (
          <Text style={styles.muted} testID="privacy-missing">
            Privacy Policy link not configured
          </Text>
        )}
        {TERMS_URL ? (
          <TouchableOpacity onPress={() => Linking.openURL(TERMS_URL!)}>
            <Text style={styles.link}>Terms of Use</Text>
          </TouchableOpacity>
        ) : (
          <Text style={styles.muted}>Terms of Use link not configured</Text>
        )}
      </View>

      <View style={styles.divider} />
      {!open ? (
        <TouchableOpacity onPress={() => setOpen(true)} accessibilityLabel="Delete account">
          <Text style={styles.danger}>Delete account</Text>
        </TouchableOpacity>
      ) : (
        <View style={styles.deleteBox} testID="delete-account-panel">
          <Text style={styles.deleteTitle}>Delete your SCHOLAR account?</Text>
          <Text style={styles.body}>
            This permanently deletes your profile, study sessions, assessments, Scholar Score, academic record,
            competition entries, achievements, friends, challenges, cart, library access and reviews. It cannot be
            undone. Marketplace order records are kept for accounting without your name or email.
          </Text>
          <Text style={styles.body}>
            Deleting your account does not cancel a SCHOLAR Pro subscription. Cancel it in your
            App Store or Google Play subscription settings first.
          </Text>
          {state.kind === 'pro' && state.details.managementUrl ? (
            <TouchableOpacity onPress={() => Linking.openURL(state.details.managementUrl!)}>
              <Text style={styles.link}>Manage subscription</Text>
            </TouchableOpacity>
          ) : null}
          <Text style={styles.label}>Type DELETE to confirm</Text>
          <TextInput
            style={styles.input}
            value={confirm}
            onChangeText={setConfirm}
            autoCapitalize="characters"
            autoCorrect={false}
            accessibilityLabel="Type DELETE to confirm"
          />
          {error ? <Text style={styles.error}>{error}</Text> : null}
          <View style={styles.row}>
            <TouchableOpacity
              style={[styles.deleteButton, (confirm !== 'DELETE' || busy) && styles.disabled]}
              disabled={confirm !== 'DELETE' || busy}
              onPress={onDelete}
              accessibilityLabel="Delete my account permanently"
            >
              {busy ? <ActivityIndicator color={Colors.neutral[0]} /> : <Text style={styles.deleteButtonText}>DELETE MY ACCOUNT</Text>}
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => {
                setOpen(false);
                setConfirm('');
                setError(null);
              }}
              disabled={busy}
            >
              <Text style={styles.cancel}>Cancel</Text>
            </TouchableOpacity>
          </View>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    marginTop: Spacing.md,
    backgroundColor: Colors.neutral[0],
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: Colors.neutral[200],
    padding: Spacing.md,
  },
  heading: { fontFamily: Typography.fontFamilySemiBold, fontSize: 13, color: Colors.neutral[700], marginBottom: 6 },
  links: { gap: 6 },
  link: { fontFamily: Typography.fontFamilySemiBold, fontSize: 13, color: Colors.primary[600], textDecorationLine: 'underline' },
  muted: { fontFamily: Typography.fontFamilyRegular, fontSize: 12, color: Colors.neutral[500] },
  divider: { height: 1, backgroundColor: Colors.neutral[100], marginVertical: Spacing.md },
  danger: { fontFamily: Typography.fontFamilySemiBold, fontSize: 13, color: Colors.error[600] },
  deleteBox: { gap: 8 },
  deleteTitle: { fontFamily: Typography.fontFamilyBold, fontSize: 15, color: Colors.error[700] },
  body: { fontFamily: Typography.fontFamilyRegular, fontSize: 12, color: Colors.neutral[700], lineHeight: 17 },
  label: { fontFamily: Typography.fontFamilySemiBold, fontSize: 12, color: Colors.neutral[700], marginTop: 4 },
  input: {
    fontFamily: Typography.fontFamilyRegular,
    fontSize: 15,
    color: Colors.neutral[900],
    borderWidth: 1.5,
    borderColor: Colors.neutral[200],
    borderRadius: Radius.md,
    paddingHorizontal: Spacing.md,
    paddingVertical: 10,
  },
  error: { fontFamily: Typography.fontFamilyMedium, fontSize: 13, color: Colors.error[600] },
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.lg },
  deleteButton: { backgroundColor: Colors.error[600], borderRadius: Radius.md, paddingVertical: 10, paddingHorizontal: 14 },
  deleteButtonText: { fontFamily: Typography.fontFamilyBold, fontSize: 12, color: Colors.neutral[0], letterSpacing: 0.5 },
  disabled: { opacity: 0.5 },
  cancel: { fontFamily: Typography.fontFamilySemiBold, fontSize: 13, color: Colors.neutral[600] },
});

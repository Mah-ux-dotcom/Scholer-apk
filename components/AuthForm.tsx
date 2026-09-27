import { useState } from 'react';
import {
  StyleSheet,
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ActivityIndicator,
  KeyboardAvoidingView,
  ScrollView,
  Platform,
} from 'react-native';
import { GraduationCap } from 'lucide-react-native';
import { Colors, Typography, Radius, Spacing } from '@/lib/theme';
import { userMessage } from '@/lib/errors';

export interface AuthField {
  key: string;
  label: string;
  placeholder?: string;
  secure?: boolean;
  keyboard?: 'default' | 'email-address';
  autoComplete?: 'email' | 'password' | 'new-password' | 'name';
}

interface AuthFormProps {
  title: string;
  subtitle: string;
  fields: AuthField[];
  submitLabel: string;
  onSubmit: (values: Record<string, string>) => Promise<void>;
  /** Informational message (e.g. session expired, confirm email). */
  notice?: string | null;
  footer: React.ReactNode;
}

/** Minimal sign-in / sign-up form using the app's existing visual language. */
export function AuthForm({ title, subtitle, fields, submitLabel, onSubmit, notice, footer }: AuthFormProps) {
  const [values, setValues] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const submit = async () => {
    if (submitting) return;
    setError(null);
    setSubmitting(true);
    try {
      await onSubmit(values);
    } catch (e) {
      setError(userMessage(e));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <KeyboardAvoidingView style={styles.container} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <View style={styles.brand}>
          <View style={styles.logo}>
            <GraduationCap size={30} color={Colors.primary[600]} strokeWidth={2} />
          </View>
          <Text style={styles.brandName}>SCHOLAR</Text>
        </View>

        <View style={styles.card}>
          <Text style={styles.title}>{title}</Text>
          <Text style={styles.subtitle}>{subtitle}</Text>

          {notice ? <Text style={styles.notice}>{notice}</Text> : null}

          {fields.map((field) => (
            <View key={field.key} style={styles.field}>
              <Text style={styles.label}>{field.label}</Text>
              <TextInput
                style={styles.input}
                value={values[field.key] ?? ''}
                onChangeText={(text) => setValues((v) => ({ ...v, [field.key]: text }))}
                placeholder={field.placeholder}
                placeholderTextColor={Colors.neutral[400]}
                secureTextEntry={field.secure}
                keyboardType={field.keyboard ?? 'default'}
                autoCapitalize={field.keyboard === 'email-address' || field.secure ? 'none' : 'words'}
                autoCorrect={false}
                autoComplete={field.autoComplete}
                onSubmitEditing={submit}
                accessibilityLabel={field.label}
              />
            </View>
          ))}

          {error ? (
            <Text style={styles.error} accessibilityRole="alert">
              {error}
            </Text>
          ) : null}

          <TouchableOpacity
            style={[styles.button, submitting && styles.buttonDisabled]}
            onPress={submit}
            disabled={submitting}
            activeOpacity={0.85}
          >
            {submitting ? (
              <ActivityIndicator color={Colors.neutral[0]} />
            ) : (
              <Text style={styles.buttonText}>{submitLabel}</Text>
            )}
          </TouchableOpacity>
        </View>

        <View style={styles.footer}>{footer}</View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

export const authLinkStyles = StyleSheet.create({
  text: {
    fontFamily: Typography.fontFamilyRegular,
    fontSize: 14,
    color: Colors.neutral[500],
    textAlign: 'center',
  },
  link: {
    fontFamily: Typography.fontFamilySemiBold,
    color: Colors.primary[600],
  },
});

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.neutral[50],
  },
  content: {
    flexGrow: 1,
    justifyContent: 'center',
    padding: Spacing.md,
    paddingTop: Platform.OS === 'web' ? Spacing.lg : Spacing.xxl,
    width: '100%',
    maxWidth: 440,
    alignSelf: 'center',
  },
  brand: {
    alignItems: 'center',
    marginBottom: Spacing.lg,
  },
  logo: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: Colors.primary[50],
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: Spacing.sm,
  },
  brandName: {
    fontFamily: Typography.fontFamilyBold,
    fontSize: 22,
    color: Colors.neutral[900],
    letterSpacing: 2,
  },
  card: {
    backgroundColor: Colors.neutral[0],
    borderRadius: Radius.xl,
    padding: Spacing.lg,
    borderWidth: 1,
    borderColor: Colors.neutral[200],
  },
  title: {
    fontFamily: Typography.fontFamilyBold,
    fontSize: 20,
    color: Colors.neutral[900],
  },
  subtitle: {
    fontFamily: Typography.fontFamilyRegular,
    fontSize: 14,
    color: Colors.neutral[500],
    marginTop: 4,
    marginBottom: Spacing.md,
  },
  notice: {
    fontFamily: Typography.fontFamilyMedium,
    fontSize: 13,
    color: Colors.primary[700],
    backgroundColor: Colors.primary[50],
    borderRadius: Radius.md,
    padding: Spacing.sm,
    marginBottom: Spacing.md,
  },
  field: {
    marginBottom: Spacing.md,
  },
  label: {
    fontFamily: Typography.fontFamilySemiBold,
    fontSize: 13,
    color: Colors.neutral[700],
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
    backgroundColor: Colors.neutral[50],
  },
  error: {
    fontFamily: Typography.fontFamilyMedium,
    fontSize: 13,
    color: Colors.error[600],
    marginBottom: Spacing.md,
  },
  button: {
    backgroundColor: Colors.primary[600],
    borderRadius: Radius.lg,
    paddingVertical: Spacing.md,
    alignItems: 'center',
  },
  buttonDisabled: {
    opacity: 0.7,
  },
  buttonText: {
    fontFamily: Typography.fontFamilyBold,
    fontSize: 14,
    color: Colors.neutral[0],
    letterSpacing: 0.5,
  },
  footer: {
    marginTop: Spacing.lg,
    alignItems: 'center',
  },
});

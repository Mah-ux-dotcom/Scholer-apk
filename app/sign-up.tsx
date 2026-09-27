import { useState } from 'react';
import { Text } from 'react-native';
import { Link } from 'expo-router';
import { AuthForm, authLinkStyles } from '@/components/AuthForm';
import { useAuth } from '@/lib/auth';

const MIN_PASSWORD_LENGTH = 8;

export default function SignUpScreen() {
  const { signUp } = useAuth();
  const [notice, setNotice] = useState<string | null>(null);

  return (
    <AuthForm
      title="Create your account"
      subtitle="Your study sessions, scores and academic record belong to you."
      notice={notice}
      fields={[
        { key: 'name', label: 'Name', placeholder: 'Your name', autoComplete: 'name' },
        { key: 'email', label: 'Email', placeholder: 'you@example.com', keyboard: 'email-address', autoComplete: 'email' },
        { key: 'password', label: 'Password', placeholder: `At least ${MIN_PASSWORD_LENGTH} characters`, secure: true, autoComplete: 'new-password' },
      ]}
      submitLabel="CREATE ACCOUNT"
      onSubmit={async ({ name = '', email = '', password = '' }) => {
        if (!name.trim()) throw new Error('Enter your name.');
        if (!email.trim()) throw new Error('Enter your email.');
        if (password.length < MIN_PASSWORD_LENGTH) {
          throw new Error(`Use a password of at least ${MIN_PASSWORD_LENGTH} characters.`);
        }
        const { needsConfirmation } = await signUp(email, password, name);
        if (needsConfirmation) {
          setNotice('Check your email to confirm your account, then sign in.');
        }
      }}
      footer={
        <Text style={authLinkStyles.text}>
          Already have an account?{' '}
          <Link href="/sign-in" replace style={authLinkStyles.link}>
            Sign in
          </Link>
        </Text>
      }
    />
  );
}

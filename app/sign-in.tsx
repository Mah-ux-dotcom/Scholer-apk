import { Text } from 'react-native';
import { Link } from 'expo-router';
import { AuthForm, authLinkStyles } from '@/components/AuthForm';
import { useAuth } from '@/lib/auth';

export default function SignInScreen() {
  const { signIn, notice } = useAuth();

  return (
    <AuthForm
      title="Welcome back"
      subtitle="Sign in to continue your academic journey."
      notice={notice}
      fields={[
        { key: 'email', label: 'Email', placeholder: 'you@example.com', keyboard: 'email-address', autoComplete: 'email' },
        { key: 'password', label: 'Password', secure: true, autoComplete: 'password' },
      ]}
      submitLabel="SIGN IN"
      onSubmit={async ({ email = '', password = '' }) => {
        if (!email.trim() || !password) throw new Error('Enter your email and password.');
        await signIn(email, password);
      }}
      footer={
        <Text style={authLinkStyles.text}>
          New to SCHOLAR?{' '}
          <Link href="/sign-up" replace style={authLinkStyles.link}>
            Create an account
          </Link>
        </Text>
      }
    />
  );
}

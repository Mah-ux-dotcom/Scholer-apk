import { useEffect } from 'react';
import { Stack, type ErrorBoundaryProps } from 'expo-router';
import { View, Text, TouchableOpacity } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { useFonts } from 'expo-font';
import {
  Inter_400Regular,
  Inter_500Medium,
  Inter_600SemiBold,
  Inter_700Bold,
} from '@expo-google-fonts/inter';
import * as SplashScreen from 'expo-splash-screen';
import { useFrameworkReady } from '@/hooks/useFrameworkReady';
import { AuthProvider, useAuth } from '@/lib/auth';
import { SubscriptionProvider } from '@/lib/subscription/SubscriptionProvider';

SplashScreen.preventAutoHideAsync();

/**
 * Shown instead of a blank screen if a screen crashes while rendering. The
 * error details are never displayed to students.
 */
export function ErrorBoundary({ retry }: ErrorBoundaryProps) {
  return (
    <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', padding: 24, backgroundColor: '#f8fafc' }}>
      <Text style={{ fontSize: 18, fontWeight: '700', color: '#0f172a', marginBottom: 8 }}>Something went wrong</Text>
      <Text style={{ fontSize: 14, color: '#475569', textAlign: 'center', marginBottom: 20 }}>
        Your data is safe. Please try again.
      </Text>
      <TouchableOpacity
        onPress={retry}
        style={{ backgroundColor: '#2563eb', borderRadius: 12, paddingVertical: 12, paddingHorizontal: 24 }}
        accessibilityLabel="Try again"
      >
        <Text style={{ color: '#ffffff', fontWeight: '700' }}>TRY AGAIN</Text>
      </TouchableOpacity>
    </View>
  );
}

export default function RootLayout() {
  useFrameworkReady();

  const [fontsLoaded, fontError] = useFonts({
    'Inter-Regular': Inter_400Regular,
    'Inter-Medium': Inter_500Medium,
    'Inter-SemiBold': Inter_600SemiBold,
    'Inter-Bold': Inter_700Bold,
  });

  if (!fontsLoaded && !fontError) {
    return null;
  }

  return (
    <AuthProvider>
      <SubscriptionProvider>
        <RootNavigator />
        <StatusBar style="dark" />
      </SubscriptionProvider>
    </AuthProvider>
  );
}

function RootNavigator() {
  const { session, initializing } = useAuth();

  // Keep the splash screen up while the stored session is being restored.
  useEffect(() => {
    if (!initializing) SplashScreen.hideAsync();
  }, [initializing]);

  if (initializing) return null;

  const signedIn = !!session;
  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Protected guard={signedIn}>
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="session" options={{ gestureEnabled: false }} />
        <Stack.Screen name="assessment" options={{ gestureEnabled: false }} />
        <Stack.Screen name="results" />
        <Stack.Screen name="pro" />
        <Stack.Screen name="round" options={{ gestureEnabled: false }} />
        <Stack.Screen name="edit-profile" />
        <Stack.Screen name="insights" />
        <Stack.Screen name="resource/[id]" />
        <Stack.Screen name="cart" />
        <Stack.Screen name="orders" />
        <Stack.Screen name="library" />
      </Stack.Protected>
      <Stack.Protected guard={!signedIn}>
        <Stack.Screen name="sign-in" />
        <Stack.Screen name="sign-up" />
      </Stack.Protected>
      <Stack.Screen name="+not-found" />
    </Stack>
  );
}

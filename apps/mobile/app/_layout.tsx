import { useEffect } from 'react';
import { View, ActivityIndicator, StyleSheet } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { Stack } from 'expo-router';
import { useAuthStore } from '../src/store/auth.store';
import { colors } from '../src/constants/theme';
import { AppLoader } from '../src/components/common/AppLoader';
import { ErrorPopup } from '../src/components/common/ErrorPopup';
import { usePushNotifications } from '../src/hooks/usePushNotifications';
import { useAppUpdateCheck } from '../src/hooks/useAppUpdateCheck';

const styles = StyleSheet.create({
  loading: {
    flex: 1,
    backgroundColor: colors.background,
    alignItems: 'center',
    justifyContent: 'center',
  },
});

/**
 * Replaces expo-router's default error UI (the blue retry icon).
 * Must accept { error, retry } props per expo-router v5 contract.
 */
export function ErrorBoundary({ retry }: { error: Error; retry: () => void }) {
  return (
    <View style={styles.loading}>
      <ActivityIndicator size="large" color={colors.primary} />
    </View>
  );
}

export default function RootLayout() {
  const initialize = useAuthStore((s) => s.initialize);
  const status = useAuthStore((s) => s.status);
  const user = useAuthStore((s) => s.user);

  useEffect(() => {
    initialize();
  }, [initialize]);

  // Register this device for push once signed in (safely no-ops without creds).
  usePushNotifications(user?.id ?? null);

  // Prompt to update when a newer app version is published (safely no-ops on
  // failure; Android-only).
  useAppUpdateCheck();

  // The Stack must always render (expo-router layouts can only return a
  // navigator or null), so the startup loader sits on top as an overlay
  // and fades itself out once auth has initialised.
  return (
    <SafeAreaProvider>
      <View style={{ flex: 1 }}>
        <Stack screenOptions={{ headerShown: false }}>
          <Stack.Screen name="(auth)" options={{ headerShown: false }} />
          <Stack.Screen name="(admin)" options={{ headerShown: false }} />
          <Stack.Screen name="(company)" options={{ headerShown: false }} />
          <Stack.Screen name="(people)" options={{ headerShown: false }} />
          <Stack.Screen name="(host)" options={{ headerShown: false }} />
          <Stack.Screen name="(ambassador)" options={{ headerShown: false }} />
          <Stack.Screen name="(shared)" options={{ headerShown: false }} />
          <Stack.Screen name="campus-cartel-apply" options={{ headerShown: false }} />
          <Stack.Screen name="unfiltered-feature" options={{ headerShown: false }} />
        </Stack>
        <ErrorPopup />
        <AppLoader visible={status === 'loading'} />
      </View>
    </SafeAreaProvider>
  );
}

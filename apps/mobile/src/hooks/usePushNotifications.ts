import { useEffect, useRef } from 'react';
import { Platform } from 'react-native';
import Constants from 'expo-constants';
import { createApiClient } from '@upshot/api-client';

/**
 * Registers this device's Expo push token for the signed-in user.
 *
 * Fully defensive: if expo-notifications isn't in the build yet, or push
 * credentials (Apple APNs / Firebase FCM) aren't configured, every call is
 * swallowed — the app keeps working, email + in-app notifications are
 * unaffected. Once credentials are added in EAS, this starts delivering device
 * pushes with no further code changes.
 *
 * Call once from the root layout with the current user id (or null when signed
 * out). Re-registers whenever the user changes.
 */
const api = createApiClient();

export function usePushNotifications(userId: string | null | undefined) {
  const registeredFor = useRef<string | null>(null);

  useEffect(() => {
    if (!userId || registeredFor.current === userId) return;

    let cancelled = false;
    (async () => {
      try {
        // Loaded lazily so a build without the native module can't crash at import.
        // @ts-ignore optional native module — resolved after `yarn install` + native build
        const Notifications = await import('expo-notifications');
        // @ts-ignore optional native module — resolved after `yarn install` + native build
        const Device = await import('expo-device');

        if (!Device.isDevice) return; // Simulators/emulators can't get a token.

        Notifications.setNotificationHandler({
          handleNotification: async () => ({
            shouldShowBanner: true,
            shouldShowList: true,
            shouldPlaySound: true,
            shouldSetBadge: false,
          }),
        });

        if (Platform.OS === 'android') {
          await Notifications.setNotificationChannelAsync('default', {
            name: 'Default',
            importance: Notifications.AndroidImportance.DEFAULT,
          });
        }

        const existing = await Notifications.getPermissionsAsync();
        let status = existing.status;
        if (status !== 'granted') {
          const req = await Notifications.requestPermissionsAsync();
          status = req.status;
        }
        if (status !== 'granted') return;

        const projectId =
          (Constants.expoConfig?.extra as any)?.eas?.projectId ??
          (Constants as any).easConfig?.projectId;

        const tokenRes = await Notifications.getExpoPushTokenAsync(
          projectId ? { projectId } : undefined,
        );
        const token = tokenRes.data;
        if (cancelled || !token) return;

        await api.notifications.registerPushToken(token, Platform.OS);
        registeredFor.current = userId;
      } catch {
        // Module missing / no credentials / permission denied — ignore silently.
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [userId]);
}

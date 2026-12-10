import { useEffect, useRef } from 'react';
import { Platform, Alert, Linking, AppState } from 'react-native';
import * as Application from 'expo-application';
import { getSupabaseClient } from '@upshot/api-client';

/**
 * On launch — and every time the app returns to the foreground — checks whether
 * a newer app version is available and, if so, prompts the user to update on the
 * Play Store.
 *
 * The "latest version" and whether the update is mandatory live in the
 * `app_release` table (a single row), so they can be changed each release
 * WITHOUT shipping new app code:
 *   - latest_version_code → the newest build's Android versionCode
 *   - force_update = true (or min_version_code raised above the installed build)
 *     → the prompt has no "Later" button, cannot be dismissed, and reappears on
 *     every foreground until the user updates.
 *
 * Fully defensive: any failure (table missing, offline, native module absent) is
 * swallowed so the version check can never block or crash app launch.
 *
 * Note: this can only prompt users already running a build that CONTAINS this
 * check — the first version to ship it cannot prompt the versions before it, so
 * those users must be asked to update once, manually.
 */
export function useAppUpdateCheck() {
  const promptOpen = useRef(false);

  useEffect(() => {
    // Android-only for now; iOS uses a separate App Store flow.
    if (Platform.OS !== 'android') return;
    let cancelled = false;

    const check = async () => {
      if (cancelled || promptOpen.current) return;
      try {
        const installed = Number(Application.nativeBuildVersion ?? '0'); // Android versionCode
        if (!installed) return;

        const supabase = getSupabaseClient();
        const { data, error } = await supabase
          .from('app_release')
          .select(
            'latest_version_code, min_version_code, android_store_url, update_title, update_message, force_update',
          )
          .eq('id', 1)
          .single();

        if (cancelled || error || !data) return;
        if (installed >= data.latest_version_code) return; // already up to date

        const forced = data.force_update === true || installed < (data.min_version_code ?? 0);
        const storeUrl: string = data.android_store_url;
        const openStore = () => {
          promptOpen.current = false;
          Linking.openURL(storeUrl).catch(() => {});
        };

        promptOpen.current = true;
        Alert.alert(
          data.update_title || 'Update required',
          data.update_message ||
            'A new version of Upshot is available. Please update to continue using the app.',
          forced
            ? [{ text: 'Update now', onPress: openStore }]
            : [
                { text: 'Later', style: 'cancel', onPress: () => { promptOpen.current = false; } },
                { text: 'Update now', onPress: openStore },
              ],
          { cancelable: !forced, onDismiss: () => { promptOpen.current = false; } },
        );
      } catch {
        /* never block app launch on a version check */
      }
    };

    check();
    // Re-check whenever the app comes back to the foreground, so a mandatory
    // update keeps prompting until the user actually updates.
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') check();
    });

    return () => {
      cancelled = true;
      sub.remove();
    };
  }, []);
}

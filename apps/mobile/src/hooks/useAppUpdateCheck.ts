import { useEffect, useRef } from 'react';
import { Platform, Alert, Linking } from 'react-native';
import * as Application from 'expo-application';
import { getSupabaseClient } from '@upshot/api-client';

/**
 * On launch, checks whether a newer app version is available and, if so, prompts
 * the user to update on the Play Store.
 *
 * The "latest version" lives in the `app_release` table (a single row), so it
 * can be bumped each release WITHOUT shipping new app code — update that row's
 * `latest_version_code` to the new build's Android versionCode and every
 * already-installed app that contains this check will start prompting.
 *
 * Fully defensive: any failure (table missing, offline, native module absent)
 * is swallowed so the version check can never block or crash app launch.
 *
 * Note: this can only prompt users who are already running a build that
 * CONTAINS this check — the first version to ship it cannot prompt the versions
 * released before it. Those users must be asked to update once, manually.
 */
export function useAppUpdateCheck() {
  const shown = useRef(false);

  useEffect(() => {
    // Android-only for now; iOS uses a separate App Store flow.
    if (Platform.OS !== 'android' || shown.current) return;
    let cancelled = false;

    (async () => {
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
          Linking.openURL(storeUrl).catch(() => {});
        };

        shown.current = true;
        Alert.alert(
          data.update_title || 'Update available',
          data.update_message ||
            'A new version of Upshot is available. Please update for the latest features and fixes.',
          forced
            ? [{ text: 'Update now', onPress: openStore }]
            : [
                { text: 'Later', style: 'cancel' },
                { text: 'Update now', onPress: openStore },
              ],
          { cancelable: !forced },
        );
      } catch {
        /* never block app launch on a version check */
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);
}

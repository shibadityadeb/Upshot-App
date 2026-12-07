import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  RefreshControl,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { createApiClient } from '@upshot/api-client';
import type { Notification } from '@upshot/types';
import { colors, Font, FontSize, Gap, radius, useResponsive } from '../../src/constants/theme';
import { EmptyState } from '../../src/components/common';
import { useAuthStore } from '../../src/store/auth.store';

const api = createApiClient();

// Icon per notification type.
const TYPE_ICON: Record<string, string> = {
  welcome: 'sparkles-outline',
  event_status: 'calendar-outline',
  event_application: 'document-text-outline',
  campus_cartel: 'people-outline',
  task: 'checkbox-outline',
  redemption: 'gift-outline',
  redemption_admin: 'gift-outline',
  coins: 'ellipse-outline',
};

function timeAgo(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  const m = Math.floor(diff / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.floor(h / 24);
  if (d < 7) return `${d}d ago`;
  return new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
}

export default function PeopleNotifications() {
  const router = useRouter();
  const user = useAuthStore((s) => s.user);
  const insets = useSafeAreaInsets();
  const r = useResponsive();
  const columnStyle = { width: '100%' as const, maxWidth: r.contentWidth, alignSelf: 'center' as const };

  const [items, setItems] = useState<Notification[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    if (!user) return;
    const res = await api.notifications.getMyNotifications(60);
    if (res.data) setItems(res.data);
  }, [user]);

  useEffect(() => {
    setLoading(true);
    load().finally(() => setLoading(false));
  }, [load]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  }, [load]);

  const markAll = useCallback(async () => {
    await api.notifications.markAllRead();
    setItems((prev) => prev.map((n) => ({ ...n, is_read: true })));
  }, []);

  const onPressItem = useCallback(
    async (n: Notification) => {
      if (!n.is_read) {
        await api.notifications.markRead(n.id);
        setItems((prev) => prev.map((x) => (x.id === n.id ? { ...x, is_read: true } : x)));
      }
      // Light routing by type.
      if (n.type === 'event_status' || n.type === 'event_application') router.push('/(people)/applications' as any);
      else if (n.type === 'redemption') router.push('/(people)/rewards' as any);
      else if (n.type === 'campus_cartel') router.push('/(people)/campus-cartel' as any);
    },
    [router],
  );

  if (loading) {
    return (
      <View style={styles.centered}>
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }

  return (
    <View style={styles.safeArea}>
      <View style={[styles.header, { paddingTop: insets.top + 12 }]}>
        <View style={[columnStyle, styles.headerRow]}>
          <Text style={styles.headerTitle}>Notifications</Text>
          {items.some((n) => !n.is_read) && (
            <TouchableOpacity onPress={markAll} activeOpacity={0.7}>
              <Text style={styles.markAll}>Mark all read</Text>
            </TouchableOpacity>
          )}
        </View>
      </View>

      <FlatList
        data={items}
        keyExtractor={(n) => n.id}
        contentContainerStyle={[styles.listContent, columnStyle, items.length === 0 && styles.listEmpty]}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.primary} />}
        ListEmptyComponent={
          <EmptyState icon="🔔" title="No notifications yet" subtitle="Updates about events, tasks and rewards will show up here." />
        }
        renderItem={({ item }) => (
          <TouchableOpacity
            style={[styles.row, !item.is_read && styles.rowUnread]}
            onPress={() => onPressItem(item)}
            activeOpacity={0.7}
          >
            <View style={styles.iconWrap}>
              <Ionicons name={(TYPE_ICON[item.type] ?? 'notifications-outline') as any} size={20} color={colors.primary} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.rowTitle}>{item.title}</Text>
              <Text style={styles.rowBody}>{item.body}</Text>
              <Text style={styles.rowTime}>{timeAgo(item.created_at)}</Text>
            </View>
            {!item.is_read && <View style={styles.dot} />}
          </TouchableOpacity>
        )}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: colors.background },
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.background },
  header: {
    backgroundColor: colors.primary,
    paddingHorizontal: Gap.base,
    paddingBottom: Gap.base,
    borderBottomLeftRadius: 24,
    borderBottomRightRadius: 24,
  },
  headerRow: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between' },
  headerTitle: { fontSize: FontSize.display, fontWeight: Font.black, color: colors.ink, letterSpacing: -0.7 },
  markAll: { fontSize: FontSize.small, fontWeight: Font.semibold, color: colors.ink, paddingBottom: 4 },
  listContent: { paddingHorizontal: Gap.base, paddingTop: Gap.base, paddingBottom: 120 },
  listEmpty: { flexGrow: 1, justifyContent: 'center' },
  row: {
    flexDirection: 'row',
    gap: Gap.md,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: Gap.md,
    marginBottom: Gap.sm,
    alignItems: 'flex-start',
  },
  rowUnread: { backgroundColor: colors.primary + '0C', borderColor: colors.primary + '44' },
  iconWrap: {
    width: 40, height: 40, borderRadius: 20,
    backgroundColor: colors.primary + '1A', alignItems: 'center', justifyContent: 'center',
  },
  rowTitle: { fontSize: FontSize.body, fontWeight: Font.bold, color: colors.text },
  rowBody: { fontSize: FontSize.small, color: colors.textSecondary, marginTop: 2, lineHeight: 19 },
  rowTime: { fontSize: FontSize.xs, color: colors.textSecondary, marginTop: 6 },
  dot: { width: 9, height: 9, borderRadius: 5, backgroundColor: colors.primary, marginTop: 4 },
});

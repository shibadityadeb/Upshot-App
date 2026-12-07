import React, { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Image,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter, useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { createApiClient } from '@upshot/api-client';
import type { RewardRedemptionWithUser, RedemptionStatus } from '@upshot/types';
import { colors, Font, FontSize, Gap, radius, shadow, useResponsive } from '../../src/constants/theme';
import { EmptyState } from '../../src/components/common';

const api = createApiClient();
const HERO_LIQUID = require('../../assets/hero-liquid.png');

const FILTERS: { key: RedemptionStatus | 'all'; label: string }[] = [
  { key: 'pending', label: 'Pending' },
  { key: 'fulfilled', label: 'Fulfilled' },
  { key: 'all', label: 'All' },
];

const STATUS_META: Record<string, { label: string; color: string }> = {
  pending: { label: 'Pending', color: '#B45309' },
  fulfilled: { label: 'Fulfilled', color: '#15803D' },
  rejected: { label: 'Refunded', color: '#9AA09A' },
  cancelled: { label: 'Cancelled', color: '#9AA09A' },
};

export default function AdminRedemptions() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const r = useResponsive();
  const columnStyle = { width: '100%' as const, maxWidth: r.contentWidth, alignSelf: 'center' as const };

  const [filter, setFilter] = useState<RedemptionStatus | 'all'>('pending');
  const [items, setItems] = useState<RewardRedemptionWithUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await api.rewards.getAllRedemptions(filter === 'all' ? undefined : filter);
    if (res.data) setItems(res.data);
    setLoading(false);
  }, [filter]);

  useFocusEffect(
    useCallback(() => {
      setLoading(true);
      load();
    }, [load]),
  );

  const act = useCallback(
    (id: string, status: RedemptionStatus, title: string) => {
      const verb = status === 'fulfilled' ? 'Mark fulfilled' : 'Reject & refund';
      Alert.alert(verb, `${verb} for "${title}"?`, [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Confirm',
          style: status === 'rejected' ? 'destructive' : 'default',
          onPress: async () => {
            setBusyId(id);
            try {
              const res = await api.rewards.setRedemptionStatus(id, status);
              if (res.error) Alert.alert('Could not update', res.error.message);
              await load();
            } finally {
              setBusyId(null);
            }
          },
        },
      ]);
    },
    [load],
  );

  return (
    <View style={styles.container}>
      <View style={[styles.header, { paddingTop: insets.top + 12 }]}>
        <Image source={HERO_LIQUID} style={styles.headerBg} resizeMode="cover" />
        <View style={[columnStyle, styles.headerRow]}>
          <TouchableOpacity style={styles.backBtn} onPress={() => router.back()} activeOpacity={0.8}>
            <Ionicons name="arrow-back" size={18} color={colors.ink} />
          </TouchableOpacity>
          <View style={{ flex: 1 }}>
            <Text style={styles.headerTitle}>Redemptions</Text>
            <Text style={styles.headerSubtitle}>Verify and fulfil reward claims</Text>
          </View>
        </View>
        <View style={[columnStyle, styles.filterRow]}>
          {FILTERS.map((f) => (
            <TouchableOpacity
              key={f.key}
              style={[styles.filterChip, filter === f.key && styles.filterChipActive]}
              onPress={() => setFilter(f.key)}
              activeOpacity={0.8}
            >
              <Text style={[styles.filterText, filter === f.key && styles.filterTextActive]}>{f.label}</Text>
            </TouchableOpacity>
          ))}
        </View>
      </View>

      {loading ? (
        <View style={styles.centered}>
          <ActivityIndicator size="large" color={colors.primary} />
        </View>
      ) : (
        <FlatList
          data={items}
          keyExtractor={(x) => x.id}
          contentContainerStyle={[styles.listContent, columnStyle]}
          showsVerticalScrollIndicator={false}
          ListEmptyComponent={
            <EmptyState iconName="gift-outline" title="Nothing here" subtitle="Reward redemptions will appear here for you to fulfil." />
          }
          renderItem={({ item }) => {
            const meta = STATUS_META[item.status] ?? STATUS_META.pending;
            return (
              <View style={styles.card}>
                <View style={styles.cardTop}>
                  <Text style={styles.rewardTitle} numberOfLines={1}>{item.reward_title}</Text>
                  <View style={[styles.statusPill, { backgroundColor: meta.color + '18' }]}>
                    <Text style={[styles.statusText, { color: meta.color }]}>{meta.label}</Text>
                  </View>
                </View>
                <Text style={styles.coins}>{item.coins_spent} coins</Text>

                {/* Contact info so admin can deliver the reward */}
                <View style={styles.personBox}>
                  <Text style={styles.personName}>{item.user?.full_name || 'Unknown user'}</Text>
                  {!!item.user?.email && (
                    <View style={styles.contactRow}>
                      <Ionicons name="mail-outline" size={13} color={colors.textSecondary} />
                      <Text style={styles.contactText}>{item.user.email}</Text>
                    </View>
                  )}
                  <Text style={styles.dateText}>
                    {new Date(item.created_at).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}
                  </Text>
                </View>

                {item.status === 'pending' && (
                  <View style={styles.actions}>
                    <TouchableOpacity
                      style={[styles.fulfilBtn, busyId === item.id && { opacity: 0.6 }]}
                      disabled={busyId === item.id}
                      onPress={() => act(item.id, 'fulfilled', item.reward_title)}
                      activeOpacity={0.85}
                    >
                      <Ionicons name="checkmark" size={15} color="#fff" />
                      <Text style={styles.fulfilText}>Mark fulfilled</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[styles.rejectBtn, busyId === item.id && { opacity: 0.6 }]}
                      disabled={busyId === item.id}
                      onPress={() => act(item.id, 'rejected', item.reward_title)}
                      activeOpacity={0.85}
                    >
                      <Text style={styles.rejectText}>Reject</Text>
                    </TouchableOpacity>
                  </View>
                )}
              </View>
            );
          }}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.background },
  header: {
    backgroundColor: colors.primary,
    paddingHorizontal: Gap.base,
    paddingBottom: Gap.base,
    borderBottomLeftRadius: 30,
    borderBottomRightRadius: 30,
    overflow: 'hidden',
  },
  headerBg: { ...StyleSheet.absoluteFillObject, width: undefined, height: undefined },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: Gap.sm },
  backBtn: {
    width: 40, height: 40, borderRadius: 20,
    backgroundColor: 'rgba(255,255,255,0.6)', alignItems: 'center', justifyContent: 'center',
  },
  headerTitle: { fontSize: FontSize.display, fontWeight: Font.black, color: colors.ink, letterSpacing: -0.7 },
  headerSubtitle: { fontSize: FontSize.small, color: '#2c3326', marginTop: 2, fontWeight: Font.semibold },
  filterRow: { flexDirection: 'row', gap: Gap.sm, marginTop: Gap.md },
  filterChip: {
    paddingHorizontal: 14, paddingVertical: 7, borderRadius: radius.full,
    backgroundColor: 'rgba(14,14,14,0.08)',
  },
  filterChipActive: { backgroundColor: colors.ink },
  filterText: { fontSize: FontSize.small, fontWeight: Font.bold, color: colors.ink },
  filterTextActive: { color: '#fff' },
  listContent: { padding: Gap.base, paddingBottom: 100, gap: Gap.base, flexGrow: 1 },
  card: {
    backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border,
    borderRadius: radius.xxl, padding: Gap.base, ...shadow.sm,
  },
  cardTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: Gap.sm },
  rewardTitle: { flex: 1, fontSize: FontSize.h3, fontWeight: Font.black, color: colors.ink },
  statusPill: { borderRadius: radius.full, paddingHorizontal: 10, paddingVertical: 4 },
  statusText: { fontSize: FontSize.xs, fontWeight: Font.bold },
  coins: { fontSize: FontSize.small, color: colors.textSecondary, marginTop: 2 },
  personBox: {
    marginTop: Gap.md, padding: Gap.md, borderRadius: radius.lg,
    backgroundColor: colors.surfaceAlt,
  },
  personName: { fontSize: FontSize.body, fontWeight: Font.bold, color: colors.text },
  contactRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 4 },
  contactText: { fontSize: FontSize.small, color: colors.textSecondary },
  dateText: { fontSize: FontSize.xs, color: colors.textSecondary, marginTop: 6 },
  actions: { flexDirection: 'row', gap: Gap.sm, marginTop: Gap.md },
  fulfilBtn: {
    flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6,
    height: 44, borderRadius: radius.full, backgroundColor: colors.success ?? '#15803D',
  },
  fulfilText: { fontSize: FontSize.small, fontWeight: Font.black, color: '#fff' },
  rejectBtn: {
    paddingHorizontal: 18, height: 44, borderRadius: radius.full,
    alignItems: 'center', justifyContent: 'center',
    backgroundColor: colors.error + '14', borderWidth: 1, borderColor: colors.error + '33',
  },
  rejectText: { fontSize: FontSize.small, fontWeight: Font.bold, color: colors.error },
});

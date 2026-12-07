import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { createApiClient } from '@upshot/api-client';
import type { Reward, RewardRedemption, WalletBalance } from '@upshot/types';
import { colors, Font, FontSize, Gap, radius, shadow, useResponsive } from '../../src/constants/theme';
import { Button, Card, EmptyState } from '../../src/components/common';
import { useAuthStore } from '../../src/store/auth.store';
import { showError } from '../../src/store/error.store';

const api = createApiClient();
const COIN_GOLD = '#E3A017';

const STATUS_META: Record<string, { label: string; color: string }> = {
  pending: { label: 'Pending', color: '#B45309' },
  fulfilled: { label: 'Fulfilled', color: '#15803D' },
  rejected: { label: 'Refunded', color: '#9AA09A' },
  cancelled: { label: 'Cancelled', color: '#9AA09A' },
};

export default function PeopleRewards() {
  const router = useRouter();
  const user = useAuthStore((s) => s.user);
  const insets = useSafeAreaInsets();
  const r = useResponsive();
  const columnStyle = { width: '100%' as const, maxWidth: r.contentWidth, alignSelf: 'center' as const };

  const [rewards, setRewards] = useState<Reward[]>([]);
  const [redemptions, setRedemptions] = useState<RewardRedemption[]>([]);
  const [balance, setBalance] = useState<WalletBalance | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [redeemingId, setRedeemingId] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!user) return;
    const [rewardsRes, redRes, balRes] = await Promise.all([
      api.rewards.getActiveRewards(),
      api.rewards.getMyRedemptions(),
      api.coins.getWalletBalance(user.id),
    ]);
    if (rewardsRes.data) setRewards(rewardsRes.data);
    if (redRes.data) setRedemptions(redRes.data);
    if (balRes.data) setBalance(balRes.data);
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

  const confirmRedeem = useCallback(
    (reward: Reward) => {
      const bal = balance?.current_balance ?? 0;
      if (bal < reward.coin_cost) {
        Alert.alert('Not enough coins', `You need ${reward.coin_cost} coins but have ${bal}. Earn more by joining events and completing tasks.`);
        return;
      }
      Alert.alert(
        'Redeem reward',
        `Redeem "${reward.title}" for ${reward.coin_cost} coins? Our team will reach out to arrange it.`,
        [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Redeem',
            onPress: async () => {
              setRedeemingId(reward.id);
              try {
                const res = await api.rewards.redeem(reward.id);
                if (res.error) {
                  showError(res.error);
                } else {
                  Alert.alert('Requested 🎉', 'Your redemption is in. We’ll be in touch to deliver your reward.');
                  await load();
                }
              } finally {
                setRedeemingId(null);
              }
            },
          },
        ],
      );
    },
    [balance, load],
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
        <View style={columnStyle}>
          <Text style={styles.headerTitle}>Rewards</Text>
          <View style={styles.balancePill}>
            <Ionicons name="ellipse" size={14} color={COIN_GOLD} />
            <Text style={styles.balanceText}>{balance?.current_balance ?? 0} coins</Text>
          </View>
        </View>
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[styles.scrollContent, columnStyle]}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.primary} />}
      >
        <Text style={styles.sectionTitle}>Available rewards</Text>
        {rewards.length === 0 ? (
          <EmptyState
            icon="🎁"
            title="Rewards coming soon"
            subtitle="New rewards are on the way. Keep earning coins so you’re ready to redeem."
          />
        ) : (
          rewards.map((reward) => {
            const affordable = (balance?.current_balance ?? 0) >= reward.coin_cost;
            return (
              <Card key={reward.id} style={styles.rewardCard}>
                {reward.image_url ? (
                  <Image source={{ uri: reward.image_url }} style={styles.rewardImage} resizeMode="cover" />
                ) : (
                  <View style={[styles.rewardImage, styles.rewardImagePlaceholder]}>
                    <Text style={{ fontSize: 34 }}>🎁</Text>
                  </View>
                )}
                <View style={styles.rewardBody}>
                  <Text style={styles.rewardTitle}>{reward.title}</Text>
                  {!!reward.description && <Text style={styles.rewardDesc}>{reward.description}</Text>}
                  <View style={styles.rewardFooter}>
                    <View style={styles.costPill}>
                      <Ionicons name="ellipse" size={12} color={COIN_GOLD} />
                      <Text style={styles.costText}>{reward.coin_cost}</Text>
                    </View>
                    <Button
                      title={redeemingId === reward.id ? 'Redeeming…' : 'Redeem'}
                      size="sm"
                      variant={affordable ? 'primary' : 'outline'}
                      disabled={!affordable || redeemingId === reward.id}
                      loading={redeemingId === reward.id}
                      onPress={() => confirmRedeem(reward)}
                    />
                  </View>
                </View>
              </Card>
            );
          })
        )}

        {redemptions.length > 0 && (
          <>
            <Text style={[styles.sectionTitle, { marginTop: Gap.xl }]}>My redemptions</Text>
            {redemptions.map((rd) => {
              const meta = STATUS_META[rd.status] ?? STATUS_META.pending;
              return (
                <View key={rd.id} style={styles.redemptionRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.redemptionTitle}>{rd.reward_title}</Text>
                    <Text style={styles.redemptionMeta}>
                      {rd.coins_spent} coins · {new Date(rd.created_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}
                    </Text>
                  </View>
                  <View style={[styles.statusPill, { backgroundColor: meta.color + '18' }]}>
                    <Text style={[styles.statusText, { color: meta.color }]}>{meta.label}</Text>
                  </View>
                </View>
              );
            })}
          </>
        )}
      </ScrollView>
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
  headerTitle: { fontSize: FontSize.display, fontWeight: Font.black, color: colors.ink, letterSpacing: -0.7 },
  balancePill: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 6,
    marginTop: Gap.sm,
    backgroundColor: 'rgba(14,14,14,0.08)',
    borderRadius: radius.full,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  balanceText: { fontSize: FontSize.small, fontWeight: Font.bold, color: colors.ink },
  scrollContent: { paddingHorizontal: Gap.base, paddingTop: Gap.base, paddingBottom: 120 },
  sectionTitle: { fontSize: FontSize.h3, fontWeight: Font.bold, color: colors.text, marginBottom: Gap.md },
  rewardCard: { marginBottom: Gap.md, padding: 0, overflow: 'hidden', borderRadius: radius.xxl, ...shadow.sm },
  rewardImage: { width: '100%', height: 140 },
  rewardImagePlaceholder: { alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primary + '22' },
  rewardBody: { padding: Gap.base },
  rewardTitle: { fontSize: FontSize.h3, fontWeight: Font.bold, color: colors.text },
  rewardDesc: { fontSize: FontSize.small, color: colors.textSecondary, marginTop: 4, lineHeight: 19 },
  rewardFooter: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: Gap.md },
  costPill: {
    flexDirection: 'row', alignItems: 'center', gap: 6,
    backgroundColor: COIN_GOLD + '18', borderRadius: radius.full, paddingHorizontal: 12, paddingVertical: 6,
  },
  costText: { fontSize: FontSize.body, fontWeight: Font.bold, color: '#92400E' },
  redemptionRow: {
    flexDirection: 'row', alignItems: 'center', gap: Gap.md,
    backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border,
    padding: Gap.md, marginBottom: Gap.sm,
  },
  redemptionTitle: { fontSize: FontSize.body, fontWeight: Font.semibold, color: colors.text },
  redemptionMeta: { fontSize: FontSize.xs, color: colors.textSecondary, marginTop: 2 },
  statusPill: { borderRadius: radius.full, paddingHorizontal: 10, paddingVertical: 4 },
  statusText: { fontSize: FontSize.xs, fontWeight: Font.bold },
});

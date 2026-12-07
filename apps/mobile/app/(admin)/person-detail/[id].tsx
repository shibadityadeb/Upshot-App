import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { createApiClient } from '@upshot/api-client';
import type { Ambassador, WalletBalance } from '@upshot/types';
import { colors, Font, FontSize, Gap, radius, shadow, useResponsive } from '../../../src/constants/theme';
import {
  AvatarCircle,
  Button,
  Card,
  CoinBadge,
  Divider,
  Input,
  RoleTag,
} from '../../../src/components/common';
import { useAuthStore } from '../../../src/store/auth.store';
import { showError } from '../../../src/store/error.store';

const api = createApiClient();
const HERO_LIQUID = require('../../../assets/hero-liquid.png');

interface Profile {
  id: string;
  full_name: string;
  email: string;
  avatar_url?: string | null;
  role: string;
  phone?: string | null;
  city?: string | null;
  is_active?: boolean;
  created_at?: string;
}

export default function AdminPersonDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const adminUser = useAuthStore((s) => s.user);
  const insets = useSafeAreaInsets();
  const r = useResponsive();
  const columnStyle = { width: '100%' as const, maxWidth: r.contentWidth, alignSelf: 'center' as const };

  const [profile, setProfile] = useState<Profile | null>(null);
  const [balance, setBalance] = useState<WalletBalance | null>(null);
  const [ambassador, setAmbassador] = useState<Ambassador | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Bonus coins modal
  const [showBonusModal, setShowBonusModal] = useState(false);
  const [bonusAmount, setBonusAmount] = useState('');
  const [bonusDescription, setBonusDescription] = useState('');
  const [bonusLoading, setBonusLoading] = useState(false);

  // Ambassador actions
  const [ambLoading, setAmbLoading] = useState(false);
  const [statusLoading, setStatusLoading] = useState(false);

  const load = useCallback(async () => {
    if (!id) return;
    try {
      const [profileRes, balRes, ambRes] = await Promise.all([
        (api as any).supabase.from('profiles').select('*').eq('id', id).single(),
        api.coins.getWalletBalance(id),
        api.ambassadors.getAllAmbassadors(),
      ]);
      if (profileRes.data) setProfile(profileRes.data as Profile);
      else setError('Profile not found');
      if (balRes.data) setBalance(balRes.data);
      if (ambRes.data) {
        const found = ambRes.data.find(
          (a: Ambassador) =>
            a.user_id === id ||
            (a as any).user?.id === id ||
            (a as any).profile?.id === id,
        );
        setAmbassador(found ?? null);
      }
    } catch (e) {
      setError('Failed to load profile');
      console.warn(e);
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    setLoading(true);
    load();
  }, [load]);

  const handleAddBonus = useCallback(async () => {
    if (!adminUser || !profile) return;
    const amount = parseInt(bonusAmount, 10);
    if (isNaN(amount) || amount <= 0) {
      Alert.alert('Invalid', 'Please enter a valid amount greater than 0.');
      return;
    }
    if (!bonusDescription.trim()) {
      Alert.alert('Missing', 'Please enter a description.');
      return;
    }
    setBonusLoading(true);
    try {
      const result = await api.coins.addBonusCoins(
        adminUser.id,
        profile.id,
        amount,
        bonusDescription.trim(),
      );
      if (result.error) {
        showError(result.error);
      } else {
        Alert.alert('Success', `${amount} coins added to ${profile.full_name}`);
        setBonusAmount('');
        setBonusDescription('');
        setShowBonusModal(false);
        await load();
      }
    } finally {
      setBonusLoading(false);
    }
  }, [adminUser, profile, bonusAmount, bonusDescription, load]);

  const handleMakeAmbassador = useCallback(async () => {
    if (!profile) return;
    Alert.alert(
      'Make Ambassador',
      `Make ${profile.full_name} an ambassador?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Confirm',
          onPress: async () => {
            setAmbLoading(true);
            try {
              const result = await api.ambassadors.createAmbassador(profile.id);
              if (result.error) {
                showError(result.error);
              } else {
                Alert.alert('Success', `${profile.full_name} is now an ambassador!`);
                await load();
              }
            } finally {
              setAmbLoading(false);
            }
          },
        },
      ],
    );
  }, [profile, load]);

  const handleDeactivateAmbassador = useCallback(async () => {
    if (!ambassador) return;
    Alert.alert(
      'Deactivate Ambassador',
      'This will deactivate the ambassador status.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Deactivate',
          style: 'destructive',
          onPress: async () => {
            setAmbLoading(true);
            try {
              const result = await api.ambassadors.deactivateAmbassador(ambassador.id);
              if (result.error) {
                showError(result.error);
              } else {
                Alert.alert('Done', 'Ambassador deactivated.');
                await load();
              }
            } finally {
              setAmbLoading(false);
            }
          },
        },
      ],
    );
  }, [ambassador, load]);

  const handleToggleActive = useCallback(() => {
    if (!profile) return;
    const willSuspend = profile.is_active !== false;
    Alert.alert(
      willSuspend ? 'Suspend account' : 'Reactivate account',
      willSuspend
        ? `Suspend ${profile.full_name}? They keep their history but are marked inactive.`
        : `Reactivate ${profile.full_name}?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: willSuspend ? 'Suspend' : 'Reactivate',
          style: willSuspend ? 'destructive' : 'default',
          onPress: async () => {
            setStatusLoading(true);
            try {
              const res = await api.admin.setUserActive(profile.id, !willSuspend);
              if (res.error) showError(res.error);
              else await load();
            } finally {
              setStatusLoading(false);
            }
          },
        },
      ],
    );
  }, [profile, load]);

  if (loading) {
    return (
      <View style={styles.centered}>
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }

  if (error || !profile) {
    return (
      <View style={styles.safeArea}>
        <View style={[styles.errorBackRow, { paddingTop: insets.top + 8 }]}>
          <TouchableOpacity style={styles.backPill} onPress={() => router.back()} activeOpacity={0.7}>
            <Ionicons name="arrow-back" size={14} color="#fff" />
            <Text style={styles.backPillText}>Back</Text>
          </TouchableOpacity>
        </View>
        <View style={styles.centered}>
          <Text style={styles.errorText}>{error ?? 'Profile not found'}</Text>
        </View>
      </View>
    );
  }

  return (
    <View style={styles.safeArea}>
      {/* Lime liquid header */}
      <View style={[styles.header, { paddingTop: insets.top + 12 }]}>
        <Image source={HERO_LIQUID} style={styles.headerBg} resizeMode="cover" />
        <View style={columnStyle}>
          <TouchableOpacity style={styles.backPill} onPress={() => router.back()} activeOpacity={0.7}>
            <Ionicons name="arrow-back" size={14} color="#fff" />
            <Text style={styles.backPillText}>People</Text>
          </TouchableOpacity>
          <Text style={styles.headerTitle}>Member</Text>
          <Text style={styles.headerSubtitle}>Profile and rewards</Text>
        </View>
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={[styles.scrollContent, columnStyle]}>
        {/* Identity */}
        <View style={styles.identitySection}>
          <AvatarCircle name={profile.full_name ?? '?'} size={80} avatarUrl={profile.avatar_url} />
          <Text style={styles.profileName}>{profile.full_name ?? 'Unknown'}</Text>
          <Text style={styles.profileEmail}>{profile.email}</Text>
          <View style={styles.roleRow}>
            <RoleTag role={profile.role} />
            {ambassador && (
              <View style={styles.ambassadorBadge}>
                <Text style={styles.ambassadorBadgeText}>AMBASSADOR</Text>
              </View>
            )}
          </View>
        </View>

        {/* Contact details — everything the person provided */}
        <Card style={styles.infoCard}>
          <Text style={styles.actionsTitle}>Contact details</Text>
          <View style={styles.infoRow}>
            <Text style={styles.infoLabel}>Email</Text>
            <Text style={styles.infoValue}>{profile.email || '—'}</Text>
          </View>
          <Divider />
          <View style={styles.infoRow}>
            <Text style={styles.infoLabel}>Phone</Text>
            <Text style={styles.infoValue}>{profile.phone || 'Not provided'}</Text>
          </View>
          <Divider />
          <View style={styles.infoRow}>
            <Text style={styles.infoLabel}>City</Text>
            <Text style={styles.infoValue}>{profile.city || 'Not provided'}</Text>
          </View>
          <Divider />
          <View style={styles.infoRow}>
            <Text style={styles.infoLabel}>Role</Text>
            <Text style={styles.infoValue}>{profile.role}</Text>
          </View>
        </Card>

        {/* Wallet */}
        <Card style={styles.walletCard}>
          <Text style={styles.walletLabel}>Coin Balance</Text>
          <CoinBadge amount={balance?.current_balance ?? 0} />
          <View style={styles.walletStats}>
            <View style={styles.walletStatItem}>
              <Text style={styles.walletStatValue}>{balance?.total_earned ?? 0}</Text>
              <Text style={styles.walletStatLabel}>Earned</Text>
            </View>
            <Divider />
            <View style={styles.walletStatItem}>
              <Text style={styles.walletStatValue}>{balance?.total_redeemed ?? 0}</Text>
              <Text style={styles.walletStatLabel}>Redeemed</Text>
            </View>
          </View>
          <Button
            title="Add Bonus Coins"
            variant="outline"
            size="sm"
            onPress={() => setShowBonusModal(true)}
            style={styles.bonusBtn}
          />
        </Card>

        {/* Ambassador actions */}
        <Card style={styles.actionsCard}>
          <Text style={styles.actionsTitle}>Ambassador</Text>
          {ambassador ? (
            <>
              <Text style={styles.actionsSubtitle}>
                {profile.full_name} is currently an active ambassador.
                Referral code: {ambassador.referral_code}
              </Text>
              <Button
                title="Deactivate Ambassador"
                variant="danger"
                size="sm"
                onPress={handleDeactivateAmbassador}
                loading={ambLoading}
                disabled={ambLoading}
              />
            </>
          ) : (
            <>
              <Text style={styles.actionsSubtitle}>
                {profile.full_name} is not yet an ambassador.
              </Text>
              <Button
                title="Make Ambassador"
                variant="secondary"
                size="sm"
                onPress={handleMakeAmbassador}
                loading={ambLoading}
                disabled={ambLoading}
              />
            </>
          )}
        </Card>

        {/* Account info */}
        {!!profile.created_at && (
          <Card style={styles.infoCard}>
            <Text style={styles.actionsTitle}>Account Info</Text>
            <View style={styles.infoRow}>
              <Text style={styles.infoLabel}>Status</Text>
              <Text style={[styles.infoValue, { color: profile.is_active ? colors.success : colors.error }]}>
                {profile.is_active ? 'Active' : 'Inactive'}
              </Text>
            </View>
            <Divider />
            <View style={styles.infoRow}>
              <Text style={styles.infoLabel}>Member since</Text>
              <Text style={styles.infoValue}>
                {new Date(profile.created_at).toLocaleDateString('en-IN', {
                  day: 'numeric',
                  month: 'short',
                  year: 'numeric',
                })}
              </Text>
            </View>
            <Button
              title={profile.is_active === false ? 'Reactivate account' : 'Suspend account'}
              variant={profile.is_active === false ? 'secondary' : 'danger'}
              size="sm"
              onPress={handleToggleActive}
              loading={statusLoading}
              disabled={statusLoading}
              style={{ marginTop: Gap.sm }}
            />
          </Card>
        )}
      </ScrollView>

      {/* Bonus Coins Modal */}
      <Modal visible={showBonusModal} animationType="slide" presentationStyle="pageSheet" onRequestClose={() => setShowBonusModal(false)}>
        <SafeAreaView style={styles.modalSafe} edges={['top', 'bottom']}>
          <KeyboardAvoidingView
            style={styles.flex}
            behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          >
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Add Bonus Coins</Text>
              <TouchableOpacity onPress={() => setShowBonusModal(false)} activeOpacity={0.7}>
                <Ionicons name="close" size={22} color={colors.text} />
              </TouchableOpacity>
            </View>
            <ScrollView
              contentContainerStyle={styles.modalContent}
              keyboardShouldPersistTaps="handled"
            >
              <Text style={styles.modalSubtitle}>
                Adding coins to: {profile.full_name}
              </Text>
              <Input
                label="Amount *"
                placeholder="e.g. 100"
                value={bonusAmount}
                onChangeText={setBonusAmount}
                keyboardType="numeric"
              />
              <Input
                label="Description *"
                placeholder="Reason for bonus coins..."
                value={bonusDescription}
                onChangeText={setBonusDescription}
                multiline
                numberOfLines={3}
              />
              <Button
                title="Add Coins"
                onPress={handleAddBonus}
                loading={bonusLoading}
                disabled={bonusLoading}
                style={styles.modalSubmitBtn}
              />
            </ScrollView>
          </KeyboardAvoidingView>
        </SafeAreaView>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: colors.background,
  },
  flex: { flex: 1 },
  centered: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.background,
  },
  errorText: {
    fontSize: FontSize.body,
    color: colors.error,
  },
  scrollContent: {
    paddingBottom: 100,
  },
  // Lime liquid header
  header: {
    backgroundColor: colors.primary,
    paddingHorizontal: Gap.base,
    paddingBottom: Gap.xl,
    borderBottomLeftRadius: 30,
    borderBottomRightRadius: 30,
    overflow: 'hidden',
  },
  headerBg: { ...StyleSheet.absoluteFillObject, width: undefined, height: undefined },
  backPill: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    backgroundColor: 'rgba(14,14,14,0.45)',
    borderRadius: radius.full,
    paddingVertical: 6,
    paddingHorizontal: 14,
    gap: 6,
    marginBottom: Gap.md,
  },
  backPillText: {
    fontSize: FontSize.small,
    fontWeight: Font.semibold,
    color: '#fff',
  },
  errorBackRow: {
    paddingHorizontal: Gap.base,
    paddingBottom: Gap.md,
    backgroundColor: colors.primary,
  },
  headerTitle: {
    fontSize: FontSize.display,
    fontWeight: Font.black,
    color: colors.ink,
    letterSpacing: -0.7,
  },
  headerSubtitle: {
    fontSize: FontSize.small,
    color: '#2c3326',
    marginTop: 3,
    fontWeight: Font.semibold,
  },
  identitySection: {
    alignItems: 'center',
    paddingVertical: Gap.xl,
    paddingHorizontal: Gap.base,
    marginHorizontal: Gap.base,
    marginTop: Gap.base,
    marginBottom: Gap.sm,
    backgroundColor: colors.surface,
    borderRadius: radius.xxl,
    borderWidth: 1,
    borderColor: colors.border,
    ...shadow.sm,
  },
  profileName: {
    fontSize: FontSize.h2,
    fontWeight: Font.bold,
    color: colors.text,
    marginTop: Gap.md,
    textAlign: 'center',
  },
  profileEmail: {
    fontSize: FontSize.body,
    color: colors.textSecondary,
    marginTop: 3,
    textAlign: 'center',
  },
  roleRow: {
    flexDirection: 'row',
    gap: Gap.sm,
    marginTop: Gap.md,
    alignItems: 'center',
    flexWrap: 'wrap',
    justifyContent: 'center',
  },
  ambassadorBadge: {
    backgroundColor: colors.warning + '18',
    borderRadius: radius.full,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  ambassadorBadgeText: {
    fontSize: FontSize.xs,
    fontWeight: Font.bold,
    color: colors.warning,
    letterSpacing: 0.5,
  },
  walletCard: {
    margin: Gap.base,
    padding: Gap.base,
    gap: Gap.sm,
    borderRadius: radius.xxl,
    ...shadow.sm,
  },
  walletLabel: {
    fontSize: FontSize.small,
    fontWeight: Font.semibold,
    color: colors.textSecondary,
    marginBottom: Gap.xs,
  },
  walletStats: {
    flexDirection: 'row',
    gap: Gap.base,
    marginTop: Gap.sm,
    alignItems: 'center',
  },
  walletStatItem: {
    flex: 1,
    alignItems: 'center',
  },
  walletStatValue: {
    fontSize: FontSize.h2,
    fontWeight: Font.bold,
    color: colors.text,
  },
  walletStatLabel: {
    fontSize: FontSize.xs,
    color: colors.textSecondary,
    marginTop: 2,
  },
  bonusBtn: {
    marginTop: Gap.sm,
  },
  actionsCard: {
    marginHorizontal: Gap.base,
    marginBottom: Gap.md,
    padding: Gap.base,
    gap: Gap.sm,
    borderRadius: radius.xxl,
    ...shadow.sm,
  },
  actionsTitle: {
    fontSize: FontSize.h3,
    fontWeight: Font.bold,
    color: colors.text,
    marginBottom: Gap.xs,
  },
  actionsSubtitle: {
    fontSize: FontSize.small,
    color: colors.textSecondary,
    lineHeight: 20,
    marginBottom: Gap.sm,
  },
  infoCard: {
    marginHorizontal: Gap.base,
    marginBottom: Gap.md,
    padding: Gap.base,
    borderRadius: radius.xxl,
    ...shadow.sm,
  },
  infoRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: Gap.sm,
  },
  infoLabel: {
    fontSize: FontSize.body,
    color: colors.text,
  },
  infoValue: {
    fontSize: FontSize.body,
    color: colors.textSecondary,
    fontWeight: Font.medium,
  },
  // Modal
  modalSafe: {
    flex: 1,
    backgroundColor: colors.background,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Gap.base,
    paddingVertical: Gap.md,
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  modalTitle: {
    fontSize: FontSize.h2,
    fontWeight: Font.bold,
    color: colors.text,
  },
  modalSubtitle: {
    fontSize: FontSize.body,
    color: colors.textSecondary,
    marginBottom: Gap.base,
  },
  modalContent: {
    padding: Gap.base,
    paddingBottom: Gap.xxxl,
  },
  modalSubmitBtn: {
    marginTop: Gap.md,
  },
});

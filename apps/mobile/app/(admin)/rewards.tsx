import React, { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Image,
  Modal,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter, useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import { createApiClient } from '@upshot/api-client';
import type { Reward, RewardPayload } from '@upshot/types';
import { colors, Font, FontSize, Gap, radius, shadow, Tracking, useResponsive } from '../../src/constants/theme';
import { Button, Input, EmptyState } from '../../src/components/common';
import { uploadImage } from '../../src/utils/uploadImage';

const api = createApiClient();
const HERO_LIQUID = require('../../assets/hero-liquid.png');

type Draft = {
  id?: string;
  title: string;
  description: string;
  coin_cost: string;
  image_url: string;
  stock: string;
  is_active: boolean;
};

const EMPTY_DRAFT: Draft = {
  title: '',
  description: '',
  coin_cost: '',
  image_url: '',
  stock: '',
  is_active: true,
};

export default function AdminRewards() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const r = useResponsive();
  const columnStyle = { width: '100%' as const, maxWidth: r.contentWidth, alignSelf: 'center' as const };

  const [rewards, setRewards] = useState<Reward[]>([]);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false);
  const [uploadingImage, setUploadingImage] = useState(false);

  const load = useCallback(async () => {
    const res = await api.rewards.getAllRewards();
    if (res.data) setRewards(res.data);
    setLoading(false);
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const openNew = () => setEditing({ ...EMPTY_DRAFT });
  const openEdit = (rw: Reward) =>
    setEditing({
      id: rw.id,
      title: rw.title,
      description: rw.description ?? '',
      coin_cost: String(rw.coin_cost),
      image_url: rw.image_url ?? '',
      stock: rw.stock == null ? '' : String(rw.stock),
      is_active: rw.is_active,
    });

  const save = useCallback(async () => {
    if (!editing) return;
    const cost = parseInt(editing.coin_cost, 10);
    if (!editing.title.trim() || isNaN(cost) || cost < 0) {
      Alert.alert('Missing fields', 'Title and a valid coin cost are required.');
      return;
    }
    setSaving(true);
    const payload: RewardPayload = {
      title: editing.title.trim(),
      description: editing.description.trim() || null,
      coin_cost: cost,
      image_url: editing.image_url.trim() || null,
      stock: editing.stock.trim() === '' ? null : parseInt(editing.stock, 10) || 0,
      is_active: editing.is_active,
    };
    const res = editing.id
      ? await api.rewards.updateReward(editing.id, payload)
      : await api.rewards.createReward(payload);
    setSaving(false);
    if (res.error) {
      Alert.alert('Could not save', res.error.message);
      return;
    }
    setEditing(null);
    load();
  }, [editing, load]);

  const pickImage = useCallback(async () => {
    const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (status !== 'granted') {
      Alert.alert('Permission needed', 'Please allow access to your photo library.');
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: true,
      aspect: [16, 9],
      quality: 0.8,
    });
    if (result.canceled || !result.assets[0]) return;
    setUploadingImage(true);
    const url = await uploadImage(result.assets[0].uri, 'reward');
    setUploadingImage(false);
    if (!url) {
      Alert.alert('Upload failed', 'Could not upload that image. Please try again.');
      return;
    }
    setEditing((prev) => (prev ? { ...prev, image_url: url } : prev));
  }, []);

  const remove = useCallback(
    (rw: Reward) => {
      Alert.alert('Delete reward', `Remove "${rw.title}"? People will no longer see it.`, [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            const res = await api.rewards.deleteReward(rw.id);
            if (res.error) Alert.alert('Could not delete', res.error.message);
            load();
          },
        },
      ]);
    },
    [load],
  );

  if (loading) {
    return (
      <View style={styles.centered}>
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <View style={[styles.header, { paddingTop: insets.top + 12 }]}>
        <Image source={HERO_LIQUID} style={styles.headerBg} resizeMode="cover" />
        <View style={[columnStyle, styles.headerRow]}>
          <TouchableOpacity style={styles.backBtn} onPress={() => router.back()} activeOpacity={0.8}>
            <Ionicons name="arrow-back" size={18} color={colors.ink} />
          </TouchableOpacity>
          <View style={{ flex: 1 }}>
            <Text style={styles.headerTitle}>Rewards</Text>
            <Text style={styles.headerSubtitle}>What people can redeem with coins</Text>
          </View>
          <TouchableOpacity style={styles.addBtn} onPress={openNew} activeOpacity={0.85}>
            <Ionicons name="add" size={16} color="#FFFFFF" />
            <Text style={styles.addBtnText}>New</Text>
          </TouchableOpacity>
        </View>
      </View>

      <FlatList
        data={rewards}
        keyExtractor={(rw) => rw.id}
        contentContainerStyle={[styles.listContent, columnStyle]}
        showsVerticalScrollIndicator={false}
        ListEmptyComponent={
          <EmptyState
            iconName="gift-outline"
            title="No rewards yet"
            subtitle="Add a reward and people can redeem it with their coins. You'll get a request to fulfil each one."
          />
        }
        renderItem={({ item }) => (
          <View style={[styles.card, !item.is_active && styles.cardHidden]}>
            <View style={styles.cardCover}>
              {item.image_url ? (
                <Image source={{ uri: item.image_url }} style={styles.coverImg} resizeMode="cover" />
              ) : (
                <View style={[styles.coverImg, styles.coverFallback]}>
                  <Text style={{ fontSize: 30 }}>🎁</Text>
                </View>
              )}
              <View style={styles.orderPill}>
                <Text style={styles.orderPillText}>{item.coin_cost} coins</Text>
              </View>
              {!item.is_active && (
                <View style={styles.hiddenPill}>
                  <Text style={styles.hiddenPillText}>Hidden</Text>
                </View>
              )}
            </View>
            <View style={styles.cardBody}>
              <Text style={styles.cardTitle} numberOfLines={1}>{item.title}</Text>
              {!!item.description && <Text style={styles.cardSub} numberOfLines={2}>{item.description}</Text>}
              <Text style={styles.stockText}>
                {item.stock == null ? 'Unlimited stock' : `${item.stock} left`}
              </Text>
              <View style={styles.cardActions}>
                <TouchableOpacity style={styles.editBtn} onPress={() => openEdit(item)} activeOpacity={0.85}>
                  <Ionicons name="create-outline" size={15} color={colors.ink} />
                  <Text style={styles.editBtnText}>Edit</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.delBtn} onPress={() => remove(item)} activeOpacity={0.85}>
                  <Ionicons name="trash-outline" size={15} color={colors.error} />
                </TouchableOpacity>
              </View>
            </View>
          </View>
        )}
      />

      <Modal visible={!!editing} transparent animationType="slide" onRequestClose={() => setEditing(null)}>
        <View style={styles.sheetOverlay}>
          <View style={[styles.sheet, { paddingBottom: insets.bottom + Gap.base }]}>
            <View style={styles.sheetHeader}>
              <Text style={styles.sheetTitle}>{editing?.id ? 'Edit reward' : 'New reward'}</Text>
              <TouchableOpacity onPress={() => setEditing(null)} activeOpacity={0.7}>
                <Ionicons name="close" size={22} color={colors.ink} />
              </TouchableOpacity>
            </View>
            {editing && (
              <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
                <Input label="Title" placeholder="Digital Certificate" value={editing.title} onChangeText={(t) => setEditing({ ...editing, title: t })} />
                <Input label="Description" placeholder="What the person gets…" value={editing.description} onChangeText={(t) => setEditing({ ...editing, description: t })} multiline numberOfLines={3} />
                <Input label="Coin cost" placeholder="250" value={editing.coin_cost} onChangeText={(t) => setEditing({ ...editing, coin_cost: t.replace(/[^0-9]/g, '') })} keyboardType="number-pad" />
                <Text style={styles.fieldLabel}>Image (optional)</Text>
                <TouchableOpacity style={styles.imagePicker} onPress={pickImage} activeOpacity={0.8} disabled={uploadingImage}>
                  {uploadingImage ? (
                    <View style={styles.imagePickerEmpty}>
                      <ActivityIndicator color={colors.primary} />
                      <Text style={styles.imagePickerHint}>Uploading…</Text>
                    </View>
                  ) : editing.image_url ? (
                    <Image source={{ uri: editing.image_url }} style={styles.imagePreview} resizeMode="cover" />
                  ) : (
                    <View style={styles.imagePickerEmpty}>
                      <Ionicons name="image-outline" size={26} color={colors.textSecondary} />
                      <Text style={styles.imagePickerText}>Tap to upload a photo</Text>
                      <Text style={styles.imagePickerHint}>From your gallery</Text>
                    </View>
                  )}
                </TouchableOpacity>
                {!!editing.image_url && !uploadingImage && (
                  <TouchableOpacity onPress={() => setEditing({ ...editing, image_url: '' })} activeOpacity={0.7} style={styles.removeImageBtn}>
                    <Ionicons name="trash-outline" size={14} color={colors.error} />
                    <Text style={styles.removeImageText}>Remove photo</Text>
                  </TouchableOpacity>
                )}
                <Input label="Stock (blank = unlimited)" placeholder="e.g. 20" value={editing.stock} onChangeText={(t) => setEditing({ ...editing, stock: t.replace(/[^0-9]/g, '') })} keyboardType="number-pad" />
                <View style={styles.switchRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.switchLabel}>Active</Text>
                    <Text style={styles.switchHint}>Visible to people in Rewards</Text>
                  </View>
                  <Switch
                    value={editing.is_active}
                    onValueChange={(v) => setEditing({ ...editing, is_active: v })}
                    trackColor={{ true: colors.primary, false: colors.border }}
                    thumbColor="#fff"
                  />
                </View>
                <Button title={editing.id ? 'Save changes' : 'Add reward'} onPress={save} loading={saving} disabled={saving} />
              </ScrollView>
            )}
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.background },
  header: {
    backgroundColor: colors.primary,
    paddingHorizontal: Gap.base,
    paddingBottom: Gap.xxl,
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
  addBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 5,
    backgroundColor: colors.ink, borderRadius: radius.full, paddingHorizontal: 14, paddingVertical: 9,
  },
  addBtnText: { fontSize: FontSize.small, fontWeight: Font.black, color: '#fff' },
  listContent: { padding: Gap.base, paddingBottom: 100, gap: Gap.base, flexGrow: 1 },
  card: {
    backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border,
    borderRadius: radius.xxl, overflow: 'hidden', ...shadow.sm,
  },
  cardHidden: { opacity: 0.6 },
  cardCover: { height: 120, position: 'relative', backgroundColor: colors.surfaceAlt },
  coverImg: { width: '100%', height: '100%' },
  coverFallback: { alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primary + '22' },
  orderPill: {
    position: 'absolute', top: 10, left: 10,
    backgroundColor: 'rgba(14,14,14,0.6)', borderRadius: radius.full, paddingHorizontal: 9, paddingVertical: 3,
  },
  orderPillText: { fontSize: FontSize.xs, fontWeight: Font.black, color: '#fff' },
  hiddenPill: {
    position: 'absolute', top: 10, right: 10,
    backgroundColor: 'rgba(14,14,14,0.6)', borderRadius: radius.full, paddingHorizontal: 9, paddingVertical: 3,
  },
  hiddenPillText: { fontSize: FontSize.xs, fontWeight: Font.black, color: '#fff' },
  cardBody: { padding: Gap.base },
  cardTitle: { fontSize: FontSize.h3, fontWeight: Font.black, color: colors.ink },
  cardSub: { fontSize: FontSize.small, color: colors.textSecondary, marginTop: 2, lineHeight: 18 },
  stockText: { fontSize: FontSize.xs, color: colors.textSecondary, marginTop: 6 },
  cardActions: { flexDirection: 'row', gap: Gap.sm, marginTop: Gap.md },
  editBtn: {
    flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6,
    height: 42, borderRadius: radius.full, backgroundColor: colors.surfaceAlt, borderWidth: 1, borderColor: colors.border,
  },
  editBtnText: { fontSize: FontSize.small, fontWeight: Font.bold, color: colors.ink },
  delBtn: {
    width: 42, height: 42, borderRadius: radius.full,
    backgroundColor: colors.error + '14', alignItems: 'center', justifyContent: 'center',
  },
  sheetOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: colors.background,
    borderTopLeftRadius: radius.xxl, borderTopRightRadius: radius.xxl,
    maxHeight: '88%', paddingHorizontal: Gap.base, paddingTop: Gap.base,
  },
  sheetHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: Gap.base },
  sheetTitle: { fontSize: FontSize.h2, fontWeight: Font.black, color: colors.ink },
  fieldLabel: { fontSize: FontSize.xs, fontWeight: Font.bold, letterSpacing: Tracking.eyebrow, textTransform: 'uppercase', color: colors.textSecondary, marginBottom: 8 },
  imagePicker: {
    borderWidth: 1.5, borderColor: colors.border, borderStyle: 'dashed', borderRadius: radius.md,
    backgroundColor: colors.surface, overflow: 'hidden', marginBottom: Gap.sm,
    minHeight: 120, alignItems: 'center', justifyContent: 'center',
  },
  imagePickerEmpty: { alignItems: 'center', justifyContent: 'center', paddingVertical: Gap.lg, gap: 2 },
  imagePreview: { width: '100%', height: 160 },
  imagePickerText: { fontSize: FontSize.body, fontWeight: Font.semibold, color: colors.textSecondary, marginTop: 4 },
  imagePickerHint: { fontSize: FontSize.xs, color: colors.textLight },
  removeImageBtn: { flexDirection: 'row', alignItems: 'center', gap: 5, alignSelf: 'flex-start', marginBottom: Gap.base },
  removeImageText: { fontSize: FontSize.small, fontWeight: Font.semibold, color: colors.error },
  switchRow: { flexDirection: 'row', alignItems: 'center', marginBottom: Gap.base },
  switchLabel: { fontSize: FontSize.body, fontWeight: Font.bold, color: colors.ink },
  switchHint: { fontSize: FontSize.xs, color: colors.textSecondary, marginTop: 1 },
});

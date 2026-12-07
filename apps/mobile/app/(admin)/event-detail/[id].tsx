import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Image,
  KeyboardAvoidingView,
  Modal,
  Platform,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import DateTimePicker from '@react-native-community/datetimepicker';
import { createApiClient } from '@upshot/api-client';
import type { Event, EventApplication } from '@upshot/types';
import { colors, Font, FontSize, Gap, radius, shadow, useResponsive } from '../../../src/constants/theme';
import {
  Button,
  Card,
  CoinBadge,
  Divider,
  EmptyState,
  Input,
  SectionHeader,
  StatusBadge,
} from '../../../src/components/common';
import { useAuthStore } from '../../../src/store/auth.store';
import { showError } from '../../../src/store/error.store';

const api = createApiClient();
const HERO_LIQUID = require('../../../assets/hero-liquid.png');

// Applications approve themselves up to the event's capacity, so there is no
// queue to work: people are either coming, waiting for a seat to free up, or
// off the list. Nothing here needs an admin decision to move along — the
// waiting list promotes itself (migration 027).
type AppFilter = 'going' | 'waiting' | 'removed';

const APP_FILTERS: { key: AppFilter; label: string }[] = [
  { key: 'going', label: 'Going' },
  { key: 'waiting', label: 'Waiting' },
  { key: 'removed', label: 'Removed' },
];

function bucketOf(status: string): AppFilter {
  if (status === 'approved') return 'going';
  if (status === 'pending') return 'waiting';
  return 'removed';
}

export default function AdminEventDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const user = useAuthStore((s) => s.user);
  const insets = useSafeAreaInsets();
  const r = useResponsive();
  const columnStyle = { width: '100%' as const, maxWidth: r.contentWidth, alignSelf: 'center' as const };

  const [event, setEvent] = useState<Event | null>(null);
  const [applications, setApplications] = useState<EventApplication[]>([]);
  const [appFilter, setAppFilter] = useState<AppFilter>('going');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const [eventActioning, setEventActioning] = useState(false);

  // Edit event
  const [editVisible, setEditVisible] = useState(false);
  const [saving, setSaving] = useState(false);
  const [fTitle, setFTitle] = useState('');
  const [fDescription, setFDescription] = useState('');
  const [fLocation, setFLocation] = useState('');
  const [fMaxAttendees, setFMaxAttendees] = useState('');
  const [fCoinReward, setFCoinReward] = useState('');
  const [fDate, setFDate] = useState<Date>(new Date());
  const [showDatePicker, setShowDatePicker] = useState(false);
  const [showTimePicker, setShowTimePicker] = useState(false);

  const load = useCallback(async () => {
    if (!id) return;
    try {
      const [evRes, appRes] = await Promise.all([
        api.events.getEventById(id),
        api.events.getEventApplications(id),
      ]);
      if (evRes.data) setEvent(evRes.data);
      else setError('Event not found');
      if (appRes.data) setApplications(appRes.data);
    } catch (e) {
      setError('Failed to load event');
      console.warn(e);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [id]);

  useEffect(() => {
    setLoading(true);
    load();
  }, [load]);

  const onRefresh = useCallback(() => {
    setRefreshing(true);
    load();
  }, [load]);

  const handleEventApprove = useCallback(async () => {
    if (!user || !event) return;
    setEventActioning(true);
    try {
      const result = await api.events.updateEventStatus(event.id, user.id, { status: 'approved' });
      if (result.error) {
        showError(result.error);
      } else {
        await load();
      }
    } finally {
      setEventActioning(false);
    }
  }, [user, event, load]);

  const handleEventReject = useCallback(() => {
    if (!user || !event) return;
    if (Platform.OS === 'ios') {
      Alert.prompt('Rejection Reason', 'Enter reason (optional)', async (reason) => {
        setEventActioning(true);
        try {
          const result = await api.events.updateEventStatus(event.id, user.id, {
            status: 'rejected',
            rejection_reason: reason || 'Rejected by admin',
          });
          if (result.error) showError(result.error);
          else await load();
        } finally {
          setEventActioning(false);
        }
      }, 'plain-text');
    } else {
      Alert.alert('Reject Event', 'This will reject the event.', [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Reject',
          style: 'destructive',
          onPress: async () => {
            setEventActioning(true);
            try {
              await api.events.updateEventStatus(event.id, user!.id, {
                status: 'rejected',
                rejection_reason: 'Rejected by admin',
              });
              await load();
            } finally {
              setEventActioning(false);
            }
          },
        },
      ]);
    }
  }, [user, event, load]);

  const openEdit = useCallback(() => {
    if (!event) return;
    setFTitle(event.title ?? '');
    setFDescription((event as any).description ?? '');
    const venue = (event as any).venue;
    const city = (event as any).city;
    setFLocation(venue ? `${venue}${city ? ', ' + city : ''}` : (event.location ?? ''));
    setFMaxAttendees(event.max_attendees != null ? String(event.max_attendees) : '');
    setFCoinReward(event.coin_reward != null ? String(event.coin_reward) : '');
    const d = event.event_date ? new Date(event.event_date) : new Date();
    setFDate(isNaN(d.getTime()) ? new Date() : d);
    setShowDatePicker(false);
    setShowTimePicker(false);
    setEditVisible(true);
  }, [event]);

  const handleSaveEdit = useCallback(async () => {
    if (!event) return;
    if (!fTitle.trim()) {
      showError(null, { context: 'Title is required' });
      return;
    }
    setSaving(true);
    try {
      const maxAtt = parseInt(fMaxAttendees, 10);
      const coins = parseInt(fCoinReward, 10);
      const result = await api.events.updateEvent(event.id, {
        title: fTitle.trim(),
        description: fDescription.trim(),
        location: fLocation.trim(),
        event_date: fDate.toISOString(),
        max_attendees: Number.isFinite(maxAtt) ? maxAtt : undefined,
        coin_reward: Number.isFinite(coins) ? coins : undefined,
      });
      if (result.error) {
        showError(result.error);
      } else {
        setEditVisible(false);
        await load();
      }
    } finally {
      setSaving(false);
    }
  }, [event, fTitle, fDescription, fLocation, fDate, fMaxAttendees, fCoinReward, load]);

  const handleAppAction = useCallback(
    async (appId: string, status: 'approved' | 'rejected') => {
      if (!user) return;
      setActionLoading(appId + status);
      // 'approved' here is an admin override on a waitlisted person; the
      // capacity trigger rejects it when every seat is taken.
      try {
        const result = await api.events.updateApplicationStatus(appId, user.id, status);
        if (result.error) {
          showError(result.error);
        } else {
          await load();
        }
      } finally {
        setActionLoading(null);
      }
    },
    [user, load],
  );

  // Rejecting keeps the record; deleting wipes it and lets the person re-apply.
  const handleAppDelete = useCallback(
    (appId: string, name: string) => {
      Alert.alert(
        'Remove attendee',
        `Delete ${name}'s entry for this event? They can sign up again afterwards.`,
        [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Delete',
            style: 'destructive',
            onPress: async () => {
              setActionLoading(appId + 'delete');
              try {
                const result = await api.events.removeApplication(appId);
                if (result.error) showError(result.error);
                else await load();
              } finally {
                setActionLoading(null);
              }
            },
          },
        ],
      );
    },
    [load],
  );

  const filteredApplications = applications.filter((a) => bucketOf(a.status) === appFilter);
  const goingCount = applications.filter((a) => bucketOf(a.status) === 'going').length;
  const waitingCount = applications.filter((a) => bucketOf(a.status) === 'waiting').length;

  if (loading) {
    return (
      <View style={styles.centered}>
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }

  if (error || !event) {
    return (
      <View style={styles.safeArea}>
        <View style={[styles.errorBackRow, { paddingTop: insets.top + 8 }]}>
          <TouchableOpacity style={styles.backPill} onPress={() => router.back()} activeOpacity={0.7}>
            <Ionicons name="arrow-back" size={14} color="#fff" />
            <Text style={styles.backPillText}>Back</Text>
          </TouchableOpacity>
        </View>
        <View style={styles.centered}>
          <Text style={styles.errorText}>{error ?? 'Event not found'}</Text>
        </View>
      </View>
    );
  }

  const eventDate = new Date(event.event_date).toLocaleDateString('en-IN', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
  const eventTime = new Date(event.event_date).toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
  });
  const venue = (event as any).venue;
  const city = (event as any).city;
  const locationLine = venue ? `${venue}${city ? ', ' + city : ''}` : (event.location ?? '');

  return (
    <View style={styles.safeArea}>
      {/* Lime liquid header */}
      <View style={[styles.header, { paddingTop: insets.top + 12 }]}>
        <Image source={HERO_LIQUID} style={styles.headerBg} resizeMode="cover" />
        <View style={columnStyle}>
          <TouchableOpacity style={styles.backPill} onPress={() => router.back()} activeOpacity={0.7}>
            <Ionicons name="arrow-back" size={14} color="#fff" />
            <Text style={styles.backPillText}>Events</Text>
          </TouchableOpacity>
          <View style={styles.headerTitleRow}>
            <Text style={styles.headerTitle}>{event.title}</Text>
            <StatusBadge status={event.status} />
          </View>
          <Text style={styles.headerMeta}>{eventDate} · {eventTime}</Text>
          {!!locationLine && (
            <View style={styles.headerMetaRow}>
              <Ionicons name="location-outline" size={14} color="#2c3326" />
              <Text style={styles.headerMetaText}>{locationLine}</Text>
            </View>
          )}
        </View>
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[styles.scrollContent, columnStyle]}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.primary} />
        }
      >
        {/* Event info card */}
        <Card style={styles.eventCard}>
          <View style={styles.coinRow}>
            <CoinBadge amount={event.coin_reward} />
          </View>

          {!!(event as any).description && (
            <>
              <Divider />
              <Text style={styles.descriptionLabel}>Description</Text>
              <Text style={styles.description}>{(event as any).description}</Text>
            </>
          )}

          {event.status === 'pending' && (
            <View style={styles.actionRow}>
              <Button
                title="Approve"
                variant="primary"
                size="sm"
                style={styles.actionBtn}
                onPress={handleEventApprove}
                disabled={eventActioning}
                loading={eventActioning}
              />
              <Button
                title="Reject"
                variant="outline"
                size="sm"
                style={[styles.actionBtn, styles.rejectBtn]}
                onPress={handleEventReject}
                disabled={eventActioning}
              />
            </View>
          )}

          <TouchableOpacity style={styles.editLink} onPress={openEdit} activeOpacity={0.7}>
            <Ionicons name="create-outline" size={16} color={colors.ink} />
            <Text style={styles.editLinkText}>Edit event details</Text>
          </TouchableOpacity>
        </Card>

        {/* Applicants */}
        <View style={styles.section}>
          <SectionHeader
            title="Attendees"
            subtitle={
              `${goingCount}${event.max_attendees ? ` of ${event.max_attendees}` : ''} coming` +
              (waitingCount > 0 ? ` · ${waitingCount} waiting` : ' · joins are automatic')
            }
          />

          {/* Bucket filter */}
          <View style={styles.appFilterRow}>
            {APP_FILTERS.map((f) => {
              const count = applications.filter((a) => bucketOf(a.status) === f.key).length;
              const active = appFilter === f.key;
              return (
                <TouchableOpacity
                  key={f.key}
                  style={[styles.appFilterPill, active && styles.appFilterPillActive]}
                  onPress={() => setAppFilter(f.key)}
                  activeOpacity={0.75}
                >
                  <Text style={[styles.appFilterLabel, active && styles.appFilterLabelActive]}>
                    {f.label}
                  </Text>
                  <View style={[styles.appFilterCount, active && styles.appFilterCountActive]}>
                    <Text style={[styles.appFilterCountText, active && styles.appFilterCountTextActive]}>
                      {count}
                    </Text>
                  </View>
                </TouchableOpacity>
              );
            })}
          </View>

          {filteredApplications.length === 0 ? (
            <EmptyState
              iconName={
                appFilter === 'going' ? 'people-outline'
                : appFilter === 'waiting' ? 'hourglass-outline'
                : 'archive-outline'
              }
              title={
                appFilter === 'going' ? 'No one has signed up yet'
                : appFilter === 'waiting' ? 'Nobody waiting'
                : 'Nobody removed'
              }
              subtitle={
                appFilter === 'going'
                  ? 'Anyone who applies joins this event straight away and shows up here.'
                  : appFilter === 'waiting'
                  ? 'Once the event is full, later applicants wait here and move up on their own.'
                  : 'People you reject, and anyone who withdraws, end up here.'
              }
            />
          ) : (
            filteredApplications.map((app) => {
              const applicantName =
                (app as any).user?.full_name ??
                (app as any).profile?.full_name ??
                'Unknown';
              const applicantEmail = (app as any).user?.email ?? null;
              const applicantPhone = (app as any).user?.phone ?? null;
              const bucket = bucketOf(app.status);
              const rejectingThis = actionLoading === app.id + 'rejected';
              const deletingThis = actionLoading === app.id + 'delete';
              const busy = rejectingThis || deletingThis;

              return (
                <Card key={app.id} style={styles.appCard}>
                  <View style={styles.appHeader}>
                    <Text style={styles.appName}>{applicantName}</Text>
                    <StatusBadge status={bucket === 'waiting' ? 'waiting' : app.status} />
                  </View>
                  {!!applicantEmail && (
                    <Text style={styles.appEmail} numberOfLines={1}>{applicantEmail}</Text>
                  )}
                  {!!applicantPhone && (
                    <Text style={styles.appEmail} numberOfLines={1}>{applicantPhone}</Text>
                  )}
                  <Text style={styles.appDate}>
                    {bucket === 'waiting' ? 'Waiting since' : 'Joined'}{' '}
                    {new Date(app.applied_at).toLocaleDateString('en-IN', {
                      day: 'numeric',
                      month: 'short',
                    })}
                  </Text>
                  {!!app.note && (
                    <Text style={styles.appNote} numberOfLines={2}>{app.note}</Text>
                  )}
                  <View style={styles.appActions}>
                    {bucket === 'going' && (
                      <Button
                        title="Reject"
                        variant="outline"
                        size="sm"
                        style={[styles.actionBtn, styles.rejectBtn]}
                        onPress={() => handleAppAction(app.id, 'rejected')}
                        disabled={busy}
                        loading={rejectingThis}
                      />
                    )}
                    {bucket === 'waiting' && (
                      // Only works while a seat is free — the capacity trigger
                      // refuses otherwise and the error surfaces here.
                      <Button
                        title="Let in"
                        variant="primary"
                        size="sm"
                        style={styles.actionBtn}
                        onPress={() => handleAppAction(app.id, 'approved')}
                        disabled={busy}
                        loading={actionLoading === app.id + 'approved'}
                      />
                    )}
                    <Button
                      title="Delete"
                      variant="outline"
                      size="sm"
                      style={[styles.actionBtn, styles.rejectBtn]}
                      onPress={() => handleAppDelete(app.id, applicantName)}
                      disabled={busy}
                      loading={deletingThis}
                    />
                  </View>
                </Card>
              );
            })
          )}
        </View>
      </ScrollView>

      {/* Edit event modal */}
      <Modal
        visible={editVisible}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={() => setEditVisible(false)}
      >
        <SafeAreaView style={styles.modalContainer} edges={['top', 'bottom']}>
          <KeyboardAvoidingView
            style={{ flex: 1 }}
            behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          >
            <View style={styles.modalHeaderRow}>
              <Text style={styles.modalTitle}>Edit event</Text>
              <TouchableOpacity onPress={() => setEditVisible(false)} activeOpacity={0.7}>
                <Ionicons name="close" size={24} color={colors.text} />
              </TouchableOpacity>
            </View>
            <ScrollView
              contentContainerStyle={styles.modalContent}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
            >
              <Input label="Title" value={fTitle} onChangeText={setFTitle} placeholder="Event title" />
              <Input
                label="Description"
                value={fDescription}
                onChangeText={setFDescription}
                placeholder="What is this event about?"
                multiline
                numberOfLines={4}
                style={styles.multiline}
              />
              <Input
                label="Location"
                value={fLocation}
                onChangeText={setFLocation}
                placeholder="Venue, city"
              />

              <Text style={styles.pickerLabel}>Date & time</Text>
              <View style={styles.dateRow}>
                <TouchableOpacity
                  style={[styles.dateBtn, { flex: 1 }]}
                  onPress={() => { setShowDatePicker((s) => !s); setShowTimePicker(false); }}
                  activeOpacity={0.7}
                >
                  <Ionicons name="calendar-outline" size={18} color={colors.textSecondary} />
                  <Text style={styles.dateBtnText}>
                    {fDate.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.dateBtn, { flex: 1 }]}
                  onPress={() => { setShowTimePicker((s) => !s); setShowDatePicker(false); }}
                  activeOpacity={0.7}
                >
                  <Ionicons name="time-outline" size={18} color={colors.textSecondary} />
                  <Text style={styles.dateBtnText}>
                    {fDate.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}
                  </Text>
                </TouchableOpacity>
              </View>
              {showDatePicker && (
                <DateTimePicker
                  value={fDate}
                  mode="date"
                  display="spinner"
                  onChange={(_e: any, d?: Date) => {
                    if (Platform.OS === 'android') setShowDatePicker(false);
                    if (d) {
                      const next = new Date(fDate);
                      next.setFullYear(d.getFullYear(), d.getMonth(), d.getDate());
                      setFDate(next);
                    }
                  }}
                />
              )}
              {showTimePicker && (
                <DateTimePicker
                  value={fDate}
                  mode="time"
                  display="spinner"
                  onChange={(_e: any, d?: Date) => {
                    if (Platform.OS === 'android') setShowTimePicker(false);
                    if (d) {
                      const next = new Date(fDate);
                      next.setHours(d.getHours(), d.getMinutes());
                      setFDate(next);
                    }
                  }}
                />
              )}

              <View style={styles.dateRow}>
                <View style={{ flex: 1 }}>
                  <Input
                    label="Capacity"
                    value={fMaxAttendees}
                    onChangeText={setFMaxAttendees}
                    placeholder="e.g. 100"
                    keyboardType="numeric"
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Input
                    label="Coin reward"
                    value={fCoinReward}
                    onChangeText={setFCoinReward}
                    placeholder="e.g. 50"
                    keyboardType="numeric"
                  />
                </View>
              </View>

              <Button
                title="Save changes"
                onPress={handleSaveEdit}
                loading={saving}
                disabled={saving}
                style={styles.modalBtn}
              />
              <Button
                title="Cancel"
                variant="ghost"
                onPress={() => setEditVisible(false)}
                style={styles.modalBtn}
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
  centered: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  errorText: {
    fontSize: FontSize.body,
    color: colors.error,
  },
  scrollContent: {
    paddingTop: Gap.base,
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
  headerTitleRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: Gap.sm,
  },
  headerTitle: {
    flex: 1,
    fontSize: FontSize.display,
    fontWeight: Font.black,
    color: colors.ink,
    letterSpacing: -0.7,
    lineHeight: 34,
  },
  headerMeta: {
    fontSize: FontSize.small,
    color: '#2c3326',
    fontWeight: Font.semibold,
    marginTop: Gap.sm,
  },
  headerMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Gap.xs,
    marginTop: 4,
  },
  headerMetaText: {
    fontSize: FontSize.small,
    color: '#2c3326',
    fontWeight: Font.semibold,
    flex: 1,
  },
  eventCard: {
    marginHorizontal: Gap.base,
    padding: Gap.base,
    gap: Gap.sm,
    marginBottom: Gap.xl,
    borderRadius: radius.xxl,
    ...shadow.sm,
  },
  coinRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  descriptionLabel: {
    fontSize: FontSize.small,
    fontWeight: Font.semibold,
    color: colors.textSecondary,
    marginTop: Gap.md,
    marginBottom: Gap.xs,
  },
  description: {
    fontSize: FontSize.body,
    color: colors.text,
    lineHeight: 22,
  },
  actionRow: {
    flexDirection: 'row',
    gap: Gap.sm,
    marginTop: Gap.md,
  },
  actionBtn: {
    flex: 1,
  },
  rejectBtn: {
    borderColor: colors.error,
  },
  section: {
    paddingHorizontal: Gap.base,
  },
  appFilterRow: {
    flexDirection: 'row',
    gap: Gap.sm,
    marginBottom: Gap.md,
  },
  appFilterPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: radius.full,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  appFilterPillActive: {
    backgroundColor: colors.ink,
    borderColor: colors.ink,
  },
  appFilterLabel: {
    fontSize: FontSize.small,
    fontWeight: Font.semibold,
    color: colors.textSecondary,
  },
  appFilterLabelActive: {
    color: '#FFFFFF',
  },
  appFilterCount: {
    minWidth: 20,
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: radius.full,
    backgroundColor: colors.background,
    alignItems: 'center',
  },
  appFilterCountActive: {
    backgroundColor: 'rgba(255,255,255,0.2)',
  },
  appFilterCountText: {
    fontSize: FontSize.xs,
    fontWeight: Font.bold,
    color: colors.textSecondary,
  },
  appFilterCountTextActive: {
    color: '#FFFFFF',
  },
  appCard: {
    padding: Gap.base,
    marginBottom: Gap.md,
    borderRadius: radius.xxl,
    ...shadow.sm,
  },
  appEmail: {
    fontSize: FontSize.small,
    color: colors.textSecondary,
    marginBottom: 2,
  },
  appHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: Gap.sm,
    marginBottom: Gap.xs,
  },
  appName: {
    fontSize: FontSize.body,
    fontWeight: Font.semibold,
    color: colors.text,
    flex: 1,
  },
  appDate: {
    fontSize: FontSize.xs,
    color: colors.textLight,
    marginBottom: 4,
  },
  appNote: {
    fontSize: FontSize.small,
    color: colors.textSecondary,
    fontStyle: 'italic',
    marginBottom: Gap.xs,
  },
  appActions: {
    flexDirection: 'row',
    gap: Gap.sm,
    marginTop: Gap.sm,
  },
  // Edit
  editLink: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    alignSelf: 'flex-start',
    marginTop: Gap.md,
  },
  editLinkText: {
    fontSize: FontSize.small,
    color: colors.ink,
    fontWeight: Font.bold,
    textDecorationLine: 'underline',
  },
  modalContainer: {
    flex: 1,
    backgroundColor: colors.background,
  },
  modalHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Gap.xl,
    paddingTop: Gap.base,
    paddingBottom: Gap.sm,
  },
  modalTitle: {
    fontSize: FontSize.h1,
    fontWeight: Font.bold,
    color: colors.text,
  },
  modalContent: {
    padding: Gap.xl,
    paddingTop: Gap.sm,
    paddingBottom: Gap.xxl,
  },
  multiline: {
    minHeight: 90,
  },
  pickerLabel: {
    fontSize: FontSize.small,
    fontWeight: Font.semibold,
    color: colors.text,
    marginBottom: Gap.sm,
  },
  dateRow: {
    flexDirection: 'row',
    gap: Gap.sm,
    marginBottom: Gap.base,
  },
  dateBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Gap.sm,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.lg,
    paddingHorizontal: Gap.base,
    paddingVertical: 12,
  },
  dateBtnText: {
    fontSize: FontSize.body,
    color: colors.text,
    fontWeight: Font.medium,
  },
  modalBtn: {
    marginTop: Gap.sm,
  },
});

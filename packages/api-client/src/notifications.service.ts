import type { SupabaseClient } from '@supabase/supabase-js';
import type { ApiResponse, Notification } from '@upshot/types';

/**
 * In-app notification feed + device push-token registration.
 *
 * Every row written to `notifications` (by any service, or DB trigger) also
 * fans out to email + push via the send-notification Edge Function. This
 * service is the read/mark side plus push-token upkeep.
 */
export class NotificationsService {
  constructor(private supabase: SupabaseClient) {}

  async getMyNotifications(limit = 50): Promise<ApiResponse<Notification[]>> {
    const { data, error } = await this.supabase
      .from('notifications')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(limit);
    if (error) return { data: null, error: { code: 'FETCH_FAILED', message: error.message } };
    return { data: (data ?? []) as unknown as Notification[], error: null };
  }

  async getUnreadCount(): Promise<ApiResponse<number>> {
    const { count, error } = await this.supabase
      .from('notifications')
      .select('id', { count: 'exact', head: true })
      .eq('is_read', false);
    if (error) return { data: null, error: { code: 'FETCH_FAILED', message: error.message } };
    return { data: count ?? 0, error: null };
  }

  async markRead(id: string): Promise<ApiResponse<null>> {
    const { error } = await this.supabase.from('notifications').update({ is_read: true }).eq('id', id);
    if (error) return { data: null, error: { code: 'UPDATE_FAILED', message: error.message } };
    return { data: null, error: null };
  }

  async markAllRead(): Promise<ApiResponse<null>> {
    const { error } = await this.supabase.from('notifications').update({ is_read: true }).eq('is_read', false);
    if (error) return { data: null, error: { code: 'UPDATE_FAILED', message: error.message } };
    return { data: null, error: null };
  }

  // ── Push tokens ────────────────────────────────────────
  /** Upsert this device's Expo push token for the signed-in user. */
  async registerPushToken(token: string, platform?: string): Promise<ApiResponse<null>> {
    const { data: auth } = await this.supabase.auth.getUser();
    if (!auth.user) return { data: null, error: { code: 'NO_AUTH', message: 'Not signed in' } };
    const { error } = await this.supabase
      .from('push_tokens')
      .upsert(
        { user_id: auth.user.id, token, platform: platform ?? null, updated_at: new Date().toISOString() },
        { onConflict: 'token' },
      );
    if (error) return { data: null, error: { code: 'UPSERT_FAILED', message: error.message } };
    return { data: null, error: null };
  }

  async removePushToken(token: string): Promise<ApiResponse<null>> {
    const { error } = await this.supabase.from('push_tokens').delete().eq('token', token);
    if (error) return { data: null, error: { code: 'DELETE_FAILED', message: error.message } };
    return { data: null, error: null };
  }
}

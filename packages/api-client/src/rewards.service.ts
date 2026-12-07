import type { SupabaseClient } from '@supabase/supabase-js';
import type {
  ApiResponse,
  Reward,
  RewardPayload,
  RewardRedemption,
  RewardRedemptionWithUser,
  RedemptionStatus,
} from '@upshot/types';

/**
 * Rewards catalog + redemptions.
 *
 * People browse active rewards and redeem them with coins (via the atomic
 * redeem_reward RPC, which checks the balance, deducts coins and files the
 * claim). Admins manage the catalog and advance each redemption's status;
 * rejecting one auto-refunds the coins (handled by the DB trigger).
 */
export class RewardsService {
  constructor(private supabase: SupabaseClient) {}

  // ── Catalog ────────────────────────────────────────────
  async getActiveRewards(): Promise<ApiResponse<Reward[]>> {
    const { data, error } = await this.supabase
      .from('rewards')
      .select('*')
      .eq('is_active', true)
      .order('coin_cost', { ascending: true });
    if (error) return { data: null, error: { code: 'FETCH_FAILED', message: error.message } };
    return { data: (data ?? []) as unknown as Reward[], error: null };
  }

  /** Admin: every reward, active or hidden. */
  async getAllRewards(): Promise<ApiResponse<Reward[]>> {
    const { data, error } = await this.supabase
      .from('rewards')
      .select('*')
      .order('created_at', { ascending: false });
    if (error) return { data: null, error: { code: 'FETCH_FAILED', message: error.message } };
    return { data: (data ?? []) as unknown as Reward[], error: null };
  }

  async createReward(payload: RewardPayload): Promise<ApiResponse<Reward>> {
    const { data: auth } = await this.supabase.auth.getUser();
    const { data, error } = await this.supabase
      .from('rewards')
      .insert({ ...payload, created_by: auth.user?.id ?? null })
      .select()
      .single();
    if (error) return { data: null, error: { code: 'CREATE_FAILED', message: error.message } };
    return { data: data as unknown as Reward, error: null };
  }

  async updateReward(id: string, payload: Partial<RewardPayload>): Promise<ApiResponse<Reward>> {
    const { data, error } = await this.supabase
      .from('rewards')
      .update({ ...payload, updated_at: new Date().toISOString() })
      .eq('id', id)
      .select()
      .single();
    if (error) return { data: null, error: { code: 'UPDATE_FAILED', message: error.message } };
    return { data: data as unknown as Reward, error: null };
  }

  async deleteReward(id: string): Promise<ApiResponse<null>> {
    const { error } = await this.supabase.from('rewards').delete().eq('id', id);
    if (error) return { data: null, error: { code: 'DELETE_FAILED', message: error.message } };
    return { data: null, error: null };
  }

  // ── Redemptions ────────────────────────────────────────
  /** Atomic redeem. Returns the new redemption or a friendly error message. */
  async redeem(rewardId: string): Promise<ApiResponse<RewardRedemption>> {
    const { data, error } = await this.supabase.rpc('redeem_reward', { p_reward_id: rewardId });
    if (error) {
      // Surface the RAISE EXCEPTION text (e.g. "Not enough coins") to the UI.
      return { data: null, error: { code: 'REDEEM_FAILED', message: error.message } };
    }
    return { data: data as unknown as RewardRedemption, error: null };
  }

  async getMyRedemptions(): Promise<ApiResponse<RewardRedemption[]>> {
    const { data, error } = await this.supabase
      .from('reward_redemptions')
      .select('*')
      .order('created_at', { ascending: false });
    if (error) return { data: null, error: { code: 'FETCH_FAILED', message: error.message } };
    return { data: (data ?? []) as unknown as RewardRedemption[], error: null };
  }

  /** Admin: every redemption with the requesting user's basic profile. */
  async getAllRedemptions(status?: RedemptionStatus): Promise<ApiResponse<RewardRedemptionWithUser[]>> {
    let query = this.supabase
      .from('reward_redemptions')
      .select('*, user:profiles!reward_redemptions_user_id_fkey(id, full_name, email)')
      .order('created_at', { ascending: false });
    if (status) query = query.eq('status', status);
    const { data, error } = await query;
    if (error) return { data: null, error: { code: 'FETCH_FAILED', message: error.message } };
    return { data: (data ?? []) as unknown as RewardRedemptionWithUser[], error: null };
  }

  /** Admin: advance a redemption. 'rejected' auto-refunds (DB trigger). */
  async setRedemptionStatus(
    id: string,
    status: RedemptionStatus,
    adminNote?: string,
  ): Promise<ApiResponse<RewardRedemption>> {
    const { data, error } = await this.supabase
      .from('reward_redemptions')
      .update({ status, admin_note: adminNote ?? null })
      .eq('id', id)
      .select()
      .single();
    if (error) return { data: null, error: { code: 'UPDATE_FAILED', message: error.message } };
    return { data: data as unknown as RewardRedemption, error: null };
  }
}

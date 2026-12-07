import type { SupabaseClient } from '@supabase/supabase-js';
import type { ApiResponse } from '@upshot/types';

export type UserRole = 'admin' | 'company' | 'people' | 'ambassador' | 'student';

export interface PersonDetail {
  id: string;
  email: string;
  full_name: string | null;
  phone: string | null;
  city: string | null;
  avatar_url: string | null;
  role: string;
  is_active: boolean;
  created_at: string;
}

/**
 * Admin-only account management: change a person's role, suspend/reactivate
 * them, and read their full profile (including the contact details they gave).
 * Content CRUD (events, tasks, rewards, cards) lives on each content service.
 */
export class AdminService {
  constructor(private supabase: SupabaseClient) {}

  /** Full profile row — every detail the person provided. */
  async getPersonDetail(userId: string): Promise<ApiResponse<PersonDetail>> {
    const { data, error } = await this.supabase
      .from('profiles')
      .select('id, email, full_name, phone, city, avatar_url, role, is_active, created_at')
      .eq('id', userId)
      .single();
    if (error) return { data: null, error: { code: 'FETCH_FAILED', message: error.message } };
    return { data: data as unknown as PersonDetail, error: null };
  }

  /** Change a person's role (e.g. demote an ambassador, promote to admin). */
  async setUserRole(userId: string, role: UserRole): Promise<ApiResponse<null>> {
    const { error } = await this.supabase.from('profiles').update({ role }).eq('id', userId);
    if (error) return { data: null, error: { code: 'UPDATE_FAILED', message: error.message } };
    return { data: null, error: null };
  }

  /** Suspend or reactivate an account (soft removal — keeps their history). */
  async setUserActive(userId: string, isActive: boolean): Promise<ApiResponse<null>> {
    const { error } = await this.supabase.from('profiles').update({ is_active: isActive }).eq('id', userId);
    if (error) return { data: null, error: { code: 'UPDATE_FAILED', message: error.message } };
    return { data: null, error: null };
  }
}

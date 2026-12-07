export { getSupabaseClient, resetClients, isSessionPersistenceEnabled } from './client';
export { AuthService } from './auth.service';
export { EventsService } from './events.service';
export { TasksService } from './tasks.service';
export { CoinsService } from './coins.service';
export { AmbassadorService } from './ambassador.service';
export { VerticalsService } from './verticals.service';
export { WorkforceService } from './workforce.service';
export { HostingService } from './hosting.service';
export { UnfilteredService } from './unfiltered.service';
export { CampusCartelService } from './campus-cartel.service';
export { SponsorsService } from './sponsors.service';
export { HomeCardsService } from './home-cards.service';
export { EventSourcesService } from './event-sources.service';
export { StatsService } from './stats.service';
export { RewardsService } from './rewards.service';
export { NotificationsService } from './notifications.service';
export { AdminService } from './admin.service';
export type { AudienceStats } from './stats.service';
export type { CampusCartelStats, CampusCartelMember, CampusCartelStatus } from './campus-cartel.service';
export type { UserRole, PersonDetail } from './admin.service';

import { getSupabaseClient } from './client';
import { AuthService } from './auth.service';
import { EventsService } from './events.service';
import { TasksService } from './tasks.service';
import { CoinsService } from './coins.service';
import { AmbassadorService } from './ambassador.service';
import { VerticalsService } from './verticals.service';
import { WorkforceService } from './workforce.service';
import { HostingService } from './hosting.service';
import { UnfilteredService } from './unfiltered.service';
import { CampusCartelService } from './campus-cartel.service';
import { SponsorsService } from './sponsors.service';
import { HomeCardsService } from './home-cards.service';
import { EventSourcesService } from './event-sources.service';
import { StatsService } from './stats.service';
import { RewardsService } from './rewards.service';
import { NotificationsService } from './notifications.service';
import { AdminService } from './admin.service';

export function createApiClient(supabaseUrl?: string, supabaseAnonKey?: string) {
  const supabase = getSupabaseClient(supabaseUrl, supabaseAnonKey);
  return {
    supabase,
    auth: new AuthService(supabase),
    events: new EventsService(supabase),
    tasks: new TasksService(supabase),
    coins: new CoinsService(supabase),
    ambassadors: new AmbassadorService(supabase),
    verticals: new VerticalsService(supabase),
    workforce: new WorkforceService(supabase),
    hosting: new HostingService(supabase),
    unfiltered: new UnfilteredService(supabase),
    campusCartel: new CampusCartelService(supabase),
    sponsors: new SponsorsService(supabase),
    homeCards: new HomeCardsService(supabase),
    eventSources: new EventSourcesService(supabase),
    stats: new StatsService(supabase),
    rewards: new RewardsService(supabase),
    notifications: new NotificationsService(supabase),
    admin: new AdminService(supabase),
  };
}

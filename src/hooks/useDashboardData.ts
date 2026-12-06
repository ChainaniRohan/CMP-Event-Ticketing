import { useCallback, useEffect, useState } from 'react';
import { APP_CONFIG } from '../lib/config';
import { supabase } from '../lib/supabaseClient';
import { AccessUnauthorizedError, authService, ROLE_PERMISSIONS } from '../services/authService';
import { dashboardService } from '../services/dashboardService';
import { CMP_DATA_UPDATED_EVENT } from '../services/demoRepository';
import type { DashboardOverview } from '../types/entry';

interface UseDashboardDataOptions {
  eventId?: string | null;
  dateFrom?: string | null;
  dateTo?: string | null;
  pollIntervalMs?: number;
}

export function useDashboardData(options: UseDashboardDataOptions = {}) {
  const { eventId = null, dateFrom = null, dateTo = null, pollIntervalMs = 5000 } = options;

  const [data, setData] = useState<DashboardOverview | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [needsUnlock, setNeedsUnlock] = useState<boolean>(
    () => APP_CONFIG.isSupabaseConfigured && !authService.isAnyRoleUnlocked()
  );

  const load = useCallback(
    async (silent = false) => {
      const actor = authService.getCurrentActor();
      if (actor && !ROLE_PERMISSIONS.canViewDashboardAndReports(actor.role)) {
        setNeedsUnlock(false);
        setIsLoading(false);
        return;
      }

      if (APP_CONFIG.isSupabaseConfigured && !authService.isRoleUnlocked('front_office')) {
        setNeedsUnlock(true);
        setIsLoading(false);
        return;
      }

      if (silent) {
        setIsRefreshing(true);
      } else {
        setIsLoading(true);
      }
      setError(null);

      try {
        const overview = await dashboardService.getDashboardOverview(eventId, dateFrom, dateTo);
        setData(overview);
        setNeedsUnlock(false);
      } catch (err) {
        if (err instanceof AccessUnauthorizedError) {
          setNeedsUnlock(true);
          setError(null);
        } else {
          setError(
            err instanceof Error
              ? err.message
              : 'Unable to load live dashboard data.'
          );
        }
      } finally {
        setIsLoading(false);
        setIsRefreshing(false);
      }
    },
    [dateFrom, dateTo, eventId]
  );

  useEffect(() => {
    void load(false);
  }, [load]);

  // Listen to immediate local updates and cross-tab storage changes
  useEffect(() => {
    const handleUpdate = () => {
      void load(true);
    };
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        void load(true);
      }
    };

    window.addEventListener(CMP_DATA_UPDATED_EVENT, handleUpdate);
    window.addEventListener('storage', handleUpdate);
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      window.removeEventListener(CMP_DATA_UPDATED_EVENT, handleUpdate);
      window.removeEventListener('storage', handleUpdate);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [load]);

  // Supabase Realtime subscriptions (when configured & unlocked)
  useEffect(() => {
    if (!APP_CONFIG.isSupabaseConfigured || !supabase || needsUnlock) return;

    const channel = supabase
      .channel('cmp-live-dashboard')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'bookings' },
        () => void load(true)
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'entry_logs' },
        () => void load(true)
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'events' },
        () => void load(true)
      )
      .subscribe();

    return () => {
      void supabase?.removeChannel(channel);
    };
  }, [load, needsUnlock]);

  // Resilient background sync fallback
  useEffect(() => {
    if (needsUnlock || pollIntervalMs <= 0) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void load(true);
      }
    }, pollIntervalMs);

    return () => window.clearInterval(timer);
  }, [load, needsUnlock, pollIntervalMs]);

  return {
    data,
    isLoading,
    isRefreshing,
    error,
    needsUnlock,
    refresh: () => load(true),
    markUnlocked: () => {
      setNeedsUnlock(false);
      void load(false);
    },
  };
}

import { useCallback, useEffect, useState } from 'react';
import { APP_CONFIG } from '../lib/config';
import { bookingService } from '../services/bookingService';
import type { Booking, CreateBookingInput } from '../types/booking';

export function useBooking() {
  const [createdBooking, setCreatedBooking] = useState<Booking | null>(null);
  const [recentDemoBookings, setRecentDemoBookings] = useState<Booking[]>([]);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refreshDemoBookings = useCallback(async () => {
    if (APP_CONFIG.isSupabaseConfigured) return;
    const list = await bookingService.listDemoBookings();
    setRecentDemoBookings(list);
  }, []);

  useEffect(() => {
    void refreshDemoBookings();
  }, [refreshDemoBookings]);

  const submitBooking = useCallback(
    async (input: CreateBookingInput): Promise<Booking | null> => {
      setIsSubmitting(true);
      setError(null);
      try {
        const booking = await bookingService.createBooking(input);
        setCreatedBooking(booking);
        await refreshDemoBookings();
        return booking;
      } catch (err) {
        const message =
          err instanceof Error ? err.message : 'Unable to create booking. Please try again.';
        setError(message);
        throw err;
      } finally {
        setIsSubmitting(false);
      }
    },
    [refreshDemoBookings]
  );

  const clearCreatedBooking = useCallback(() => {
    setCreatedBooking(null);
    setError(null);
  }, []);

  const selectExistingDemoBooking = useCallback((booking: Booking) => {
    setCreatedBooking(booking);
    setError(null);
  }, []);

  const clearAllDemoBookings = useCallback(() => {
    bookingService.clearDemoBookings();
    setCreatedBooking(null);
    setRecentDemoBookings([]);
  }, []);

  return {
    createdBooking,
    recentDemoBookings,
    isSubmitting,
    error,
    setError,
    submitBooking,
    clearCreatedBooking,
    selectExistingDemoBooking,
    clearAllDemoBookings,
    refreshDemoBookings,
  };
}

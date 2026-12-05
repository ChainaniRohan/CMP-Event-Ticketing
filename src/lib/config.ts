export const EVENT_CONFIG = {
  hotelName: 'Hotel CM Park',
  eventName: 'New Year Bash 2027',
  eventDate: '31 December 2026',
  venue: 'Terrace Cafe, Hotel CM Park',
  shortVenue: 'Terrace Cafe',
  currency: 'INR',
  bookingPrefix: 'CMP-2027-',
} as const;

const supabaseUrl = (import.meta.env.VITE_SUPABASE_URL ?? '').trim();
const supabasePublishableKey = (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? '').trim();

export const APP_CONFIG = {
  supabaseUrl,
  supabasePublishableKey,
  isSupabaseConfigured: Boolean(supabaseUrl && supabasePublishableKey),
  mode: supabaseUrl && supabasePublishableKey ? ('production' as const) : ('demo' as const),
};

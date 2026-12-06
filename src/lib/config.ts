export const EVENT_CONFIG = {
  appTitle: 'Hotel CM Park Event Management',
  hotelName: 'Hotel CM Park',
  hotelTagline: 'Rooms, Restaurant, Banquet & Terrace Cafe',
  eventName: 'New Year Bash 2027',
  eventDate: '31 December 2026',
  startTime: '8:00 PM',
  endTime: '1:00 AM',
  eventTiming: '8:00 PM – 1:00 AM',
  venue: 'Terrace Cafe, Hotel CM Park',
  shortVenue: 'Hotel CM Park',
  gateInstruction:
    'Present your QR code at the Hotel CM Park gate for verification and entry. Supports partial or full group entry.',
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

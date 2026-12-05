import type { Booking } from './booking';

export interface EntryLog {
  id: string;
  booking_id: string;
  admitted_now: number;
  entry_time: string;
}

export type VerifyTicketCode =
  | 'FOUND'
  | 'INVALID_INPUT'
  | 'TICKET_NOT_FOUND';

export interface VerifyTicketResult {
  found: boolean;
  code?: string;
  message?: string;
  booking?: Booking;
  remaining_tickets?: number;
  last_entry_time?: string | null;
  entry_logs?: EntryLog[];
}

export type RedeemTicketCode =
  | 'ENTRY_SUCCESSFUL'
  | 'INVALID_INPUT'
  | 'INVALID_QUANTITY'
  | 'TICKET_NOT_FOUND'
  | 'ALREADY_REDEEMED'
  | 'EXCEEDS_REMAINING';

export interface RedeemTicketResult {
  success: boolean;
  code: RedeemTicketCode | string;
  message: string;
  admitted_now?: number;
  remaining_tickets?: number;
  booking?: Booking;
  entry_log?: EntryLog;
  last_entry_time?: string | null;
  entry_logs?: EntryLog[];
}

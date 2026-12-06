-- Migration 0007: Drop legacy V1 bookings_payment_status_check constraint
-- V2.2 migration 0004 dropped chk_bookings_payment_status and added the expanded
-- 8-status chk_bookings_payment_status check constraint, leaving behind the legacy
-- auto-named bookings_payment_status_check ('Paid', 'Pending', 'Partial').
-- Dropping only the legacy constraint unblocks 'Fully Paid', 'Partially Paid',
-- 'Unpaid', 'Discounted', and 'Refunded' statuses while keeping chk_bookings_payment_status active.

ALTER TABLE public.bookings
  DROP CONSTRAINT IF EXISTS bookings_payment_status_check;

-- ============================================================================
-- Hotel CM Park Event Management - Migration 0012
-- Shared Access Code & Session Default Infinite Validity + Optional Expiry
-- ============================================================================

-- 1. Optional code-level expiry timestamp (NULL = infinite / never expires unless Admin sets one)
ALTER TABLE public.shared_access_codes
  ADD COLUMN IF NOT EXISTS code_expires_at TIMESTAMPTZ NULL;

-- 2. Allow shared access sessions to live infinitely (expires_at = NULL) when no expiry is set
ALTER TABLE public.shared_access_sessions
  ALTER COLUMN expires_at DROP NOT NULL;

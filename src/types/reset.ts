export interface ResetEventPreviewItem {
  id: string;
  name: string;
  event_date: string;
  status: string;
  capacity: number | null;
  ticket_price: number | null;
  booking_count: number;
  lead_count: number;
}

export interface ResetDataPreview {
  counts: {
    bookings: number;
    payment_transactions: number;
    entry_logs: number;
    entry_reversals: number;
    guest_checkouts: number;
    potential_customers: number;
    lead_call_history: number;
    qa_events: number;
  };
  qa_events: ResetEventPreviewItem[];
  preserved_events: ResetEventPreviewItem[];
  staff_preserved: number;
  previewed_at: string;
}

export interface ResetExecutionResult {
  success: boolean;
  already_clean: boolean;
  deleted: {
    lead_call_history: number;
    potential_customers: number;
    entry_reversals: number;
    guest_checkouts: number;
    payment_transactions: number;
    entry_logs: number;
    bookings: number;
    qa_events: number;
  };
  deleted_event_names: string[];
  preserved_event_names: string[];
  staff_preserved: number;
  executed_at: string;
}

// The data passed between the site and the reservation server.
export const LOOKUP_TOOL = 'lookup_restaurant_info';
export const RESERVATION_TOOL = 'request_reservation';
export const DEFAULT_TTL_MS = 120_000;
export const SESSION_TAG_HEADER = 'X-Quillfish-Session';
export const REFERENCE_HEADER = 'X-Quillfish-Reference';

export interface ServiceSlot {
  date: string;
  time: string;
}

export interface Details extends ServiceSlot {
  partySize: number;
}

export interface SessionStatus {
  approvalTtlMs: number;
  sessionTag: string;
}

export interface Proposal {
  id: string;
  details: Details;
  expiresAt: number;
}

export interface RecordedRequest {
  id: string;
  proposalId: string;
  // The page's own name for the proposal. It matches a request whose proposal reply was lost.
  reference?: string;
  details: Details;
  message: string;
}

export type RefusalCode =
  | 'invalid_details' | 'time_unavailable' | 'not_approved' | 'approval_expired'
  | 'not_this_session' | 'details_changed' | 'stopped' | 'declined' | 'limit_reached' | 'too_many_sessions';

export interface Refusal {
  code: RefusalCode;
  message: string;
  alternatives?: ServiceSlot[];
  // The details could not be read, have passed or say AM for PM, so the caller may have written them wrongly.
  correctable?: true;
}

export type Decision = { status: 'approved' | 'declined' | 'stopped' } |
  { status: 'recorded'; request: RecordedRequest };

// In-memory visitor sessions and the synchronous reservation commit.
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { Decision, Details, Proposal, RecordedRequest, Refusal, ServiceSlot } from '../shared/reservations.ts';
import { calendarDate, restaurantTime, stillAhead } from '../shared/restaurantTime.ts';
import type { RestaurantTime } from '../shared/restaurantTime.ts';
import { recorded, refusal, slotRefusal, timePassed, unreadDetails, wrongDetail } from '../src/chat/words.ts';
import { serviceTimes } from './data.ts';

export const IDLE_MS = 30 * 60_000;
const MAX_SESSIONS = 256;
const MAX_REQUESTS = 3;
const MAX_OPEN = 10;
const MAX_PROPOSALS = 64;
const MAX_REFERENCES = 64;
const ALTERNATIVE_DAYS = 7;

export const reservationSchema = z.strictObject({
  date: z.iso.date().describe('The day of the table as YYYY-MM-DD.'),
  time: z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/).describe('The start time as 24-hour HH:MM. 6 PM is 18:00.'),
  partySize: z.number().int().min(1).max(6).describe('How many people, as a whole number from 1 to 6.'),
});

// Input: details from a caller. Output: the details, or a refusal that names each one that could not be read.
export function readDetails(input: unknown): Details | Refusal {
  const parsed = reservationSchema.safeParse(input);
  if (parsed.success) {
    return parsed.data;
  }
  const named = parsed.error.issues.map(({ code, path: [key] }) =>
    key === 'date' || key === 'time' || key === 'partySize' ? wrongDetail[key]
      : code === 'unrecognized_keys' ? wrongDetail.other : undefined);
  // A party of 8 is the visitor's own number, not a slip in how the call was written.
  const outOfRange = parsed.error.issues.some(({ code, path: [key] }) =>
    key === 'partySize' && (code === 'too_small' || code === 'too_big'));
  return unreadDetails([...new Set(named.filter((line) => line !== undefined))], !outOfRange);
}

// Why no table can be asked for at this time: it has passed, the day is closed, or no service starts then.
function slotIssue(slot: ServiceSlot, now: RestaurantTime): Refusal | undefined {
  const starts = serviceTimes(slot.date);
  const passed = !stillAhead(slot.date, slot.time, now);
  return passed || !starts.includes(slot.time) ? slotRefusal(slot, starts, passed) : undefined;
}

type Entry = Proposal & {
  reference?: string;
  status: 'pending' | 'approved' | 'declined' | 'stopped';
  request?: RecordedRequest;
};
type Session = {
  tag: string;
  touched: number;
  proposals: Map<string, Entry>;
  // The proposal each of the page's references stands for. Null means Stop arrived first.
  // They stay until the session ends, because a forgotten Stop would let a late proposal through.
  references: Map<string, string | null>;
  requests: RecordedRequest[];
  expiry?: ReturnType<typeof setTimeout>;
};
export type Availability = (date: string, time: string) => number | undefined;

function open(entry: Entry, now: number): boolean {
  return !entry.request && entry.expiresAt > now && (entry.status === 'pending' || entry.status === 'approved');
}

function sameDetails(a: Details, b: Details): boolean {
  return a.date === b.date && a.time === b.time && a.partySize === b.partySize;
}

export class Store {
  readonly lifetime: number;
  private readonly sessions = new Map<string, Session>();
  private readonly clock: () => number;
  private readonly capacity: Availability;

  constructor(clock: () => number, lifetime: number, capacity: Availability = () => undefined) {
    this.clock = clock;
    this.lifetime = lifetime;
    this.capacity = capacity;
  }

  private session(id: string | undefined, now = this.clock()): Session | undefined {
    const session = id ? this.sessions.get(id) : undefined;
    if (!session || !id) {
      return;
    }
    if (now - session.touched >= IDLE_MS) {
      this.remove(id, session);
      return;
    }
    session.touched = now;
    return session;
  }

  private remove(id: string, session: Session) {
    clearTimeout(session.expiry);
    this.sessions.delete(id);
  }

  private scheduleExpiry(id: string, session: Session, delay: number) {
    session.expiry = setTimeout(() => {
      const remaining = IDLE_MS - (this.clock() - session.touched);
      if (remaining > 0) {
        this.scheduleExpiry(id, session, remaining);
      } else {
        this.remove(id, session);
      }
    }, delay).unref();
  }

  close() {
    for (const [id, session] of this.sessions) {
      this.remove(id, session);
    }
  }

  start(id: string | undefined): { id: string; tag: string; created: boolean } | Refusal {
    const now = this.clock();
    const existing = this.session(id, now);
    if (id && existing) {
      return { id, tag: existing.tag, created: false };
    }
    for (const [key, session] of this.sessions) {
      if (now - session.touched >= IDLE_MS) {
        this.remove(key, session);
      }
    }
    if (this.sessions.size >= MAX_SESSIONS) {
      return refusal('limit_reached');
    }
    const newId = randomUUID();
    const session: Session = {
      tag: randomUUID(), touched: now, proposals: new Map(), references: new Map(), requests: [],
    };
    this.sessions.set(newId, session);
    this.scheduleExpiry(newId, session, IDLE_MS);
    return { id: newId, tag: session.tag, created: true };
  }

  list(id: string | undefined, expectedTag?: string): RecordedRequest[] | Refusal {
    const session = this.session(id);
    return !session || (expectedTag !== undefined && session.tag !== expectedTag)
      ? refusal('not_this_session') : session.requests.slice();
  }

  private hasTable(session: Session, date: string, time: string): boolean {
    const taken = session.requests.filter((request) => request.details.date === date && request.details.time === time);
    return taken.length < (this.capacity(date, time) ?? 1);
  }

  private alternatives(session: Session, date: string, now: RestaurantTime): ServiceSlot[] {
    const day = calendarDate(date < now.date ? now.date : date);
    for (let offset = 0; offset <= ALTERNATIVE_DAYS && day.getUTCFullYear() <= 9999; offset += 1) {
      const candidate = day.toISOString().slice(0, 10);
      const slots = serviceTimes(candidate).filter((time) =>
        stillAhead(candidate, time, now) && this.hasTable(session, candidate, time));
      if (slots.length) {
        return slots.slice(0, 3).map((time) => ({ date: candidate, time }));
      }
      day.setUTCDate(day.getUTCDate() + 1);
    }
    return [];
  }

  private availability(session: Session, { date, time }: ServiceSlot, now: RestaurantTime): Refusal | undefined {
    const ahead = stillAhead(date, time, now);
    if (!ahead || !this.hasTable(session, date, time)) {
      const issue = refusal('time_unavailable', this.alternatives(session, date, now));
      return ahead ? issue : { ...issue, message: timePassed };
    }
  }

  propose(id: string | undefined, input: unknown, expectedTag?: string, reference?: string): Proposal | Refusal {
    const now = this.clock();
    const session = this.session(id, now);
    // The cookie selects the session. The public tag can only reject a proposal from an older turn.
    if (!session || (expectedTag !== undefined && session.tag !== expectedTag)) {
      return refusal('not_this_session');
    }
    const details = readDetails(input);
    if ('code' in details) {
      return details;
    }
    const used = reference === undefined ? undefined : session.references.get(reference);
    if (used !== undefined) {
      const entry = used === null ? undefined : session.proposals.get(used);
      if (!entry || entry.status === 'stopped') {
        return refusal('stopped');
      }
      return sameDetails(entry.details, details)
        ? { id: entry.id, details: entry.details, expiresAt: entry.expiresAt } : refusal('details_changed');
    }
    // The page names every proposal it draws a card for. Once the cap is used, give it none, so that no card asks
    // for an approval that commit would refuse. commit still enforces the cap for every caller.
    if (reference !== undefined && session.requests.length >= MAX_REQUESTS) {
      return refusal('limit_reached');
    }
    const local = restaurantTime(new Date(now));
    const error = slotIssue(details, local) ?? this.availability(session, details, local);
    if (error) {
      return error;
    }
    const entries = [...session.proposals.values()];
    if (entries.filter((entry) => open(entry, now)).length >= MAX_OPEN) {
      return refusal('limit_reached');
    }
    if (reference !== undefined && session.references.size >= MAX_REFERENCES) {
      return refusal('limit_reached');
    }
    if (entries.length >= MAX_PROPOSALS) {
      const oldest = entries.find((entry) => !entry.request && !open(entry, now));
      if (oldest) {
        session.proposals.delete(oldest.id);
      }
    }
    const proposal = { id: randomUUID(), details, expiresAt: now + this.lifetime };
    session.proposals.set(proposal.id, { ...proposal, reference, status: 'pending' });
    if (reference !== undefined) {
      session.references.set(reference, proposal.id);
    }
    return proposal;
  }

  // The page may stop a proposal whose reply it never saw, or one that has not arrived yet.
  stopReference(id: string | undefined, reference: string, expectedTag: string | undefined): Decision | Refusal {
    const session = this.session(id);
    if (!session || session.tag !== expectedTag) {
      return refusal('not_this_session');
    }
    const used = session.references.get(reference);
    if (used && session.proposals.has(used)) {
      return this.decide(id, used, 'stop');
    }
    if (used === undefined) {
      if (session.references.size >= MAX_REFERENCES) {
        return refusal('limit_reached');
      }
      session.references.set(reference, null);
    }
    return { status: 'stopped' };
  }

  decide(id: string | undefined, proposalId: string, action: 'approve' | 'decline' | 'stop'): Decision | Refusal {
    const now = this.clock();
    const entry = this.session(id, now)?.proposals.get(proposalId);
    if (!entry) {
      return refusal('not_this_session');
    }
    if (entry.request) {
      return { status: 'recorded', request: entry.request };
    }
    if (action === 'stop') {
      entry.status = 'stopped';
      return { status: 'stopped' };
    }
    if (entry.status === 'stopped') {
      return refusal('stopped');
    }
    if (entry.status === 'declined') {
      return action === 'decline' ? { status: 'declined' } : refusal('declined');
    }
    if (entry.expiresAt <= now) {
      return refusal('approval_expired');
    }
    entry.status = action === 'approve' ? 'approved' : 'declined';
    return { status: entry.status };
  }

  commit(id: string | undefined, proposalId: string | undefined, details: Details): RecordedRequest | Refusal {
    const now = this.clock();
    const session = this.session(id, now);
    if (!proposalId) {
      return refusal('not_approved');
    }
    const entry = session?.proposals.get(proposalId);
    if (!session || !entry) {
      return refusal('not_this_session');
    }
    if (entry.request) {
      return sameDetails(entry.details, details) ? entry.request : refusal('details_changed');
    }
    if (entry.status === 'stopped' || entry.status === 'declined') {
      return refusal(entry.status);
    }
    if (entry.status !== 'approved') {
      return refusal('not_approved');
    }
    if (entry.expiresAt <= now) {
      return refusal('approval_expired');
    }
    const read = readDetails(details);
    if ('code' in read) {
      return read;
    }
    const local = restaurantTime(new Date(now));
    if (!sameDetails(entry.details, read)) {
      return slotIssue(read, local) ?? refusal('details_changed');
    }
    // The approved time was in service when it was proposed. If it has passed since, this offers other times.
    const error = this.availability(session, read, local);
    if (error) {
      return error;
    }
    if (session.requests.length >= MAX_REQUESTS) {
      return refusal('limit_reached');
    }
    const { reference } = entry;
    const request = {
      id: randomUUID(), proposalId, ...(reference !== undefined && { reference }), details: entry.details, message: recorded,
    };
    entry.request = request;
    session.requests.push(request);
    return request;
  }
}

// The approval gate's visitor card and the race between Stop and the server commit.
import type { ApprovalAnswer, ApprovalRequest, ApprovalUpdate, ToolCall } from '@tensorpass/aiconnect';
import { RESERVATION_TOOL } from '../../shared/reservations.ts';
import type { Proposal, RecordedRequest } from '../../shared/reservations.ts';
import type { SiteApi } from './siteApi.ts';
import type { RunTranscript } from './transcript.ts';
import type { ReservationIssue } from './words.ts';
import {
  alreadyRecorded, decisionFailed, interrupted, proposalFailed, refusal,
  stopChecking, stopped, stopUnconfirmed,
} from './words.ts';

export interface ApprovalCard {
  proposal: Proposal;
  disclosure: string;
  status: 'pending' | 'sending' | 'approved' | 'declined' | 'expired' | 'stopped' | 'closed';
}

export interface ApprovalView {
  card: (card: Omit<ApprovalCard, 'disclosure'>) => void;
  notice: (message: string) => void;
  sessionLost: () => void;
}

// One proposal the page sent. Its reply may never arrive, so Stop names it by the page's own reference.
type Attempt = {
  call: ToolCall;
  proposal?: Proposal;
  receipt?: RecordedRequest;
};

type Waiting = {
  call: ToolCall;
  proposal: Proposal;
  resolve: (answer: ApprovalAnswer) => void;
  status: ApprovalCard['status'];
};

export class VisitorApproval {
  readonly approved = new Map<string, string>();
  // Results the page already holds for a call. The tool source returns them without calling the server.
  readonly settled = new Map<string, ReservationIssue | RecordedRequest>();
  private readonly api: SiteApi;
  private readonly view: ApprovalView;
  private readonly transcript: RunTranscript;
  private readonly signal: AbortSignal;
  private readonly attempts = new Map<string, Attempt>();
  private sessionTag = '';
  private pendingCall?: ToolCall;
  private waiting?: Waiting;

  constructor(api: SiteApi, view: ApprovalView, transcript: RunTranscript, signal: AbortSignal) {
    this.api = api;
    this.view = view;
    this.transcript = transcript;
    this.signal = signal;
  }

  private async propose(call: ToolCall): Promise<Proposal | ReservationIssue> {
    const reference = crypto.randomUUID();
    const attempt: Attempt = { call };
    this.attempts.set(reference, attempt);
    try {
      const result = await this.api.propose(call.arguments, this.sessionTag, reference);
      if ('code' in result) {
        this.attempts.delete(reference);
      } else {
        attempt.proposal = result;
      }
      return result;
    } catch {
      return { code: 'proposal_check_failed', message: proposalFailed };
    }
  }

  async ask({ call, signal }: ApprovalRequest, sessionTag: string): Promise<ApprovalAnswer> {
    if (call.name !== RESERVATION_TOOL) {
      return 'decline';
    }
    this.sessionTag = sessionTag;
    this.pendingCall = call;
    const proposal = await this.propose(call);
    if (signal?.aborted || this.signal.aborted || this.pendingCall !== call) {
      return 'decline';
    }
    if ('code' in proposal) {
      return this.settle(call, proposal);
    }
    return new Promise((resolve) => {
      const waiting: Waiting = { call, proposal, status: 'pending', resolve: finish };
      const abort = () => finish('decline');
      function finish(answer: ApprovalAnswer) {
        signal?.removeEventListener('abort', abort);
        resolve(answer);
      }
      this.waiting = waiting;
      signal?.addEventListener('abort', abort, { once: true });
      this.view.card({ proposal, status: 'pending' });
    });
  }

  private settle(call: ToolCall, result: ReservationIssue | RecordedRequest): ApprovalAnswer {
    // The SDK gate has no custom result. This lets it collect the local refusal or receipt from siteTools.
    // No approval pointer is attached to this call.
    this.settled.set(call.id, result);
    return 'approve';
  }

  // A receipt the page holds stands, whatever happens to a later Stop or lookup.
  received(call: ToolCall, receipt: RecordedRequest) {
    for (const attempt of this.attempts.values()) {
      if (attempt.call.id === call.id) {
        attempt.receipt = receipt;
      }
    }
  }

  async choose(id: string, action: 'approve' | 'decline') {
    const waiting = this.waiting;
    if (this.signal.aborted || !waiting || waiting.proposal.id !== id || waiting.status !== 'pending') {
      return;
    }
    waiting.status = 'sending';
    this.view.card({ proposal: waiting.proposal, status: 'sending' });
    let answer: ApprovalAnswer = 'decline';
    try {
      const result = await this.api.decide(id, action);
      if (this.waiting !== waiting || this.signal.aborted) {
        return;
      }
      if ('code' in result) {
        waiting.status = result.code === 'approval_expired' ? 'expired' : 'closed';
        answer = this.settle(waiting.call, result);
      } else if (result.status === 'recorded') {
        waiting.status = 'approved';
        this.received(waiting.call, result.request);
        this.view.notice(alreadyRecorded);
        answer = this.settle(waiting.call, result.request);
      } else if (action === 'approve' && result.status === 'approved') {
        this.approved.set(waiting.call.id, id);
        answer = 'approve';
      }
    } catch {
      if (this.waiting === waiting && !this.signal.aborted) {
        waiting.status = 'closed';
        answer = this.settle(waiting.call, { code: 'decision_check_failed', message: decisionFailed });
      }
    } finally {
      waiting.resolve(answer);
    }
  }

  updated(call: ToolCall, update: ApprovalUpdate) {
    if (this.pendingCall !== call || this.signal.aborted) {
      return;
    }
    this.pendingCall = undefined;
    const waiting = this.waiting;
    if (!waiting) {
      if (update.status === 'expired') {
        this.view.notice(refusal('approval_expired').message);
      }
      return;
    }
    this.waiting = undefined;
    waiting.resolve('decline');
    let status = waiting.status;
    if (status === 'pending' || status === 'sending') {
      status = update.status === 'expired' || update.status === 'approved' ? update.status : 'declined';
    }
    this.view.card({ proposal: waiting.proposal, status });
    if (status === 'expired') {
      this.view.notice(refusal('approval_expired').message);
    } else if (status === 'declined') {
      this.view.notice(refusal('declined').message);
    }
  }

  close() {
    const waiting = this.waiting;
    if (waiting && !this.signal.aborted) {
      this.waiting = undefined;
      waiting.resolve('decline');
      this.view.card({ proposal: waiting.proposal, status: 'closed' });
    }
  }

  async stop() {
    const waiting = this.waiting;
    this.pendingCall = undefined;
    this.waiting = undefined;
    if (waiting) {
      waiting.resolve('decline');
      if (waiting.status !== 'approved') {
        this.view.card({ proposal: waiting.proposal, status: 'sending' });
      }
    }
    const entries = [...this.attempts];
    let sessionLost = false;
    const results = await Promise.all(entries.map(async ([reference]) => {
      try {
        const result = await this.api.stop(reference, this.sessionTag);
        sessionLost ||= 'code' in result && result.code === 'not_this_session';
        return 'code' in result ? null : result;
      } catch {
        return null;
      }
    }));
    const missing = entries.some(([, { receipt }], index) => !results[index] && !receipt);
    if (missing && !sessionLost) {
      this.view.notice(stopChecking);
    }
    const requests = missing && !sessionLost ? await this.readRequests() : [];
    // Another session cannot say what became of this one's request, so report nothing.
    if (sessionLost || !requests) {
      this.view.sessionLost();
      return;
    }
    let found = false;
    let unconfirmed = false;
    for (const [index, [reference, { proposal, call, receipt }]] of entries.entries()) {
      const result = results[index];
      const request = receipt ?? (result?.status === 'recorded' ? result.request :
        requests.find((item) => item.reference === reference));
      found ||= Boolean(request);
      unconfirmed ||= !result && !request;
      const message = request ? JSON.stringify(request) : result ? refusal('stopped').message : interrupted;
      this.transcript.result(call, message);
      if (proposal) {
        this.view.card({ proposal, status: request ? 'approved' : result ? 'stopped' : 'closed' });
      }
    }
    if (found) {
      this.view.notice(alreadyRecorded);
    }
    this.view.notice(unconfirmed ? stopUnconfirmed : stopped);
  }

  // Null means the session has gone.
  private async readRequests(): Promise<RecordedRequest[] | null> {
    try {
      const result = await this.api.requests(this.sessionTag);
      return !('code' in result) ? result.requests : result.code === 'not_this_session' ? null : [];
    } catch {
      return [];
    }
  }
}

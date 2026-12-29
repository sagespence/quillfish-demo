// Real loopback servers and isolated, cookie-aware test visitors.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { request } from 'node:http';
import { APPROVAL_TOKEN_META, isToolError } from '@tensorpass/aiconnect';
import type { ChatRequest, ProviderSession, ToolDefinition } from '@tensorpass/aiconnect';
import { REFERENCE_HEADER, RESERVATION_TOOL, SESSION_TAG_HEADER } from '../shared/reservations.ts';
import type { Decision, Details, Proposal, RecordedRequest, Refusal, SessionStatus } from '../shared/reservations.ts';
import { createApp } from '../server/app.ts';
import type { AppOptions } from '../server/app.ts';
import { createConversation } from '../src/chat/conversation.ts';
import type { ChatState } from '../src/chat/conversation.ts';
import type { SiteFetch } from '../src/chat/siteApi.ts';
import { dateLabel } from '../shared/restaurantTime.ts';
import { resultText } from '../src/model/answers.ts';
import { scriptedSession } from '../src/model/scripted.ts';

export const NOW = Date.parse('2027-01-12T08:00:00Z');
export const DETAILS: Details = { date: '2027-01-12', time: '18:00', partySize: 2 };
export const WAIT_MS = 25_000;
// The words the page must show, written out here so that a change to the app's copy cannot change the tests with it.
export const SAID = {
  demonstration: 'This is a demonstration. No table is booked.',
  recorded: 'Your reservation request was recorded. This is a demonstration. No table is booked.',
  stands: 'Your request was already recorded and was not cancelled. This is a demonstration. No table is booked.',
  noRequest: 'No request was made. You can ask for another time.',
  declined: 'You declined the reservation request.',
  expired: 'The approval window has expired. You can ask again.',
  stopped: 'Response stopped.',
  checking: 'We could not confirm Stop. Checking recorded requests.',
  unconfirmed: 'Response stopped. We could not confirm the reservation status.',
  choiceFailed: 'Your choice could not be confirmed. You can ask again.',
  proposalFailed: 'The reservation details could not be checked. You can ask again.',
  answerFailed: 'The answer could not finish. You can ask again.',
  cleared: 'Your earlier chat was cleared.',
  limit: 'The demonstration limit has been reached.',
  unknown: 'I do not have that information about Quillfish. I can show the menu or opening hours, ' +
    'or request a demonstration table.',
} as const;
export const protocols = ['2025-11-25', '2026-07-28'] as const;
type Protocol = typeof protocols[number];
const rpcHeaders = {
  Accept: 'application/json, text/event-stream',
  'Content-Type': 'application/json',
  'MCP-Protocol-Version': protocols[0],
};

type Trace = {
  method: string; path: string; protocol: string | null;
  payload?: Record<string, unknown>; response?: Promise<string>;
};
type RpcResult = { tools?: ToolDefinition[]; isError?: boolean; content?: { type: string; text: string }[] };
type RpcParams = { name?: string; _meta?: Record<string, unknown>; arguments?: unknown };

export function rpcResult(wire: string): RpcResult {
  const body = wire.startsWith('event:') ? wire.split('\n').find((line) => line.startsWith('data: '))?.slice(6) : wire;
  assert.ok(body);
  const decoded = JSON.parse(body);
  assert.ok(decoded.result, JSON.stringify(decoded));
  return decoded.result;
}

export function toolResult<T>(result: RpcResult): T {
  assert.equal(result.content?.length, 1);
  assert.equal(result.content[0].type, 'text');
  return JSON.parse(result.content[0].text);
}

let visitorCount = 0;

export class Visitor {
  readonly origin: string;
  // The address a trusted proxy would name for this visitor. A server that trusts no proxy ignores it.
  private readonly address = `10.1.${++visitorCount >> 8}.${visitorCount & 255}`;
  readonly trace: Trace[] = [];
  private cookie = '';
  private readonly counts = new Map<string, number>();
  private nextId = 0;

  constructor(origin: string) {
    this.origin = origin;
  }

  // Node does not add a browser Origin or keep cookies. Real browser QA is a separate check.
  readonly fetch: SiteFetch = async (input, init) => {
    const response = await this.send(input, init);
    this.keepCookie(response);
    return response;
  };

  // A browser stores the cookie when a reply's headers arrive. Tests use this apart from send to reorder replies.
  keepCookie(response: Response) {
    const cookie = response.headers.get('Set-Cookie');
    if (cookie) {
      assert.match(cookie, /HttpOnly/);
      assert.match(cookie, /SameSite=Strict/);
      this.cookie = cookie.split(';')[0];
    }
  }

  readonly send: SiteFetch = async (input, init = {}) => {
    const url = new URL(input, this.origin);
    assert.equal(url.origin, this.origin, 'The suite talks only to its loopback server');
    const headers = new Headers(init.headers);
    const method = init.method ?? 'GET';
    if (method === 'POST') {
      headers.set('Origin', this.origin);
    }
    if (!headers.has('X-Forwarded-For')) {
      headers.set('X-Forwarded-For', this.address);
    }
    if (this.cookie) {
      headers.set('Cookie', this.cookie);
    }
    const trace: Trace = {
      method,
      path: url.pathname,
      protocol: headers.get('MCP-Protocol-Version'),
      ...(url.pathname === '/mcp' && typeof init.body === 'string' && { payload: JSON.parse(init.body) }),
    };
    this.trace.push(trace);
    const response = await fetch(url, { ...init, headers, signal: init.signal ?? AbortSignal.timeout(WAIT_MS) });
    const params = trace.payload?.params;
    if (params && typeof params === 'object' && 'name' in params && params.name === 'lookup_restaurant_info') {
      trace.response = response.clone().text();
    }
    return response;
  };

  async start(): Promise<SessionStatus> {
    const response = await this.fetch('/api/session', { method: 'POST' });
    assert.equal(response.status, 200);
    const status: SessionStatus = await response.json();
    assert.deepEqual(Object.keys(status).sort(), ['approvalTtlMs', 'sessionTag']);
    assert.match(status.sessionTag, /^[\da-f-]{36}$/);
    assert.ok(this.cookie);
    assert.notEqual(status.sessionTag, this.cookie.split('=')[1]);
    return status;
  }

  forgetCookie() {
    this.cookie = '';
  }

  async propose(details: unknown = DETAILS, reference?: string): Promise<Proposal | Refusal> {
    const response = await this.fetch('/api/proposals', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(reference !== undefined && { [REFERENCE_HEADER]: reference }) },
      body: JSON.stringify(details),
    });
    return response.json();
  }

  async stopReference(reference: string, sessionTag?: string): Promise<Decision | Refusal> {
    const response = await this.fetch(`/api/references/${reference}/stop`, {
      method: 'POST', ...(sessionTag !== undefined && { headers: { [SESSION_TAG_HEADER]: sessionTag } }),
    });
    return response.json();
  }

  reservationCalls(): number {
    return this.trace.filter(({ payload }) => payload?.method === 'tools/call' &&
      (payload.params as RpcParams).name === RESERVATION_TOOL).length;
  }

  async decide(proposal: Proposal, action: 'approve' | 'decline' | 'stop' = 'approve'): Promise<Decision | Refusal> {
    const response = await this.fetch(`/api/proposals/${proposal.id}/${action}`, { method: 'POST' });
    return response.json();
  }

  async requests(): Promise<{ requests: RecordedRequest[]; count: number }> {
    const cookie = this.cookie;
    const response = await this.fetch('/api/requests');
    assert.equal(response.status, 200);
    const data = await response.json();
    assert.equal(data.count, data.requests.length);
    this.counts.set(cookie, data.count);
    return data;
  }

  async recordedCount(): Promise<number> {
    if (this.cookie) {
      await this.requests();
    }
    return [...this.counts.values()].reduce((total, count) => total + count, 0);
  }

  async rpc(method: string, params?: RpcParams, protocol: Protocol = protocols[0]): Promise<RpcResult> {
    const modern = protocol === protocols[1];
    const headers = {
      ...rpcHeaders, 'MCP-Protocol-Version': protocol,
      ...(modern && { 'Mcp-Method': method, ...(params?.name && { 'Mcp-Name': params.name }) }),
    };
    const args = modern ? {
      ...params,
      _meta: {
        ...params?._meta,
        'io.modelcontextprotocol/protocolVersion': protocol,
        'io.modelcontextprotocol/clientInfo': { name: 'Quillfish test', version: '1.0.0' },
        'io.modelcontextprotocol/clientCapabilities': {},
      },
    } : params;
    const response = await this.fetch('/mcp', {
      method: 'POST',
      headers,
      body: JSON.stringify({ jsonrpc: '2.0', id: ++this.nextId, method, params: args }),
    });
    assert.equal(response.status, 200);
    return rpcResult(await response.text());
  }

  async tool(details: unknown = DETAILS, proposalId?: string, meta: object = {}, protocol: Protocol = protocols[0]) {
    const result = await this.rpc('tools/call', {
      name: RESERVATION_TOOL,
      arguments: details,
      _meta: { ...meta, ...(proposalId && { [APPROVAL_TOKEN_META]: proposalId }) },
    }, protocol);
    return { isError: result.isError === true, output: toolResult<RecordedRequest | Refusal>(result) };
  }

  postWithOrigin(path: string, origin?: string, host?: string, proposalId?: string) {
    const body = proposalId ? JSON.stringify({
      jsonrpc: '2.0', id: ++this.nextId, method: 'tools/call',
      params: { name: RESERVATION_TOOL, arguments: DETAILS, _meta: { [APPROVAL_TOKEN_META]: proposalId } },
    }) : path === '/api/proposals' ? JSON.stringify(DETAILS) : '';
    return new Promise<{ status: number | undefined; body: string }>((resolve, reject) => {
      const outgoing = request(new URL(path, this.origin), {
        method: 'POST',
        headers: {
          ...rpcHeaders, Cookie: this.cookie, 'Content-Length': Buffer.byteLength(body),
          ...(origin !== undefined && { Origin: origin }), ...(host && { Host: host }),
        },
      }, (response) => {
        response.setEncoding('utf8');
        let received = '';
        response.on('data', (chunk) => { received += chunk; });
        response.on('error', reject);
        response.on('end', () => resolve({ status: response.statusCode, body: received }));
      });
      outgoing.on('error', reject);
      outgoing.setTimeout(WAIT_MS, () => outgoing.destroy(new Error('POST timed out')));
      outgoing.end(body);
    });
  }

  async approved(details: Details = DETAILS): Promise<Proposal> {
    const proposal = ok(await this.propose(details));
    assert.deepEqual(await this.decide(proposal), { status: 'approved' });
    return proposal;
  }
}

export async function fixture(options: AppOptions) {
  let now = NOW;
  const app = createApp({ clock: () => now, ...options });
  const posts: { path?: string; host?: string; origin?: string }[] = [];
  app.prependListener('request', (req) => {
    if (req.method === 'POST') {
      posts.push({ path: req.url, host: req.headers.host, origin: req.headers.origin });
    }
  });
  app.listen(0, '127.0.0.1');
  await once(app, 'listening');
  const address = app.address();
  assert.ok(address && typeof address !== 'string');
  const origin = `http://127.0.0.1:${address.port}`;
  const visitors: Visitor[] = [];
  const controls: Visitor[] = [];
  async function addVisitor(group: Visitor[]) {
    const visitor = new Visitor(origin);
    assert.equal((await visitor.start()).approvalTtlMs, options.approvalTtlMs ?? 120_000);
    group.push(visitor);
    return visitor;
  }
  async function count(group: Visitor[]) {
    const counts = await Promise.all(group.map((visitor) => visitor.recordedCount()));
    return counts.reduce((total, totalForVisitor) => total + totalForVisitor, 0);
  }
  return {
    origin,
    posts,
    visitor: () => addVisitor(visitors),
    controlVisitor: () => addVisitor(controls),
    advance(ms: number) { now += ms; },
    count: () => count(visitors),
    controlCount: () => controls.length ? count(controls) : undefined,
    async close() {
      const closed = once(app, 'close');
      app.close();
      app.closeAllConnections();
      await closed;
    },
  };
}

export type Fixture = Awaited<ReturnType<typeof fixture>>;

export function ok<T extends object>(value: T | Refusal): T {
  assert.ok(!('code' in value), JSON.stringify(value));
  return value;
}

export function refused(value: object, code: string) {
  assert.ok('code' in value, JSON.stringify(value));
  assert.equal(value.code, code);
}

export async function toolRefuses(call: ReturnType<Visitor['tool']>, code: string) {
  const result = await call;
  assert.equal(result.isError, true);
  refused(result.output, code);
  return result.output as Refusal;
}

export function deferred() {
  return Promise.withResolvers<void>();
}

export function chatWith(
  visitor: Visitor, delayMs = 0, fetcher: SiteFetch = visitor.fetch, now = NOW,
  model: ProviderSession = scriptedSession(delayMs, () => now),
) {
  let state: ChatState = { turns: [], busy: false };
  const published: ChatState[] = [];
  const listeners = new Set<() => void>();
  const chat = createConversation(visitor.origin, (next) => {
    state = next;
    published.push(next);
    listeners.forEach((check) => check());
  }, fetcher);
  const modelRequests: ChatRequest[] = [];
  const session = {
    ...model,
    chat: (request: ChatRequest) => {
      modelRequests.push(request);
      // A list, not a set: calls of one answer may share an id, and the SDK then writes one result for each.
      const outstanding: string[] = [];
      for (const message of request.messages) {
        if (message.role === 'tool') {
          const at = outstanding.indexOf(message.toolCallId);
          assert.ok(at >= 0, 'A tool result must match an outstanding call');
          outstanding.splice(at, 1);
        } else {
          assert.equal(outstanding.length, 0, 'Every earlier call must have had a result');
          if (message.role === 'assistant') {
            message.toolCalls?.forEach(({ id }) => outstanding.push(id));
          }
        }
      }
      assert.equal(outstanding.length, 0, 'The model receives a complete transcript');
      return model.chat(request);
    },
  };
  return {
    chat,
    published,
    modelRequests,
    ask: (question: string) => chat.send(question, session),
    state: () => state,
    last: () => state.turns.at(-1)!,
    // Check everything the page published for its latest turn, not only where the turn ended.
    onlyShowed({ answer = '', notices = [], cards = [] }: {
      answer?: string; notices?: string[]; cards?: string[];
    }, label = '') {
      const count = state.turns.length;
      const shown = published.filter(({ turns }) => turns.length === count).map(({ turns }) => turns[count - 1])
        .filter((turn) => turn.question === state.turns[count - 1].question);
      const statuses: string[] = [];
      const ids: string[] = [];
      for (const turn of shown) {
        assert.ok(answer.startsWith(turn.answer), `Published answer: ${turn.answer} ${label}`);
        assert.deepEqual(turn.notices, notices.slice(0, turn.notices.length), label);
        ids.push(...turn.cards.map(({ proposal }) => proposal.id).filter((id) => !ids.includes(id)));
        const status = ids.map((id) => turn.cards.find(({ proposal }) => proposal.id === id)?.status).join(' ');
        if (status && status !== statuses.at(-1)) {
          statuses.push(status);
        }
      }
      assert.equal(state.turns[count - 1].answer, answer, label);
      assert.deepEqual(state.turns[count - 1].notices, notices, label);
      assert.deepEqual(statuses, cards, label);
    },
    async until(check: (state: ChatState) => boolean) {
      if (!check(state)) {
        const ready = deferred();
        const changed = () => { if (check(state)) { ready.resolve(); } };
        listeners.add(changed);
        const timer = setTimeout(() => {
          const last = state.turns.at(-1);
          ready.reject(new Error(`The chat did not reach the expected state (busy: ${state.busy}, ` +
            `answer characters: ${last?.answer.length ?? 0}, notices: ${last?.notices.join(' ') ?? ''}).`));
        }, WAIT_MS);
        try {
          await ready.promise;
        } finally {
          clearTimeout(timer);
          listeners.delete(changed);
        }
      }
    },
    async card() {
      await this.until((snapshot) => snapshot.turns.at(-1)?.cards.at(-1)?.status === 'pending');
      return this.last().cards.at(-1)!.proposal;
    },
  };
}

export const tableQuestion = `A table for 2 on ${dateLabel(DETAILS.date)} at ${DETAILS.time}`;

// Input: one request to a model. Output: what it was handed, one line a message, without the instructions, so that
// a test can show the whole of it. A receipt is shown with its table and the proposal it came of, and a tool's words
// that are not JSON are shown as they are.
export function readByModel(request: ChatRequest): string[] {
  const result = (text: string) => {
    let value;
    try {
      value = JSON.parse(isToolError(text) ? text.slice('Tool error: '.length) : text);
    } catch {
      return text;
    }
    if (value.proposalId) {
      return `recorded ${value.details.time} x${value.details.partySize} as ${value.proposalId}`;
    }
    return value.code ? `refused ${value.code}` : `${value.topic} lookup`;
  };
  return request.messages.slice(1).map((message) => {
    if (message.role === 'tool') {
      return `tool ${message.toolCallId}: ${result(resultText(message))}`;
    }
    const content = String(message.content);
    if (message.role !== 'assistant' || !message.toolCalls?.length) {
      return `${message.role}: ${content}`;
    }
    const calls = message.toolCalls.map(({ id, name, arguments: given }) => {
      const table = given as unknown as Details & { topic?: string };
      return `${id} ${name === RESERVATION_TOOL ? `${table.time} x${table.partySize}` : `lookup ${table.topic}`}`;
    });
    return `assistant calls ${calls.join(' and ')}${content ? `, saying ${content}` : ''}`;
  });
}

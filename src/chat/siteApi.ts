// The visitor-only session and decision routes.
import { REFERENCE_HEADER, SESSION_TAG_HEADER } from '../../shared/reservations.ts';
import type { Decision, Proposal, RecordedRequest, Refusal, SessionStatus } from '../../shared/reservations.ts';

export type SiteFetch = (input: URL | string, init?: RequestInit) => Promise<Response>;
type RequestList = { requests: RecordedRequest[]; count: number };

export function siteApi(origin: string, fetcher: SiteFetch) {
  async function request<T>(
    path: string, method: 'GET' | 'POST', input?: unknown, headers: Record<string, string> = {},
  ): Promise<T | Refusal> {
    const response = await fetcher(new URL(path, origin), {
      method,
      credentials: 'same-origin',
      redirect: 'error',
      signal: AbortSignal.timeout(8_000),
      headers: { ...headers, ...(input !== undefined && { 'Content-Type': 'application/json' }) },
      ...(input !== undefined && { body: JSON.stringify(input) }),
    });
    const value = await response.json();
    if (!response.ok && typeof value.message !== 'string') {
      throw new Error('The site could not complete the request.');
    }
    return value;
  }

  return {
    session: () => request<SessionStatus>('/api/session', 'POST'),
    propose: (details: unknown, sessionTag: string, reference: string) =>
      request<Proposal>('/api/proposals', 'POST', details, {
        [SESSION_TAG_HEADER]: sessionTag, [REFERENCE_HEADER]: reference,
      }),
    stop: (reference: string, sessionTag: string) =>
      request<Decision>(`/api/references/${reference}/stop`, 'POST', undefined, { [SESSION_TAG_HEADER]: sessionTag }),
    decide: (id: string, action: 'approve' | 'decline') =>
      request<Decision>(`/api/proposals/${encodeURIComponent(id)}/${action}`, 'POST'),
    requests: (sessionTag: string) =>
      request<RequestList>('/api/requests', 'GET', undefined, { [SESSION_TAG_HEADER]: sessionTag }),
  };
}

export type SiteApi = ReturnType<typeof siteApi>;

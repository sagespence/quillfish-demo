// One MCP source, with the visitor's proposal pointer scoped to a model call.
import { isToolError, McpToolSource, toolError } from '@tensorpass/aiconnect';
import type { ToolCallOptions, ToolSource } from '@tensorpass/aiconnect';
import { RESERVATION_TOOL } from '../../shared/reservations.ts';
import type { RecordedRequest } from '../../shared/reservations.ts';
import type { SiteFetch } from './siteApi.ts';
import { refusal } from './words.ts';
import type { ReservationIssue } from './words.ts';

function networkError(error: unknown): boolean {
  return error instanceof TypeError || error instanceof DOMException && error.name === 'NetworkError' ||
    error instanceof Error && error.cause !== undefined && networkError(error.cause);
}

export function siteTools(origin: string, fetcher: SiteFetch) {
  const source = new McpToolSource(new URL('/mcp', origin), 'Quillfish', {
    announce: false,
    fetch: (url, init) => fetcher(url, { ...init, credentials: 'same-origin', redirect: 'error' }),
  });

  return (
    approved: ReadonlyMap<string, string>, settled: ReadonlyMap<string, ReservationIssue | RecordedRequest>,
  ): ToolSource => ({
    listTools: (options) => source.listTools(options),
    async callTool(name, args, options: ToolCallOptions = {}) {
      let approvalToken: string | undefined;
      if (name === RESERVATION_TOOL) {
        const known = options.callId === undefined ? undefined : settled.get(options.callId);
        approvalToken = options.callId === undefined ? undefined : approved.get(options.callId);
        // The gate can release a call to deliver a refusal or an earlier receipt to the model. Only visitor
        // approval supplies the pointer required for a reservation request to leave this source.
        if (known && !('code' in known)) {
          return JSON.stringify(known);
        }
        if (known || !approvalToken) {
          return toolError(JSON.stringify(known ?? refusal('not_approved')));
        }
      }
      const send = () => source.callTool(name, args, { ...options, approvalToken });
      try {
        return await send();
      } catch (error) {
        if (!approvalToken || options.signal?.aborted || !networkError(error)) {
          throw error;
        }
        return send();
      }
    },
  });
}

export function decodeReservationResult(text: string): RecordedRequest | ReservationIssue | null {
  try {
    const value = JSON.parse(isToolError(text) ? text.slice('Tool error: '.length) : text);
    return value && (typeof value.code === 'string' || typeof value.proposalId === 'string') ? value : null;
  } catch {
    return null;
  }
}

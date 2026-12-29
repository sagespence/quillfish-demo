// The two Quillfish tools and the MCP request's reservation context.
import { AsyncLocalStorage } from 'node:async_hooks';
import { createMcpHandler, McpServer } from '@modelcontextprotocol/server';
import type { StandardSchemaWithJSON } from '@modelcontextprotocol/server';
import { APPROVAL_TOKEN_META } from '@tensorpass/aiconnect';
import { z } from 'zod';
import { LOOKUP_TOOL, RESERVATION_TOOL } from '../shared/reservations.ts';
import type { Details, RecordedRequest, Refusal } from '../shared/reservations.ts';
import { timeLabel } from '../shared/restaurantTime.ts';
import { diets, hoursRows, menu } from './data.ts';
import type { MenuDish } from './data.ts';
import { readDetails, reservationSchema } from './store.ts';
import type { Store } from './store.ts';

export interface Hooks {
  beforeCommit?: (proposalId: string) => void | Promise<void>;
  // Returning false cuts the connection before the response reaches the client.
  afterCommit?: (proposalId: string, response: Response) => void | false | Promise<void | false>;
}

type CallState = { sessionId?: string; recorded?: RecordedRequest };
const lookupInput = z.strictObject({
  topic: z.enum(['menu', 'hours']),
  dietary: z.enum(diets).optional(),
});

function result(value: object, isError = false) {
  return { content: [{ type: 'text' as const, text: JSON.stringify(value) }], ...(isError && { isError }) };
}

function lookup({ topic, dietary }: z.infer<typeof lookupInput>, menuForLookup: () => readonly MenuDish[]) {
  if (topic === 'hours') {
    // The page and a live model both read these, so they carry the times as visitors say them.
    const readable = (hours: string) => hours.replace(/\d\d:\d\d/g, timeLabel);
    return { topic, timeLabel: 'local time', hours: hoursRows().map(({ name, hours }) => ({ day: name, hours: readable(hours) })) };
  }
  const items = menuForLookup().filter((dish) => !dietary || dish.diet === dietary ||
    (dietary === 'Vegetarian' && dish.diet === 'Vegan'));
  return { topic, items, ...(items.length ? {} : { message: 'There are no matching dishes in our sample menu.' }) };
}

// Advertise the strict schema while mapping a rejected parse to the site's stable tool error.
const reservationInput: StandardSchemaWithJSON<unknown, Details | Refusal> = {
  '~standard': {
    version: 1 as const,
    vendor: 'quillfish',
    jsonSchema: reservationSchema['~standard'].jsonSchema,
    validate: (input: unknown) => ({ value: readDetails(input) }),
  },
};

export function createMcp(
  store: Store, hooks: Hooks, bodyLimit: number, menuForLookup: () => readonly MenuDish[] = () => menu,
) {
  // The legacy adapter clones the HTTP Request. Keep the state on the exchange itself.
  const contexts = new AsyncLocalStorage<CallState>();
  const handler = createMcpHandler(() => {
    const state = contexts.getStore();
    const server = new McpServer({ name: 'quillfish', version: '1.0.0' });
    server.registerTool(LOOKUP_TOOL, {
      title: 'Look up the menu or hours',
      description: 'Read the sample menu or opening hours. The server has no information about other topics.',
      inputSchema: lookupInput,
      annotations: { readOnlyHint: true, openWorldHint: false },
    }, (args) => result(lookup(args, menuForLookup)));
    server.registerTool(RESERVATION_TOOL, {
      title: 'Request a demonstration reservation',
      description: 'Record a simulated reservation request after visitor approval. This cannot book a table. ' +
        'Call it as soon as the date, time and party size are known: the call itself shows the visitor the card to ' +
        'approve. Saying that you will call it shows nothing.',
      inputSchema: reservationInput,
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    }, async (details, context) => {
      if ('code' in details) {
        return result(details, true);
      }
      const meta = context.mcpReq._meta?.[APPROVAL_TOKEN_META];
      const proposalId = typeof meta === 'string' ? meta : undefined;
      if (proposalId) {
        await hooks.beforeCommit?.(proposalId);
      }
      const outcome = store.commit(state?.sessionId, proposalId, details);
      if ('code' in outcome) {
        return result(outcome, true);
      }
      if (state) {
        state.recorded = outcome;
      }
      return result(outcome);
    });
    return server;
  }, {
    maxRequestBodySize: bodyLimit,
    responseMode: 'json',
    // Diagnostics may contain arguments supplied by a client.
    logger: {},
  });

  return async (request: Request, sessionId: string | undefined): Promise<Response | null> => {
    const state: CallState = { sessionId };
    const response = await contexts.run(state, () => handler.fetch(request));
    if (state.recorded && await hooks.afterCommit?.(state.recorded.proposalId, response) === false) {
      await response.body?.cancel();
      return null;
    }
    return response;
  };
}

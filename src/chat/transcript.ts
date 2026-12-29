// Keep only matched calls and results from an interrupted model response.
import { withUniqueCallIds } from '@tensorpass/aiconnect';
import type { AssistantMessage, ChatMessage, ProviderSession, ToolCall, ToolMessage } from '@tensorpass/aiconnect';
import { decodeReservationResult } from './siteTools.ts';

// One answer may repeat an id between its calls. The loop runs only the first of them, and writes that call's result
// first, so the first call and the first result of an id are the pair.
function paired(message: AssistantMessage, results: ToolMessage[]): ChatMessage[] {
  const calls = new Map<string, ToolCall>();
  for (const call of message.toolCalls ?? []) {
    if (!calls.has(call.id)) {
      calls.set(call.id, call);
    }
  }
  const first = new Map<string, ToolMessage>();
  for (const result of results) {
    if (calls.get(result.toolCallId)?.name === result.name && !first.has(result.toolCallId)) {
      first.set(result.toolCallId, result);
    }
  }
  const ordered = [...first.values()];
  const kept = ordered.flatMap((item) => {
    const call = calls.get(item.toolCallId);
    return call ? [call] : [];
  });
  return kept.length ? [{ ...message, toolCalls: kept }, ...ordered] : [];
}

export function pairedTranscript(messages: ChatMessage[]): ChatMessage[] {
  const kept: ChatMessage[] = [];
  for (let index = 0; index < messages.length; index += 1) {
    const message = messages[index];
    if (message.role === 'assistant' && message.toolCalls?.length) {
      const results: ToolMessage[] = [];
      for (let next = messages[index + 1]; next?.role === 'tool'; next = messages[index + 1]) {
        results.push(next);
        index += 1;
      }
      kept.push(...paired(message, results));
    } else if (message.role !== 'tool') {
      kept.push(message);
    }
  }
  return kept;
}

// Whether a tool's result is the receipt of a recorded request.
function isReceipt(content: ToolMessage['content']): boolean {
  const result = typeof content === 'string' ? decodeReservationResult(content) : null;
  return Boolean(result && 'proposalId' in result);
}

export class RunTranscript {
  private steps: { message: AssistantMessage; results: ToolMessage[] }[] = [];

  track(session: ProviderSession): ProviderSession {
    return {
      providerId: session.providerId,
      model: session.model,
      chat: async (request) => {
        const response = await session.chat(request);
        // The loop gives a new id to a call that repeats an earlier one of the conversation. It is given here first,
        // so that this record, the approval and the results all name the call alike. The loop then leaves it.
        const message = withUniqueCallIds(response.message, request.messages);
        if (message.toolCalls?.length) {
          this.steps.push({ message, results: [] });
        }
        return { ...response, message };
      },
    };
  }

  result(call: Pick<ToolCall, 'id' | 'name'>, content: string) {
    const step = this.steps.findLast(({ message }) => message.toolCalls?.some((item) => item.id === call.id));
    if (!step) {
      return;
    }
    const result: ToolMessage = { role: 'tool', name: call.name, toolCallId: call.id, content };
    const held = step.results.findIndex((item) => item.toolCallId === call.id);
    if (held < 0) {
      step.results.push(result);
    } else if (isReceipt(content) && !isReceipt(step.results[held].content)) {
      // Stop, and a look at the record after a failed answer, can find a request whose reply was lost. Only a receipt
      // takes the place of what the call already got.
      step.results[held] = result;
    }
  }

  interrupted(): ChatMessage[] {
    return this.steps.flatMap(({ message, results }) => paired(message, results));
  }
}

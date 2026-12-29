// The same streamed conversation and visitor approval flow runs in the page and in tests.
import {
  createApprovalMemory, createChatGuard, failureCodeOf, finalAnswer, GuardStop, runConversation,
} from '@tensorpass/aiconnect';
import type { ChatMessage, ProviderSession } from '@tensorpass/aiconnect';
import { DECLINED, expired } from '@tensorpass/aiconnect/approval';
import { RESERVATION_TOOL } from '../../shared/reservations.ts';
import type { Details } from '../../shared/reservations.ts';
import { comingDays, dateLabel, restaurantTime } from '../../shared/restaurantTime.ts';
import { VisitorApproval } from './approval.ts';
import type { ApprovalCard } from './approval.ts';
import { siteApi } from './siteApi.ts';
import type { SiteFetch } from './siteApi.ts';
import { decodeReservationResult, siteTools } from './siteTools.ts';
import { pairedTranscript, RunTranscript } from './transcript.ts';
import {
  alreadyRecorded, answerBlocked, answerFailed, demonstration, earlierChatCleared, explainRefusal, freeAnswersEnded,
  interrupted, recorded, recordedAnswerCut, stopped,
} from './words.ts';

const system = [
  'You answer visitors to Quillfish, a fictional harbour grill.',
  'Use the tools as your only source for menu, hours and reservation facts.',
  'Say plainly when a detail is missing. Never guess or ask for personal information.',
  'Use YYYY-MM-DD and HH:MM for reservation details and ask if any details are missing.',
  // The SDK adds its own line after these: say what you are about to do, then call the tool. A free model said it and
  // ended there, so no card came up (2026-12-27).
  'Once you have the date, time and party size, call request_reservation in the same reply.',
  'That call is what shows the visitor a card to approve, so do not ask them to confirm first,',
  'and never end a reply by saying that you will make the request.',
  'Tool arguments use 24-hour local time. When you write to the visitor, give times like 7:30 PM.',
  'A recorded request is only a demonstration and does not book a table.',
  'Do not claim to have recorded a request unless the tool returns a recorded request.',
  // A free model was refused Saturday at 6 PM, a time it could have had, and told the visitor that the time was the
  // fault (2026-12-27).
  'When a reservation tool returns an error about a date, time or party size that is not what the visitor asked for,',
  'or that you wrote in the wrong form, correct it and call the tool again before you answer.',
  'For any other error, explain its reason in its own words and include any alternative times it gives.',
  'When a visitor message says only that a message was not read, ask again for every detail given before it.',
  'Use short plain text paragraphs or lists. Keep the answer in English.',
].join(' ');

// A model cannot work out "tomorrow" or "Friday" without the restaurant's own date, and a small one can get the date
// of a weekday wrong, so the next two weeks are written out.
function instructions(): ChatMessage {
  const today = restaurantTime(new Date()).date;
  const year = 'A date given without a year means the next time that date comes.';
  const days = `The days after it are ${comingDays(today, 14).join(', ')}. ` +
    'For a weekday, take its first date in this list, unless the visitor means today or a later week.';
  return { role: 'system', content: `${system} Today is ${dateLabel(today)} (${today}) in New York. ${days} ${year}` };
}

// Whether a card is for the table a refused call was about: at most one detail differs, the one that was wrong.
function sameTable(card: Details, refused: Record<string, unknown>): boolean {
  return (['date', 'time', 'partySize'] as const).filter((key) => card[key] !== refused[key]).length <= 1;
}

export interface Turn {
  question: string;
  answer: string;
  notices: string[];
  cards: ApprovalCard[];
}

export interface ChatState {
  turns: Turn[];
  busy: boolean;
  notice?: string;
}

type Running = {
  control: AbortController;
  approval: VisitorApproval;
  stopping?: Promise<void>;
};

// Holds the place, in what the model reads, of a message the question guard refuses. The page still shows that
// message, so an answer that passed over it would use what was said before it.
const unseen: ChatMessage = { role: 'user', content: '(The visitor sent a message here that was not read. ' +
  'It may have changed what they want, so ask again before requesting anything.)' };

export function createConversation(origin: string, publish: (state: ChatState) => void, fetcher: SiteFetch = fetch) {
  const api = siteApi(origin, fetcher);
  const tools = siteTools(origin, fetcher);
  let context = newContext();
  let sessionTag: string | undefined;
  let sessionNotice: string | undefined;
  const turns: Turn[] = [];
  let running: Running | undefined;
  const emit = () => publish({ turns: turns.slice(), busy: Boolean(running), notice: sessionNotice });

  function newContext() {
    const history: ChatMessage[] = [instructions()];
    return { guard: createChatGuard(), memory: createApprovalMemory(), history };
  }

  async function currentSession() {
    const current = await api.session();
    if (!('code' in current) && (typeof current.sessionTag !== 'string' || !current.sessionTag)) {
      throw new Error('The site did not identify the session.');
    }
    return current;
  }

  async function send(question: string, session: ProviderSession) {
    const trimmed = question.trim();
    if (!trimmed || running) {
      return;
    }
    sessionNotice = undefined;
    let index = turns.push({ question: trimmed, answer: '', notices: [], cards: [] }) - 1;
    const update = (fields: Partial<Turn>) => {
      turns[index] = { ...turns[index], ...fields };
      emit();
    };
    const notice = (message: string) => {
      if (!turns[index].notices.includes(message)) {
        update({ notices: [...turns[index].notices, message] });
      }
    };
    // Calls refused for a detail the model may have written wrongly, each with its line on the page.
    // A new card for the same table shows that the model has corrected it, and the line goes.
    let slips: { line: string; sent: Record<string, unknown> }[] = [];
    const card = (next: Omit<ApprovalCard, 'disclosure'>) => {
      if (!turns[index].cards.some(({ proposal }) => proposal.id === next.proposal.id)) {
        const left = slips.filter(({ sent }) => !sameTable(next.proposal.details, sent));
        const stays = (line: string) => !slips.some((slip) => slip.line === line) || left.some((slip) => slip.line === line);
        if (left.length < slips.length) {
          update({ notices: turns[index].notices.filter(stays) });
        }
        slips = left;
      }
      const cards = turns[index].cards.filter(({ proposal }) => proposal.id !== next.proposal.id);
      update({ cards: [...cards, { ...next, disclosure: demonstration }] });
    };
    const control = new AbortController();
    const { signal } = control;
    const track = new RunTranscript();
    let sessionLost = false;
    const loseSession = () => {
      sessionLost = true;
      control.abort();
    };
    const approval = new VisitorApproval(api, { card, notice, sessionLost: loseSession }, track, signal);
    // What of this turn was recorded. `any`: the page has said so, or, where the reply to an approved card was
    // lost, the session's own record says so. `all`: that record holds every card approved in this turn, which
    // is what it takes to withdraw the line that an outcome is unknown. `requests`: what that record holds of them.
    const turnRecord = async () => {
      const said = turns[index].notices.some((line) => line === recorded || line === alreadyRecorded);
      const approved = turns[index].cards.filter(({ status }) => status === 'approved').map((c) => c.proposal.id);
      if (said && !turns[index].notices.includes(interrupted) || !approved.length || !sessionTag) {
        return { any: said, all: false, requests: [] };
      }
      const list = await api.requests(sessionTag).catch(() => undefined);
      const made = list && 'requests' in list ? list.requests : [];
      const requests = made.filter(({ proposalId }) => approved.includes(proposalId));
      return { any: said || requests.length > 0, all: requests.length === approved.length, requests };
    };
    const run: Running = { control, approval };
    running = run;
    emit();
    const asked: ChatMessage = { role: 'user', content: trimmed };
    let added: ChatMessage[] = [];
    // The site opened no session for this turn, so there is no chat to add it to.
    let refused = false;
    // The guard took the answer off the page.
    let withdrawn = false;
    try {
      const connected = await currentSession();
      // A refusal means the earlier session has gone and no new one could open.
      const tag = 'code' in connected ? undefined : connected.sessionTag;
      if (tag !== sessionTag && index > 0) {
        turns.splice(0, index);
        index = 0;
        context = newContext();
        notice(earlierChatCleared);
      }
      sessionTag = tag;
      context.history[0] = instructions();
      refused = 'code' in connected;
      signal.throwIfAborted();
      if ('code' in connected) {
        notice(explainRefusal(connected));
        return;
      }
      const confirmed: ProviderSession = {
        providerId: session.providerId,
        model: session.model,
        chat: async (request) => {
          // The session can be replaced after the turn began. Confirm it again before any text goes to the model.
          const current = await currentSession();
          if ('code' in current || current.sessionTag !== connected.sessionTag) {
            loseSession();
          }
          signal.throwIfAborted();
          return session.chat(request);
        },
      };
      let startsParagraph = false;
      added = await runConversation({
        session: track.track(confirmed),
        messages: [...context.history, asked],
        guard: context.guard,
        tools: tools(approval.approved, approval.settled),
        signal,
        onText: (piece) => {
          if (!signal.aborted) {
            const previous = turns[index].answer;
            update({ answer: previous + (startsParagraph && previous ? '\n\n' : '') + piece });
            startsParagraph = false;
          }
        },
        onToolResult: (call, text) => {
          track.result(call, text);
          if (call.name !== RESERVATION_TOOL) {
            return;
          }
          const result = decodeReservationResult(text);
          if (result && !('code' in result)) {
            approval.received(call, result);
          }
          if (signal.aborted) {
            return;
          }
          if (result && 'code' in result && result.code === 'not_this_session') {
            loseSession();
            return;
          }
          if (result && 'correctable' in result && result.correctable) {
            slips.push({ line: result.message, sent: call.arguments });
          }
          notice(!result ? interrupted : 'code' in result ? explainRefusal(result) : result.message);
        },
        onToolCall: () => { startsParagraph = true; },
        approval: {
          policy: { mode: 'ask', rules: [{ tool: RESERVATION_TOOL, effect: 'ask' }], timeoutMs: connected.approvalTtlMs },
          ask: (request) => approval.ask(request, connected.sessionTag),
          onUpdate: (call, result) => {
            startsParagraph = true;
            // The gate answers a declined or expired call itself and tells only the model, so its words are kept here
            // for a turn that then fails or is stopped.
            if (!signal.aborted && (result.status === 'declined' || result.status === 'expired')) {
              track.result(call, result.status === 'declined' ? DECLINED : expired(connected.approvalTtlMs));
            }
            approval.updated(call, result);
          },
          memory: context.memory,
        },
      });
      if (!signal.aborted && !turns[index].answer) {
        update({ answer: finalAnswer(added)?.content ?? '' });
      }
    } catch (error) {
      if (!signal.aborted) {
        if (error instanceof GuardStop) {
          withdrawn = true;
          update({ answer: '' });
        }
        const kept = await turnRecord();
        if (signal.aborted) {
          // Stop arrived during the look at the record, and says for itself what stands.
        } else if (kept.any) {
          // A recorded request stands, whatever became of the answer. Neither "not answered" nor "ask again" fits.
          // Its call gets the receipt that was lost on the way, as on Stop, so that what the model reads next says no
          // less than the page does here. A receipt already there stays.
          for (const [id, proposalId] of approval.approved) {
            const request = kept.requests.find((item) => item.proposalId === proposalId);
            if (request) {
              track.result({ id, name: RESERVATION_TOOL }, JSON.stringify(request));
            }
          }
          if (kept.all) {
            update({ notices: turns[index].notices.filter((line) => line !== interrupted) });
          }
          if (!turns[index].notices.includes(alreadyRecorded)) {
            notice(recorded);
          }
          notice(recordedAnswerCut);
        } else if (error instanceof GuardStop) {
          notice(answerBlocked);
        } else {
          // TensorPass's free answers ran out, paused or were refused: asking again would not help.
          notice(failureCodeOf(error)?.startsWith('free_') ? freeAnswersEnded : answerFailed);
        }
      }
    } finally {
      if (run.stopping) {
        // A stop can land just after a list marker. Do not leave the empty marker on the page.
        update({ answer: turns[index].answer.replace(/(^|\n)\s*[-*]\s*$/, '') });
        await run.stopping;
      }
      approval.close();
      if (sessionLost) {
        turns.length = 0;
        context = newContext();
        sessionTag = undefined;
        sessionNotice = earlierChatCleared;
      } else if (!signal.aborted && added.length) {
        context.history.push(asked, ...pairedTranscript(added));
      } else if (!refused) {
        // Stopped or failed: what was asked, each call that has a result, and one line that holds what the page shows
        // and nothing else, so that the roles still alternate and no later answer passes over a message the page
        // still shows. Words the guard took off the page or refuses are left out. The guard looks at the newest question
        // only, and never saw the words of a turn that ended before the run, so it is asked here.
        const passed = context.guard.checkQuestion(trimmed).ok;
        const calls = track.interrupted().map((message) =>
          withdrawn && message.role === 'assistant' ? { ...message, content: '' } : message);
        const shown = [turns[index].answer.trim(), ...turns[index].notices].filter(Boolean).join('\n\n');
        context.history.push(passed ? asked : unseen, ...calls, { role: 'assistant', content: shown });
      }
      running = undefined;
      emit();
    }
  }

  return {
    send,
    decide: (id: string, action: 'approve' | 'decline') => running?.approval.choose(id, action),
    stop() {
      const run = running;
      if (!run || run.stopping) {
        return run?.stopping;
      }
      // The abort prevents new tool work. Only the server can settle an in-flight reservation.
      run.control.abort(stopped);
      run.stopping = run.approval.stop();
      return run.stopping;
    },
  };
}

export type Conversation = ReturnType<typeof createConversation>;

// What the visitor can do next, the question the page hands to the chat, and what a screen reader hears.
// These work the same with the demo's script and with a live model.
import { dateLabel, timeLabel } from '../../shared/restaurantTime.ts';
import type { ApprovalCard } from './approval.ts';
import type { ChatState } from './conversation.ts';
import { cardTitle, stopChecking } from './words.ts';

export const MAX_QUESTION = 600;
export const bookTable = { label: 'Book a table', question: 'I\'d like a table' };
export const starters = [
  bookTable,
  { label: 'Menu', question: 'What is on the menu?' },
  { label: 'Hours', question: 'What are the opening hours?' },
];

// A model stand-in may offer short answers to its own question. A live model offers none.
export interface OffersReplies {
  replies?: (answer: string) => readonly string[];
}

export function pendingCard(state: ChatState): ApprovalCard | undefined {
  return state.turns.at(-1)?.cards.find((card) => card.status === 'pending');
}

// A card that waits while the chat is closed is one the visitor cannot see, so the page has to say so.
export function waitsUnseen(state: ChatState, open: boolean): boolean {
  return !open && Boolean(pendingCard(state));
}

// Input: a question from the page. Output: the question to hold for the chat, if there is one to hold.
// The same question already being answered is not asked a second time.
export function handOver(text: string | undefined, state: ChatState): string | undefined {
  const question = text?.trim().slice(0, MAX_QUESTION);
  if (question && !(state.busy && state.turns.at(-1)?.question === question)) {
    return question;
  }
}

// The held question is sent once the model is connected and no answer is running.
export function readyToSend(held: string | undefined, connected: boolean, state: ChatState): held is string {
  return Boolean(held) && connected && !state.busy;
}

// Input: the chat. Output: one finished message for a screen reader, or nothing while words are still arriving.
export function announcement(state: ChatState): string {
  const turn = state.turns.at(-1);
  if (!turn) {
    return '';
  }
  const card = pendingCard(state);
  if (card) {
    const { date, time, partySize } = card.proposal.details;
    return `${cardTitle}: ${dateLabel(date)} at ${timeLabel(time)}, party of ${partySize}. Approve or Decline.`;
  }
  if (state.busy) {
    return turn.notices.includes(stopChecking) ? stopChecking : '';
  }
  const answer = turn.answer.trim();
  return [answer, ...turn.notices.filter((notice) => !answer.includes(notice))].filter(Boolean).join(' ');
}

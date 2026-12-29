// Visitor-facing words for cards, requests and interruptions.
import type { Refusal, RefusalCode, ServiceSlot } from '../../shared/reservations.ts';
import { dateLabel, timeLabel } from '../../shared/restaurantTime.ts';

export const demonstration = 'This is a demonstration. No table is booked.';
export const recorded = `Your reservation request was recorded. ${demonstration}`;
export const alreadyRecorded = `Your request was already recorded and was not cancelled. ${demonstration}`;
export const stopped = 'Response stopped.';
export const stopChecking = 'We could not confirm Stop. Checking recorded requests.';
export const stopUnconfirmed = 'Response stopped. We could not confirm the reservation status.';
export const interrupted = 'The request was interrupted. Its outcome is unknown.';
export const answerFailed = 'The answer could not finish. You can ask again.';
export const freeAnswersEnded = 'That question was not answered: the free answers have ended. ' +
  'Connect your AI to keep asking.';
export const recordedAnswerCut = 'Your request was recorded, as shown above. The rest of the answer did not arrive.';
export const answerBlocked = 'I can only help with Quillfish menu, hours and demonstration requests.';
export const earlierChatCleared = 'Your earlier chat was cleared.';
export const timePassed = 'That reservation time has already passed.';
export const proposalFailed = 'The reservation details could not be checked. You can ask again.';
export const decisionFailed = 'Your choice could not be confirmed. You can ask again.';
export const noRequestMade = 'No request was made. You can ask for another time.';
export const requestUnconfirmed = 'I could not confirm your reservation request. You can ask again.';
export const lookupFailed = 'I could not get that information from Quillfish. You can ask again.';
export const cardTitle = 'Review your request';

export type ReservationIssue = Refusal | { code: 'proposal_check_failed' | 'decision_check_failed'; message: string };

const messages: Record<RefusalCode, string> = {
  invalid_details: 'Choose a valid upcoming date, a service time, and a party of 1 to 6.',
  time_unavailable: 'There is no table left at that time.',
  not_approved: 'This request needs your approval first.',
  approval_expired: 'The approval window has expired. You can ask again.',
  not_this_session: 'This reservation proposal does not belong to your session.',
  details_changed: 'The details differ from the proposal you approved.',
  stopped: 'The reservation request was stopped.',
  declined: 'You declined the reservation request.',
  limit_reached: 'The demonstration limit has been reached.',
  too_many_sessions: 'Too many new chats have started from your network. Please try again in a few minutes.',
};

export function refusal(code: RefusalCode, alternatives?: ServiceSlot[]): Refusal {
  return { code, message: messages[code], ...(alternatives && { alternatives }) };
}

// Each says which detail was wrong, in words that serve the visitor and a model that has to correct its call.
export const wrongDetail = {
  date: 'The date could not be read. It has to be a real date written as YYYY-MM-DD.',
  time: 'The time could not be read. It has to be a 24-hour time written as HH:MM, so 6 PM is 18:00.',
  partySize: 'The party size has to be a whole number from 1 to 6.',
  other: 'A request takes a date, a time and a party size, and nothing else.',
};

export function unreadDetails(problems: string[], correctable: boolean): Refusal {
  const message = problems.join(' ') || messages.invalid_details;
  return { code: 'invalid_details', message, ...(correctable && { correctable }) };
}

// Input: a date and time that cannot be asked for, and the times a table can start that day, none on a closed day.
export function slotRefusal({ date, time }: ServiceSlot, starts: string[], passed: boolean): Refusal {
  const day = dateLabel(date);
  if (passed) {
    return { code: 'invalid_details', message: `${day} at ${timeLabel(time)} has already passed.`, correctable: true };
  }
  if (!starts.length) {
    return { code: 'invalid_details', message: `Quillfish is closed on ${day}.` };
  }
  const message = `${timeLabel(time)} is not a start time on ${day}. ` +
    `Tables start every half hour from ${timeLabel(starts[0])} to ${timeLabel(starts.at(-1)!)}.`;
  // 06:00 sent for 6 PM.
  const evening = `${Number(time.slice(0, 2)) + 12}${time.slice(2)}`;
  return { code: 'invalid_details', message, ...(starts.includes(evening) && { correctable: true }) };
}

export function explainRefusal(result: ReservationIssue): string {
  const slots = 'alternatives' in result ? result.alternatives : undefined;
  if (!slots?.length) {
    return result.message;
  }
  const byDate = Map.groupBy(slots, (slot) => slot.date);
  const offers = Array.from(byDate, ([date, times]) =>
    `on ${dateLabel(date)} at ${times.map((slot) => timeLabel(slot.time)).join(', ')}`);
  return `${result.message} Other free times are ${offers.join(' and ')}.`;
}

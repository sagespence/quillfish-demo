// Accessible chat sheet, visitor approvals, the next steps on offer, and the message composer.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { FormEvent, KeyboardEvent, ReactNode } from 'react';
import type { ProviderSession } from '@tensorpass/aiconnect';
import { dateLabel, timeLabel } from '../../shared/restaurantTime.ts';
import type { ApprovalCard } from '../chat/approval.ts';
import type { ChatState, Conversation, Turn } from '../chat/conversation.ts';
import { announcement, bookTable, MAX_QUESTION, pendingCard, starters } from '../chat/next.ts';
import type { OffersReplies } from '../chat/next.ts';
import { cardTitle, stopChecking } from '../chat/words.ts';
import { Answer } from './Answer.tsx';
import { Arrow, FishMark } from './Marks.tsx';

const cardLabels: Record<ApprovalCard['status'], string> = {
  pending: '', sending: 'Sending your choice', approved: 'Approved', declined: 'Declined',
  expired: 'Approval expired', stopped: 'Stopped', closed: 'Approval closed',
};

function Card({ card, choose }: { card: ApprovalCard; choose: (id: string, action: 'approve' | 'decline') => void }) {
  const { id, details } = card.proposal;
  return (
    <section className="approval-card" aria-label={cardTitle} data-proposal={id} tabIndex={-1}>
      <h3>{cardTitle}</h3>
      <dl>
        <div><dt>Date</dt><dd><time dateTime={details.date}>{dateLabel(details.date)}</time></dd></div>
        <div><dt>Local time</dt><dd>{timeLabel(details.time)}</dd></div>
        <div><dt>Party size</dt><dd>{details.partySize}</dd></div>
      </dl>
      <p>{card.disclosure}</p>
      <div className="card-controls">
        <button type="button" disabled={card.status !== 'pending'} onClick={() => choose(id, 'approve')}>
          Approve
        </button>
        <button type="button" disabled={card.status !== 'pending'} onClick={() => choose(id, 'decline')}>
          Decline
        </button>
      </div>
      {card.status !== 'pending' && <p className="card-status">{cardLabels[card.status]}</p>}
    </section>
  );
}

// Input: one question and what followed it. working is true while its answer can still grow.
function Exchange({ turn, choose, working }: {
  turn: Turn; choose: Parameters<typeof Card>[0]['choose']; working: boolean;
}) {
  const answer = turn.answer.trim();
  // An answer often repeats a notice. While it arrives, its latest paragraph is the start of that notice.
  const arriving = working ? answer.split('\n\n').at(-1) : '';
  const visibleNotices = turn.notices.filter((notice) =>
    !answer.includes(notice) && !(arriving && notice.startsWith(arriving)));
  return (
    <article className="exchange">
      <p className="question"><span className="visually-hidden">You: </span>{turn.question}</p>
      {turn.cards.map((card) => <Card key={card.proposal.id} card={card} choose={choose} />)}
      {answer && <div className="answer"><span className="visually-hidden">Quillfish: </span><Answer text={answer} /></div>}
      {visibleNotices.map((notice) => (
        // Held for a moment while the answer may still be about to say the same thing.
        <p key={notice} className={working && notice !== stopChecking ? 'chat-notice is-held' : 'chat-notice'}>
          {notice}
        </p>
      ))}
    </article>
  );
}

interface ChatPanelProps {
  chat: Conversation;
  state: ChatState;
  session?: ProviderSession & OffersReplies;
  label?: string;
  connect?: ReactNode;
  note?: ReactNode;
  pickerOpen: boolean;
  close: () => void;
  // A question from the page that is waiting for the chat to be free.
  held?: string;
}

export function ChatPanel({ chat, state, session, label, connect, note, pickerOpen, close, held }: ChatPanelProps) {
  const [question, setQuestion] = useState('');
  const panel = useRef<HTMLElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const feed = useRef<HTMLDivElement>(null);
  const follow = useRef(true);
  const busy = state.busy;
  const card = pendingCard(state);
  const cardId = card?.proposal.id;
  const waitingForChoice = Boolean(card);
  const last = state.turns.at(-1);
  const replies = !busy && last ? session?.replies?.(last.answer.trim()) ?? [] : [];
  useLayoutEffect(() => {
    closeButton.current?.focus();
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = previous; };
  }, []);
  useEffect(() => {
    const area = feed.current;
    if (area && follow.current) {
      area.scrollTop = area.scrollHeight;
    }
  }, [state]);
  // A keyboard or screen reader visitor lands on the card, not on a button that one more Enter would press.
  useEffect(() => {
    if (cardId) {
      feed.current?.querySelector<HTMLElement>(`[data-proposal="${cardId}"]`)?.focus();
    }
  }, [cardId]);
  // A button that was used up takes the focus with it. Keep it inside the dialog, so that Tab and Escape work.
  useEffect(() => {
    if (!pickerOpen && document.activeElement === document.body) {
      feed.current?.focus({ preventScroll: true });
    }
  }, [state, pickerOpen]);

  // After a tap, do not focus the text box on a touch screen: its keyboard would cover the answer.
  function rest() {
    const target = window.matchMedia('(pointer: fine)').matches ? input.current : feed.current;
    target?.focus({ preventScroll: true });
  }

  function ask(text: string) {
    if (session && !busy) {
      follow.current = true;
      void chat.send(text, session);
      rest();
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (session && question.trim() && !busy) {
      follow.current = true;
      void chat.send(question, session);
      setQuestion('');
      input.current?.focus();
    }
  }

  function keys(event: KeyboardEvent<HTMLElement>) {
    if (pickerOpen) {
      return;
    }
    if (event.key === 'Escape') {
      event.preventDefault();
      close();
      return;
    }
    if (event.key === 'Tab') {
      const items = [...(panel.current?.querySelectorAll<HTMLElement>('button:not(:disabled), textarea, a[href]') ?? [])];
      const first = items[0];
      const last = items.at(-1);
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last?.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first?.focus();
      }
    }
  }

  return (
    <div className="sheet">
      <div className="sheet-backdrop" aria-hidden="true" onClick={close} />
      <section ref={panel} className="chat-panel" role="dialog" aria-modal={!pickerOpen}
        aria-labelledby="chat-title" onKeyDown={keys}>
        <header className="chat-header">
          <div><FishMark /><h2 id="chat-title">Ask Quillfish</h2></div>
          <button ref={closeButton} type="button" className="chat-close" aria-label="Close chat" onClick={close}>
            <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24">
              <path d="m5 5 14 14M19 5 5 19" stroke="currentColor" strokeWidth="1.7" />
            </svg>
          </button>
        </header>
        {label && <p className="demo-label">{label}</p>}
        <div ref={feed} className="chat-feed" tabIndex={-1} onScroll={(event) => {
          const area = event.currentTarget;
          follow.current = area.scrollHeight - area.clientHeight - area.scrollTop < 72;
        }}>
          {state.notice && <p className="chat-notice" role="status">{state.notice}</p>}
          {state.turns.length === 0 && (
            <div className="chat-intro">
              <h3>What can we help with?</h3>
              <p>Ask about the menu or opening hours, or ask for a table in your own words, such as
                “4 of us on Friday at 7pm”.</p>
              {session && <div className="suggestions">
                {starters.map((starter) => (
                  <button type="button" key={starter.label} onClick={() => ask(starter.question)}>
                    {starter.question} <Arrow />
                  </button>
                ))}
              </div>}
            </div>
          )}
          <div role="log" aria-label="Conversation" aria-live="off">
            {state.turns.map((turn, index) => <Exchange key={index} turn={turn}
              working={busy && !waitingForChoice && index === state.turns.length - 1}
              choose={(id, action) => {
                void chat.decide(id, action);
                rest();
              }} />)}
          </div>
          {busy && !waitingForChoice && <p className="working" role="status">Response in progress</p>}
          {held && (busy || !session) && (
            <p className="chat-waiting" role="status">
              Next: “{held}”. It will be sent {!session ? 'once you are connected' :
                waitingForChoice ? 'after you approve or decline' : 'when this answer finishes'}.
            </p>
          )}
        </div>
        <p className="visually-hidden announcer" role="status">{announcement(state)}</p>
        {session && state.turns.length > 0 && (card
          ? <p className="chat-next chat-hint">Choose Approve or Decline on the card, or press Stop.</p>
          : (
            <div className="chat-next" role="group" aria-label="What to do next">
              {replies.map((reply) => (
                <button type="button" key={reply} className="chat-reply" onClick={() => ask(reply)}
                  aria-label={/^\d+$/.test(reply) ? `${reply} ${reply === '1' ? 'person' : 'people'}` : undefined}>
                  {reply}
                </button>
              ))}
              {starters.filter((starter) => !replies.length || starter !== bookTable).map((starter) => (
                <button type="button" key={starter.label} disabled={busy} onClick={() => ask(starter.question)}>
                  {starter.label}
                </button>
              ))}
            </div>
          ))}
        {note}
        {!session && !busy ? <div className="connect-area">{connect}</div> : (
          <form className="chat-form" onSubmit={submit}>
            <label htmlFor="question" className="visually-hidden">Your question</label>
            <textarea id="question" ref={input} value={question} maxLength={MAX_QUESTION}
              placeholder={card ? 'Approve or decline above' : 'Ask a question'} rows={2}
              onChange={(event) => setQuestion(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
                  event.preventDefault();
                  event.currentTarget.form?.requestSubmit();
                }
              }} />
            {busy
              ? <button type="button" className="chat-send" onClick={() => { void chat.stop(); rest(); }}>
                Stop
              </button>
              : <button type="submit" className="chat-send" disabled={!question.trim() || !session}>Send</button>}
          </form>
        )}
      </section>
    </div>
  );
}

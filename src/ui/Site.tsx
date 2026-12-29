// Outer site: which page is showing, focus restoration for the sheet, and the question a page can hand to
// the chat. The chat lives here, above the pages, so that a page change leaves it as it was.
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { MouseEvent, ReactNode } from 'react';
import type { ProviderSession } from '@tensorpass/aiconnect';
import { createConversation } from '../chat/conversation.ts';
import type { ChatState } from '../chat/conversation.ts';
import { handOver, readyToSend, waitsUnseen } from '../chat/next.ts';
import type { OffersReplies } from '../chat/next.ts';
import { pageAt, pageTitle } from '../../shared/pages.ts';
import { Board } from './Board.tsx';
import { ChatPanel } from './ChatPanel.tsx';
import { chatShown, currentPath, hideChat, returnFocus, showChat, showPage, subscribe } from './router.tsx';
import { WaitingSign } from './WaitingSign.tsx';

interface SiteProps {
  session?: ProviderSession & OffersReplies;
  label?: string;
  connect?: ReactNode;
  // What the chat says above its box about the connection, when there is something to say.
  note?: ReactNode;
  pickerOpen?: boolean;
  // Closes the SDK's sign-in window, which belongs to the chat that opened it.
  closePicker?: () => void;
}

export function Site({ session, label, connect, note, pickerOpen = false, closePicker }: SiteProps) {
  // The browser's history says whether the chat is open (router.tsx).
  const open = useSyncExternalStore(subscribe, chatShown, () => false);
  const wasOpen = useRef(open);
  const sign = useRef<HTMLButtonElement>(null);
  const fromSign = useRef(false);
  const [state, setState] = useState<ChatState>({ turns: [], busy: false });
  const [chat] = useState(() => createConversation(window.location.origin, setState));
  const trigger = useRef<HTMLElement>(null);
  const [held, setHeld] = useState<string>();
  const address = useSyncExternalStore(subscribe, currentPath, currentPath);
  const path = pageAt(address) ?? address;
  const shown = useRef(path);

  useEffect(() => {
    // Every page is short and starts at its top, also when reached by back or forward.
    window.history.scrollRestoration = 'manual';
  }, []);

  useEffect(() => {
    showPage(pageTitle(path), shown.current !== path);
    shown.current = path;
  }, [path]);

  // The page's openChat. The optional text is a question sent for the visitor as soon as the chat is ready.
  function show(event: MouseEvent<HTMLElement>, text?: string) {
    trigger.current = event.currentTarget;
    fromSign.current = event.currentTarget === sign.current;
    showChat();
    const question = handOver(text, state);
    if (question) {
      setHeld(question);
    }
  }

  useEffect(() => {
    if (session && readyToSend(held, true, state)) {
      setHeld(undefined);
      void chat.send(held, session);
    }
  }, [chat, held, session, state]);

  // However the chat closes, by its X, Escape, the page behind it or Back, a question that had not been sent
  // yet is dropped and the focus goes back to what opened it. The sign is a new button after each closing.
  useEffect(() => {
    // Back can close the chat with the sign-in window open. The window goes first: while it is up, nothing
    // behind it can take the focus.
    if (!open && pickerOpen) {
      closePicker?.();
      return;
    }
    if (wasOpen.current && !open) {
      setHeld(undefined);
      requestAnimationFrame(() => returnFocus(fromSign.current ? sign.current : trigger.current));
    }
    wasOpen.current = open;
  }, [open, pickerOpen, closePicker]);

  return (
    <>
      <WaitingSign waiting={waitsUnseen(state, open)} button={sign} openChat={show} />
      <div className="site" inert={open}><Board path={path} openChat={show} /></div>
      {open && (
        <ChatPanel chat={chat} state={state} session={session} label={label} connect={connect}
          note={note} pickerOpen={pickerOpen} close={hideChat} held={held} />
      )}
    </>
  );
}

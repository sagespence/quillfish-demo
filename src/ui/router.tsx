// Pages by address with the browser's History API and no router library. A page change never reloads the
// document, so the chat, which lives above the pages, keeps its conversation and any card that is waiting.
import type { MouseEvent, ReactNode } from 'react';

const listeners = new Set<() => void>();

// Returns the address path the browser is showing.
export function currentPath(): string {
  return window.location.pathname;
}

// Input: a function to call when the address changes, also by back and forward. Output: how to stop.
export function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  window.addEventListener('popstate', listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener('popstate', listener);
  };
}

// Input: an address path. Goes there; asking for the page already open only returns to its top.
export function go(path: string): void {
  if (path === currentPath()) {
    window.scrollTo(0, 0);
    return;
  }
  window.history.pushState(null, '', path);
  tell();
}

function tell(): void {
  listeners.forEach((listener) => listener());
}

// The open chat is one step in the browser's history, at the page's own address. So Back closes it, Forward
// brings it back and a refresh keeps it open, at every width.
export function chatShown(): boolean {
  return Boolean((window.history.state as { chat?: boolean } | null)?.chat);
}

export function showChat(): void {
  if (!chatShown()) {
    window.history.pushState({ chat: true }, '');
    tell();
  }
}

let leaving = false;

// Closes the chat by going back over its step, so that no extra Back press is left behind. The browser does that
// a moment later, and a second press in that moment must not go back again and leave the page.
export function hideChat(): void {
  if (leaving || !chatShown()) {
    return;
  }
  leaving = true;
  window.addEventListener('popstate', () => { leaving = false; }, { once: true });
  window.history.back();
}

// Takes a click on a page link. A plain click changes page here. A click that asks for a new tab, a new
// window or a download is left to the browser.
export function follow(event: MouseEvent<HTMLAnchorElement>, path: string): void {
  if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey ||
    event.altKey) {
    return;
  }
  event.preventDefault();
  go(path);
}

// Input: the new page's title and whether the visitor has just moved there. Names the tab. After a move the
// page starts at the top with focus on its heading, unless an open chat holds the focus.
export function showPage(title: string, moved: boolean): void {
  document.title = title;
  if (!moved) {
    return;
  }
  window.scrollTo(0, 0);
  if (!document.activeElement?.closest('[role="dialog"]')) {
    document.querySelector<HTMLElement>('main h1')?.focus({ preventScroll: true });
  }
}

// Input: the button that opened the chat. Gives it the focus back, or the page's main area when the button
// has gone with its page or is no longer shown.
export function returnFocus(button: HTMLElement | null): void {
  // Closing the chat leaves the page where it is. Without this, a button in the header that stays on screen
  // would pull the page back to the top.
  if (button?.isConnected && button.getClientRects().length) {
    button.focus({ preventScroll: true });
  } else {
    document.getElementById('main')?.focus({ preventScroll: true });
  }
}

interface LinkProps {
  to: string;
  // The page now open, so that its own link is marked.
  here: string;
  className?: string;
  label?: string;
  children: ReactNode;
}

/** Takes a page path and the open page; returns a real link that changes page without a reload. */
export function Link({ to, here, className, label, children }: LinkProps) {
  return (
    <a href={to} className={className} aria-label={label} aria-current={to === here ? 'page' : undefined}
      onClick={(event) => follow(event, to)}>
      {children}
    </a>
  );
}

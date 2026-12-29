// The sign that a table request waits for Approve or Decline while the chat is closed. It leads back to the chat.
import { useCallback } from 'react';
import type { MouseEvent, RefObject } from 'react';

interface WaitingSignProps {
  waiting: boolean;
  // Holds the sign's button while there is one, for the focus to come back to.
  button: RefObject<HTMLButtonElement | null>;
  openChat: (event: MouseEvent<HTMLButtonElement>) => void;
}

/** Takes whether a request waits, a ref for the sign's button and the chat opener; returns the sign's region. */
export function WaitingSign({ waiting, button, openChat }: WaitingSignProps) {
  const hold = useCallback((node: HTMLButtonElement | null) => {
    button.current = node;
    return () => {
      button.current = null;
      // A sign that goes while it has the focus, as when the card expires, would drop the focus to nowhere.
      if (node && document.activeElement === node) {
        document.getElementById('main')?.focus({ preventScroll: true });
      }
    };
  }, [button]);
  // The region stays on the page while empty, so that a screen reader hears the sign arrive, and it sits above
  // the pages, so that a page change does not say it again.
  return (
    <div className="waiting-sign" role="status">
      {waiting && (
        <button type="button" ref={hold} aria-haspopup="dialog" onClick={openChat}>
          <span>Your table request is waiting.</span>{' '}
          <span className="waiting-go">Review it</span>
        </button>
      )}
    </div>
  );
}

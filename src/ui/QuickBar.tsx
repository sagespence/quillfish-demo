// The phone's always-reachable ways to book and ask. Neither it nor the sign that a request waits hides the
// control that has keyboard focus.
import { useEffect, useRef } from 'react';
import type { OpenChat } from './openChat.ts';
import { Link } from './router.tsx';

/** Takes the open page and the chat opener; returns the bar fixed to the bottom of a narrow screen. */
export function QuickBar({ here, openChat }: { here: string; openChat: OpenChat }) {
  const bar = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // The browser counts a control behind something fixed as already in view, so it is scrolled clear here.
    function clear(event: FocusEvent) {
      const target = event.target as HTMLElement;
      requestAnimationFrame(() => {
        const over = [bar.current, document.querySelector('.waiting-sign button')];
        if (over.some((item) => item?.contains(target)) || !target.matches(':focus-visible')) {
          return;
        }
        const box = target.getBoundingClientRect();
        const tops = over.flatMap((item) => {
          const edge = item?.getBoundingClientRect();
          return edge?.height && box.left < edge.right && box.right > edge.left ? [edge.top] : [];
        });
        const hidden = box.bottom - Math.min(...tops);
        if (hidden > 0) {
          window.scrollBy({ top: hidden + 12 });
        }
      });
    }
    document.addEventListener('focusin', clear);
    return () => document.removeEventListener('focusin', clear);
  }, []);
  return (
    <div className="quick-bar" ref={bar}>
      <Link to="/book" here={here} className="button-solid">Book a table</Link>
      <button type="button" className="button-line" aria-haspopup="dialog"
        onClick={(event) => openChat(event)}>Ask Quillfish</button>
    </div>
  );
}

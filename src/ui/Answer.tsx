// Render short paragraphs and lists without parsing HTML.
import type { ReactNode } from 'react';

// Input: one line of an answer. Output: the same words, with what stands between ** marks in bold and no stars. A mark
// not closed yet, as while the answer is being written, is bold to the end of the line.
function withBold(line: string): ReactNode[] {
  return line.split('**').map((part, index) => index % 2 ? <strong key={index}>{part}</strong> : part);
}

export function Answer({ text }: { text: string }) {
  const blocks: ReactNode[] = [];
  let lines: string[] = [];
  let kind: 'list' | 'numbers' | 'paragraph' = 'paragraph';
  let first = 1;
  const flush = () => {
    if (lines.length) {
      const items = lines.map((line, index) => <li key={index}>{withBold(line)}</li>);
      blocks.push(kind === 'list' ? <ul key={blocks.length}>{items}</ul>
        : kind === 'numbers' ? <ol key={blocks.length} start={first}>{items}</ol>
          : <p key={blocks.length}>{withBold(lines.join(' '))}</p>);
      lines = [];
    }
  };
  for (const line of text.split('\n')) {
    if (!line.trim()) {
      flush();
      continue;
    }
    const bullet = /^\s*[-*]\s+/.exec(line);
    // "1. " or "1) ". A list cut in two, by bullets or an empty line, goes on from the number it was given.
    const number = /^\s*(\d{1,2})[.)]\s+/.exec(line);
    const next = bullet ? 'list' : number ? 'numbers' : 'paragraph';
    if (kind !== next) {
      flush();
      kind = next;
    }
    if (number && !lines.length) {
      first = Number(number[1]);
    }
    lines.push(line.slice((bullet ?? number)?.[0].length ?? 0));
  }
  flush();
  return blocks;
}

// How the chat shows an answer a live model wrote: bold marks become bold text, with no star left on
// the page, and numbered lines become a list.
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { caseTest } from './cases.ts';

caseTest('U-19', 0, async () => {
  const vite = await createServer({ server: { middlewareMode: true, ws: false }, appType: 'custom', logLevel: 'error' });
  try {
    const { Answer } = await vite.ssrLoadModule('/src/ui/Answer.tsx');
    const shown = (text: string) => renderToStaticMarkup(createElement(Answer, { text }));
    assert.equal(shown('I can help with:\n\n- **Hours**: when we open.\n* **Menu**'),
      '<p>I can help with:</p><ul><li><strong>Hours</strong>: when we open.</li><li><strong>Menu</strong></li></ul>');
    assert.equal(shown('**Quillfish** is **made up**.'), '<p><strong>Quillfish</strong> is <strong>made up</strong>.</p>');
    assert.equal(shown('We open at **12 P'), '<p>We open at <strong>12 P</strong></p>');
    assert.equal(shown('Plain <b>words</b>'), '<p>Plain &lt;b&gt;words&lt;/b&gt;</p>');
    assert.equal(shown('- **<b>x</b>**'), '<ul><li><strong>&lt;b&gt;x&lt;/b&gt;</strong></li></ul>');
    assert.equal(shown('Open **late\non Sunday** too. 2 * 3 is *six*.\n\n**Last**'),
      '<p>Open <strong>late on Sunday</strong> too. 2 * 3 is *six*.</p><p><strong>Last</strong></p>');
    assert.equal(shown('You can:\n1. **Ask** about the menu\n2) Book\n   - by date\n3. Leave\n\n10. Ten'),
      '<p>You can:</p><ol start="1"><li><strong>Ask</strong> about the menu</li><li>Book</li></ol>' +
      '<ul><li>by date</li></ul><ol start="3"><li>Leave</li></ol><ol start="10"><li>Ten</li></ol>');
    assert.equal(shown('1.5 hours\n2027. A year\n7 PM'), '<p>1.5 hours 2027. A year 7 PM</p>');
  } finally {
    await vite.close();
  }
});

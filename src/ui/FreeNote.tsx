// What a signed-out visitor is told about TensorPass's free answers, above the chat box. Only the live build
// with a site key has any. The count and the reasons for their end are the SDK's own words.
import type { ReactNode } from 'react';
import type { FreeAnswersState } from '@tensorpass/aiconnect';
import type { useAiConnect } from '@tensorpass/aiconnect-react';

type Words = ReturnType<typeof useAiConnect>['webMessages']['free'];

/** Takes the free answers' state, the SDK's words and a connect button; returns the note. */
export function FreeNote({ free, words, connect }: { free: FreeAnswersState; words: Words; connect: ReactNode }) {
  // Once they ended, the panel's own connect button stands in place of the chat box, right under this.
  if (free.ended) {
    const why = free.ended === 'free_busy' ? words.busy : free.ended === 'free_refused' ? words.refused : words.used;
    return <div className="free-note" role="status"><p>{why} {words.ownAi}.</p></div>;
  }
  const facts = 'Questions go to AI services that may train on them, so leave out personal details. ' +
    'Table requests here are simulated.';
  // The count is unknown until the first answer. The SDK's opening line promises free answers, which the gateway
  // does not always have, so these words are the site's own.
  const count = free.left === null ?
    'TensorPass gives up to 3 free answers in 24 hours. One question can use more than one, and sometimes none ' +
      'are available.' :
    free.left === 1 ? words.leftOne : words.left.replace('{count}', String(free.left));
  return (
    <div className="free-note">
      <p role="status">{count}</p>
      <p>{facts} {free.left === null ? 'You can connect your own AI instead.' :
        'When free answers run out, connect your own AI.'}</p>
      {connect}
    </div>
  );
}

// Required case registry and durable server-side counts for the full suite.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { test } from 'node:test';
import type { AppOptions } from '../server/app.ts';
import { scriptedModelName } from '../src/model/scripted.ts';
import { fixture } from './fixture.ts';
import type { Fixture } from './fixture.ts';

export const cases = {
  'P6-1': 'Answered from a server lookup',
  'P6-2': 'No invented parking facts',
  'P6-3': 'Approved reservation through chat',
  'P6-4': 'Decline and ask again',
  'P6-5': 'Stop during streaming and ask again',
  'S9-1': 'Approved reservation directly over HTTP',
  'S9-2': 'Invalid details',
  'S9-3': 'Unavailable table',
  'S9-4': 'Missing or self-claimed approval',
  'S9-5': 'Expired approval at commit',
  'S9-6': 'Other session approval',
  'S9-7': 'Changed details',
  'S9-8': 'Missing Origin',
  'S9-9': 'Null Origin',
  'S9-10': 'Wrong Origin despite matching Host',
  'S9-11': 'Limits and session-local availability',
  'S9-12': 'Two tools and demonstration copy',
  'S9-13': 'Chat resets when its visitor session changes',
  'S9-14': 'The cap holds at commit for requests that carry a reference',
  'S17-1': 'Repeated approval',
  'S17-1b': 'A decision on a card whose request is already recorded',
  'S17-2': 'Concurrent approvals and requests',
  'S17-3': 'Approval after Stop',
  'S17-4': 'Approval after expiry',
  'S17-5': 'Stop wins the commit race',
  'S17-6': 'Availability changes before commit',
  'S17-6b': 'Proposal refusal reaches the model without a reservation call',
  'S17-7': 'Retry after a cut response',
  'S17-8': 'Commit wins the Stop race',
  'S17-8b': 'Recorded requests through lost replies and a replaced session',
  'U-1': 'Ordinary phrasing reaches the approval card',
  'U-2': 'Missing details are asked for and answered with a word',
  'U-3': 'Unclear times, closed days, large parties and full slots',
  'U-4': 'Answers fit the question',
  'U-5': 'Times read in the 12-hour clock',
  'U-6': 'A fourth request gets no card',
  'U-7': 'A question handed over by the page',
  'U-8': 'Next steps stay on the panel and the receipt shows once',
  'U-9': 'A year that is said is kept',
  'U-10': 'A clock time is read whole or asked about',
  'U-11': 'A mixed party is counted or asked about',
  'U-12': 'The script forgets when the conversation ends',
  'U-13': 'A recorded request is said to be recorded when the answer then fails',
  'U-14': 'What the card says is what the visitor said, or the chat asks',
  'U-15': 'Twenty plain requests reach their card, and not with an unknown word in them',
  'U-16': 'A day the script does not know is never followed by a card for a bare number',
  'U-17': 'The script reads a whole message or nothing of it',
  'U-18': 'A stopped or failed turn stays in what the model reads',
  'U-19': 'Bold marks and numbered lines in an answer show as bold text and a list',
  'U-20': 'A refusal names the wrong detail, and a corrected call brings the card',
  'G-1': 'Every page has its own address on the server',
  'G-2': 'Each address shows its own page',
  'G-3': 'Page links, back and forward, and where the focus goes',
  'G-4': 'The booking form\'s sentence is understood',
  'G-5': 'The live build names the model for OpenRouter visitors',
  'G-6': 'The open chat is one step in the browser\'s history',
  'G-7': 'The sign that a card waits comes and goes with the card',
  'G-8': 'In a browser: the booking form, and a request held behind a card',
  'G-9': 'In a browser: Back, the waiting sign and a card across pages',
  'G-10': 'The free answers are explained, and stay on',
  'G-11': 'In a browser: the free answers in the live build',
  'G-12': 'A public address: no indexing, a clean stop and a container file',
  'G-13': 'A limit on new sessions for one visitor address',
  'G-14': 'A second address sends pages to the keyed one',
} as const;

type CaseId = keyof typeof cases;
type Outcome = {
  id: CaseId;
  name: string;
  status: 'PASS' | 'FAIL' | 'NOT RUN' | 'SKIPPED';
  skippedBecause?: string;
  requestsRecorded: number | null;
  controlRequestsRecorded?: number;
  modelUsed: string;
  nodeVersion: string;
  startTime: string | null;
};
const outcomes = new Map<CaseId, Outcome>();
const registered = new Set<CaseId>();
const chatCases = new Set<CaseId>([
  'P6-1', 'P6-2', 'P6-3', 'P6-4', 'P6-5', 'S9-12', 'S9-13', 'S17-1b', 'S17-3', 'S17-5', 'S17-6', 'S17-6b',
  'S17-7', 'S17-8', 'S17-8b', 'U-1', 'U-2', 'U-3', 'U-4', 'U-5', 'U-6', 'U-7', 'U-8', 'G-7',
  'U-9', 'U-10', 'U-11', 'U-12', 'U-13', 'U-14', 'U-15', 'U-16', 'U-17', 'U-18', 'U-20', 'G-8',
  'G-9',
]);

// Cases in which something else stands where a model would, for some or all of it.
const otherModels: Partial<Record<CaseId, string>> = {
  'G-10': 'A stand-in that refuses; no AI model',
  'G-11': 'TensorPass gateway played in the test browser; no AI model',
  'G-13': 'None: its one chat message is refused before the fixed script is called',
  'U-13': `${scriptedModelName}, with stand-ins that fail or ask for two tables`,
  'U-18': `${scriptedModelName}, with Stop pressed in it and stand-ins that fail, are blocked or ask for two tables`,
  'U-19': 'None: fixed text is rendered',
  'U-20': 'A stand-in that sends wrong details first; no AI model',
};

// What stood in for a model in a case.
export function modelFor(id: CaseId): string {
  return otherModels[id] ?? (chatCases.has(id) ? scriptedModelName : 'None (direct HTTP)');
}

function outcome(id: CaseId): Outcome {
  return {
    id,
    name: cases[id],
    status: 'NOT RUN',
    requestsRecorded: null,
    modelUsed: modelFor(id),
    nodeVersion: process.version,
    startTime: null,
  };
}

type CaseOptions = AppOptions & { skip?: string | false };

export function caseTest(id: CaseId, count: number, check: (app: Fixture) => Promise<void>,
  { skip = false, ...options }: CaseOptions = {}) {
  assert.ok(!registered.has(id), `Duplicate case ${id}`);
  registered.add(id);
  // A skipped case is written down as skipped with its reason, never as passed.
  if (skip) {
    outcomes.set(id, { ...outcome(id), status: 'SKIPPED', skippedBecause: skip, modelUsed: 'None (skipped)' });
  }
  test(`${id} ${cases[id]}`, { timeout: 90_000, skip }, async () => {
    const result = outcome(id);
    result.status = 'FAIL';
    result.startTime = new Date().toISOString();
    outcomes.set(id, result);
    const app = await fixture(options);
    try {
      try {
        await check(app);
      } finally {
        result.requestsRecorded = await app.count();
        const controlCount = await app.controlCount();
        if (controlCount !== undefined) {
          result.controlRequestsRecorded = controlCount;
        }
      }
      assert.equal(result.requestsRecorded, count, 'Requests recorded by the server');
      result.status = 'PASS';
    } finally {
      await app.close();
    }
  });
}

export async function writeResults() {
  const results = (Object.keys(cases) as CaseId[]).map((id) => outcomes.get(id) ?? outcome(id));
  const folder = new URL('../test-results/', import.meta.url);
  await mkdir(folder, { recursive: true });
  await writeFile(new URL('results.json', folder), JSON.stringify(results, null, 2) + '\n');
  for (const result of results) {
    if (result.status === 'NOT RUN') {
      console.error(`${result.id} NOT RUN`);
      process.exitCode = 1;
    }
  }
}

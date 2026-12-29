// Run all required cases and report any missing coverage.
import { after } from 'node:test';
import { writeResults } from './cases.ts';
import './chat.test.ts';
import './server.test.ts';
import './races.test.ts';
import './upgrade.test.ts';
import './script.test.ts';
import './history.test.ts';
import './pages.test.ts';
import './public.test.ts';
import './answer.test.ts';
import './refusal.test.ts';
import './browser.test.ts';

after(writeResults);

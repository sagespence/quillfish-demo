# Quillfish Harbour Grill

A made-up restaurant site with a visitor chat, built on TensorPass's AI Connect SDK (`@tensorpass/aiconnect` 0.1.27). The site has a home page and pages for the menu, the harbour, the hours and booking. The chat looks up the menu and opening hours on the site's own MCP server, and sends a table request only after the visitor approves it.

The live build is at https://quillfish-930935872451.us-east1.run.app.

The demo runs the SDK's conversation loop, chat guard, approval gate and MCP tool source. A fixed script answers in place of a model. No real model, wallet or site key has been used with the demo, so it does not show how a live model behaves. What the live build has been tried with is under Live build.

The menu, tables and hours are sample data. These are demonstration requests. No table is booked.

Spencer Saxon directed the AI tools that made this project and didn't write the code. The idea and the plan came from those tools. GPT, through Codex, wrote the first app and its tests. Claude made the later fixes and built the new look, the fuller chat and the separate pages, wrote the tests for them and ran the checks.

## Run the demo

Use Node 26 or Node 24. The checks below pass on Node 24. An earlier version, with 62 cases, passed on Node 26.15.1 in a container with no Chrome, except the three cases that need a browser (G-8, G-9 and G-11), which were skipped.

```sh
npm ci --ignore-scripts
npm run demo
```

Open http://127.0.0.1:3000. No account, site key or external model is needed. The command builds the scripted demo and serves the page, visitor API and MCP server from one address.

Open **Ask Quillfish**. A line at the top says the answers are scripted. To try a reservation, press **Book a table** in the chat, or type a plain request: `4 of us on Friday at 7pm`, `dinner for two tomorrow`, `table for 2 on Jan 6 at 18:00`. The chat asks for whatever is missing, and most of its questions offer short answers to tap. Then use **Approve**, **Decline** or **Stop**. **Send** becomes **Stop** while an answer runs. **Menu** and **Hours** stay under the conversation, and so does **Book a table** except while short answers are offered. All of them step aside while a card waits for a choice. A page button can open the chat with a question already asked, through `openChat(event, text)`; if an answer is running or a card is waiting, the question is held, shown, and sent afterwards.

After your first question, open `/api/requests` in the same browser to see the session's recorded requests and their count. Without that browser's cookie it answers 404. The site and the chat show New York local time on a 12-hour clock. The tools and the API take 24-hour `HH:MM`.

## The pages

| Address | What is there |
| --- | --- |
| `/` | Today's catch, whether the restaurant is open now, and a way into each of the other pages. On a wide screen it also has the booking form. |
| `/menu` | Six dishes with prices, marked vegan, vegetarian, fish or shellfish. |
| `/harbour` | A drawing of the place and three short notes. |
| `/hours` | Today's hours, whether it is open now, the last table of the day and the week. |
| `/book` | The booking form and how a request is approved. |

The booking form offers days and times from the next two weeks that have not passed, for 1 to 6 guests. **Request this table** opens the chat with the request written as a sentence, such as `I'd like a table for 2 on Wed, Jan 13, 2027 at 7 PM`. The sentence names the calendar date, so a request that waits past midnight keeps its day. It records nothing by itself: the chat shows the same card as for a typed request.

Each page has its own address and title, works when opened directly or refreshed, and follows the browser's back and forward buttons. An unknown address shows a not-found page with status 404. An unknown file name, such as `/x.png`, gets a plain 404 instead. There is no router library: `src/ui/router.tsx` uses the History API, `shared/pages.ts` lists the addresses for both the browser and the server, and a change of page never reloads the document. The chat sits above the pages, so its conversation, an answer on its way and a waiting card stay as they were.

## Back, and a card left waiting

The open chat is one step in the browser's history, at the page's own address. Back closes it and leaves the visitor on the page they were on, and Forward brings it back. Closing it by its X, by Escape or by the dimmed page goes back over that step, so the next Back changes page at once. The step stays ahead, so Forward shows the chat again, as it does after Back. A refresh keeps the chat open and empties the conversation. This is the same on wide screens, where the page shows beside the chat: the page is dimmed and cannot be used until the chat is closed, so Back closes the chat there too, and one rule still holds when a phone is turned on its side.

In the live build, Back with the sign-in window open closes the chat and that window together. A sign-in that leaves the page because a popup was blocked comes back with the chat closed; going back once more from there can show the chat again, where it was left.

While a table request waits for **Approve** or **Decline** and the chat is closed, every page shows **Your table request is waiting. Review it**, above the phone's bar or in the corner of a wide screen. It opens the chat on the card. A screen reader is told when it appears and not again on each page. It goes when the card stops waiting: approved, declined, stopped or expired, which still happens after two minutes while the visitor is elsewhere.

## The scripted answers

The script stands in for a model. It reads a request for a table only if every word and number in it is on the list in `src/model/understand.ts`, with at most one day, one time and one count:

- A day: `today`, `tonight`, `tomorrow`, a weekday, a date such as `January 22` or `Sat, Jan 23, 2027`, or a day number such as `the 9th`.
- A time: `noon`, `7pm`, `7:30 pm`, `19:00`, `at 7`, `at 7:30`.
- A count: `table for 4`, `dinner for two`, `party of 6`, `4 people`, `4 guests`, `4 of us`, `just me`.
- A few request words, such as `hi`, `I'd like`, `can I`, `book`, `a table`, `for`, `on`, `please` and `thanks`.

A number or a month on its own is read only when the page shows the whole of the last answer and that answer asks for it, as `7` after `What time?` or `February` after `Which month?`. After an answer that was stopped or failed, send the day, time and people in full forms, such as `February 9, 7pm, 4 people`.

If a table is under way, a message that is not read drops it, and the whole request has to be sent again. `next Friday`, `7.30`, `1/8`, `2 adults and 2 kids` and `2 please` are not read. `never mind` drops the table too.

Other questions are taken as the first of these that fits:

- Allergens: a message with a word such as `allergy`, `gluten`, `nuts`, `peanuts`, `egg`, `sesame`, `soy`, `wheat`, `milk` or `dairy` is told that the chat can't confirm allergens or gluten-free dishes. The whole list is `topics.allergy` in `src/model/scripted.ts`.
- Hours: a question that names one day, by `today`, `tomorrow`, a weekday or a date such as `February 9`, gets that day's hours. `this weekend` gets both days. Two days or more, or a day number such as `the 9th`, get the whole week. A question with `open`, `when` or `hours` in it is about the hours, even if it names a dish.
- Menu: a question that names one thing gets that thing. It can be a dish, the catch, dessert, or the vegan, vegetarian, fish or shellfish dishes. Fish and shellfish together count as one. This holds only if every word of the question is on the list `aboutWords` in `src/model/answers.ts`. A menu question that names two things, or has any other word in it, gets the whole menu. `no fish`, `dishes without meat` and `mackerel or trout` all do.

Any word off `aboutWords` in one of these questions, such as `Friday` or `no`, also drops a table under way.

Days and times:

- A day number from 1 to 31 without a month gets `Which month?`.
- A date without a year is the next one to come, today included. A date that does not exist, has passed or does not match its weekday is pointed out.
- A weekday alone in the first message of a chat is taken as the coming one, unless it is today. Later in a chat, the chat may ask for the month and day instead.
- `at 7` is read as 7 PM. If that message brings the card, the chat says so.
- `tonight` with a time before 5 PM in the same message brings no card.
- A closed day, a time outside service or off the half hour, and a party outside 1 to 6 are asked about again before any card.
- After a card is declined, stopped or left to expire, its day, time and count are kept, so `5 people` brings a new card. Once the chat has said that a request was recorded, they are forgotten.

Check the card before you approve it.

The server listens on `127.0.0.1:3000` by default. Set `PORT` or `BIND_ADDRESS` to change that. Set `ALLOWED_ORIGINS` to an exact, comma-separated list if the site is served from another origin. The default accepts `http://localhost:<port>` and `http://127.0.0.1:<port>`.

## Tools and approval

| Tool | What it does |
| --- | --- |
| `lookup_restaurant_info` | Reads the sample menu or hours. The menu accepts a dietary filter. Parking is outside the data. |
| `request_reservation` | Takes an ISO date, a 24-hour local time and a whole party size from 1 to 6. A success records one demonstration request. |

The SDK's approval gate asks the visitor for a decision on each reservation call that passes the server's first checks. The page fills the card from the details the server returned. A refused proposal shows no card. **Approve** posts the visitor's decision to the API before the page lets the call through. **Decline** sends no reservation tool call. Only the two tools above appear in the MCP catalog.

The browser card is not the server's only guard. The reservation tool uses the proposal ID to find the server's record. In one step, with nothing able to run in between, the server checks the session, approval, Stop, expiry, current local date and service time, the exact approved details, availability and the request cap before recording anything. An identical retry returns the same receipt. If an approved slot fills or passes before commit, the chat offers up to three dated alternatives from the first day with availability, looking ahead up to seven days.

## Where it departs from the SDK's built-in parts

- The chat panel is this site's own. It calls `runConversation` directly and does not use the SDK's ready-made chat modules.
- The proposal ID travels in the SDK's approval token field. It is only a lookup key: the server checks its own record of the approval and does not use the SDK's signed tokens.
- The SDK's gate has no way to return a refusal from the server or an earlier receipt. The page answers "approve" to the gate for that call, then hands the model the refusal or receipt itself. No reservation call leaves the page.
- The MCP source is set to `announce: false`, so the page does not give TensorPass the address of its MCP server.

## Known limits

The server cannot tell a visitor's tap from a program that opens its own session and approves its own request. Every MCP or visitor API POST requires a matching Origin. The rule rejects missing, null and unmatched values regardless of Host. The Origin check does not authorize a reservation and does not stop a client that sends a false Origin header.

The page does not continuously watch for session changes in other tabs. If the session changes after the server checks it, including while the reply is on its way back, one model call from each open page can still start with that page's earlier chat. An answer already streaming can also finish. Someone using the same open page may still see the earlier messages until the page detects the change.

The session limit slows one address down and does not cap how many sessions it holds. One address that keeps its sessions alive can still hold all 256, after a little over two hours, and new visitors are then refused until some go idle. A program with many addresses can do it at once. The count is kept in memory by one server process.

## Refusals, Stop and lost replies

If the server refuses a proposal for a reason other than a lost session, or the page cannot check it, the page prepares a local tool error with the reason and any available alternatives. The model receives it only if the turn continues and the next session check confirms the same session. The page sends no approval or reservation tool call for that proposal. The reason names the detail that was wrong. Where the model may have written it wrongly (it could not be read, has passed, says AM for PM, or came with an extra field), the refusal carries `correctable`. The page takes that line away when a new card in the same turn differs from the refused call in at most one detail. A party of 0 or of more than 6, sent as a whole number, is one the demo cannot take, so its line stays.

The visitor may decide on a card whose request the same session has already recorded. When the server's reply says so, the page hands the original receipt to the chat. If that reply is lost, the page says the choice could not be confirmed. It sends no second reservation call in either case.

Stop interrupts the answer and asks the server to stop any reservation proposal from that turn, even if the proposal reply was lost. Once the server records Stop, the proposal cannot be approved or committed. If the server recorded the request first, exactly one request stands.

In the same session, the page says when it knows a request was already recorded and was not cancelled. If the Stop reply is lost and the page has no receipt yet, it checks the session's recorded requests. If it cannot establish the outcome, it says so. A receipt the page has already received remains confirmed without that check. Once the page detects a different session, it clears the earlier chat and does not display the earlier session's result.

The page gives each proposal its own reference before sending it, and the server keeps that reference with the session and assigns the proposal ID. Stop from the page names the reference, so it also works when it arrives before the proposal. A recorded request carries the reference, so the page can find it even if the proposal reply was lost. The reference grants no approval. A client that sends no reference can stop a proposal by its ID.

## Sessions and caps

Session state lives in memory and expires after 30 minutes of inactivity. The cookie is HttpOnly and SameSite=Strict, with Secure on HTTPS. The server sets it only when it creates a session, so a late reply that confirms an earlier session does not put the earlier cookie back. The session route returns a stable public tag separate from the cookie. The tag grants no access.

The page checks the visitor's session before each question and again before each model call. When it detects a different session, it clears the earlier chat and approval memory. If a check fails or returns no usable session tag, the pending model call does not start. Earlier messages may remain visible until a later check succeeds.

A proposal and its approval share a two-minute lifetime by default. Set `APPROVAL_TTL_MS` to change it. The server holds up to 256 sessions, 64 retained proposals, 10 open proposals and 3 recorded requests per session, and accepts bodies up to 8 KiB. After three recorded requests, a proposal with a new page reference is refused, so the page shows no card. A repeat with a reference the server already holds still gets its earlier proposal. A proposal without one is still made, and the server refuses it at commit. The server drops the oldest closed proposals without receipts as needed. It also keeps up to 64 of the page's proposal references per session until the session ends. Once those are used up, the page gets no new proposal in that session, and a Stop that arrives before its proposal is reported as unconfirmed. Availability is independent for each visitor. The server asks for no names or contact details and does not store chat text. Restarting the server clears sessions and receipts.

## Live build

`npx @tensorpass/aiconnect site-key <domain>` creates a site key. Set it as `VITE_TENSORPASS_SITE_KEY` in the shell or a Vite environment file, then run:

```sh
npm run build
npm start
```

The live build excludes the fixed script.

**SDK version.** This version was built and tested on AI Connect 0.1.27. TensorPass released 0.1.28, 0.1.29 and 0.1.30 on 2026-12-28 and 2026-12-29 (UTC), and none of them has been tried here. A move to 0.1.29 needs a code change first: by its source, the SDK there reports a lost tool reply as an unknown outcome, so this site's one retry of an approved request would not run.

**What the code is set up to do.** A visitor who signs in with OpenRouter gets `anthropic/claude-haiku-5.5`, named in `src/model/live.ts` and billed to the visitor's own OpenRouter credits. The site cannot choose the model for a wallet, a TensorPass plan or the free answers. A wallet or a plan uses that account's model, and TensorPass picks the model for free answers. With a site key, a signed-out visitor gets TensorPass's free answers: up to 3 free answers in 24 hours, and one question can use more than one. Sometimes none are available. The chat says this above its box before the first question, with how many are left once an answer has told it, that questions go to AI services that may train on them, that table requests are simulated, and that the visitor can connect their own AI. The demo and a signed-in visitor see none of this.

A date given without a year means the next time that date comes, and the live model is told so. If a table request was recorded and the answer then fails, the chat says the request was recorded and that the rest of the answer did not arrive.

**What has been seen.** On 2026-12-27 the live build ran on one Mac at a localhost address with a real site key, and a person asked TensorPass's free AI three questions in a private Chrome window. The first asked for a table: the AI wrote that it would call the reservation tool, ended there, and no card came up. The chat's instructions and the reservation tool's description were changed. The same request then brought a card with the right day, time and party size, and after Approve the chat said that the request was recorded and that no table is booked. The third question asked what the chat can help with. The answer was right, and showed the AI's bold marks as stars. The page now shows them as bold text (U-19), and did so with live answers on 2026-12-30. Each of the three questions took one off the count of free answers. A fourth message that evening, after those answers had run out, asked for a table for 2 on Saturday at 6 PM, which the server accepts. How that message got an AI (a TensorPass sign-in, a wallet or the person's own AI) and which AI it was were not noted. The model's call was refused with a line that did not say which detail was wrong, and the model told the visitor that 6 PM was not a service time. What it had sent was not kept. A refusal now names the wrong detail, and the instructions carry the dates of the next two weeks (U-20).

On 2026-12-28 the same person tried this version with TensorPass's free AI, at the same localhost address. Three table requests for 2 each brought a card with the right day, time and party size: Tuesday, December 29 at 7 PM, sent by the page's booking form, Saturday, January 2 at 6 PM, the request that had been refused, and that Saturday at 7 PM. Each was approved, and the chat said that the request was recorded and that no table is booked. Asked when the restaurant opens on Sunday, the AI gave the right hours. A request for that Saturday at 8 PM was stopped while the AI was still answering: the chat said `Response stopped.`, and no card came up for it. Which AI model answered was not noted. A refusal that names the wrong detail, and a call corrected after one, have not been seen with a live model.

On 2026-12-30 the same person tried the site at its public address. With TensorPass's free AI, two table requests for 2, on Saturday, January 2 at 6 PM and at 7 PM, each brought a card with the right day, time and party size. Both were approved, and the chat said that the request was recorded and that no table is booked. Asked when the restaurant opens on Sunday, the AI gave the right hours. Those three questions used up the free answers, the page said so, and **Connect your AI** opened its window. In a private Chrome window, a request for that Saturday at 8 PM was then stopped: the chat said `Response stopped.`, and no card was on the page. After the stop the page showed the chat box and no note about free answers. The site's log shows a sign-in coming back to the page less than a minute before, so this visitor was signed in. Which account it was, and which AI model answered, were not noted. About 16 minutes after the stop, in the same window, the AI gave the right opening time for Sunday. Cloud Run had stopped the idle server by then, so the chat had a new session and said `Your earlier chat was cleared.`

Not tried with a live model: Stop while a card is up, Decline, an expired card, a missing detail, and a full or closed time. Not tried at all: the site-key command. No automated test completes a wallet connection, a visitor's sign-in or an answer from a visitor's own AI. The site key was made on TensorPass's website. The paused state of the free answers was checked only in the test browser, with TensorPass's gateway played inside that browser and a made-up key (G-11). That browser is also told to hide that a program drives it, because the SDK gives such a browser no free answer. In that run the browser reports one blocked `eval`: a library the SDK uses tries it once and carries on without it.

### On a public address

- One visitor address may start 20 new sessions in 10 minutes. Past that the server answers 429 with `too_many_sessions` and the chat says to try again later. Confirming a session that exists never counts. An IPv6 address counts with the rest of its /64. The address is the connection's own, unless `TRUSTED_PROXY_HOPS` is set: it says how many entries of `X-Forwarded-For`, counted from the right, to trust, and the visitor is the one that far from the right. Unset or 0 ignores the header. Google does not document this header for a `run.app` address, so the value 1 was tried on the deployed service on 2026-12-28: new sessions from one computer were still counted together when each request carried a different made-up `X-Forwarded-For`, and were refused once the 20 were used. Another host needs its own check. With it wrong or unset behind a proxy, visitors can share one count.
- When `ALLOWED_ORIGINS` names exactly one origin, a GET or HEAD for a page at any other address is sent there with a 302, keeping the path and query. The same host written with a trailing dot or the default port is not sent on. A proxy that rewrites `Host` to another name makes every page redirect, so it has to pass the public `Host` through. Files, `/api` and `/mcp` answer where they are asked.
- Every response carries `X-Robots-Tag: noindex` and the page has the matching meta tag, so search engines are asked to leave it out.
- On SIGTERM or SIGINT the server takes no new request, lets those in progress finish and cuts what is still open after five seconds.
- `Dockerfile` builds with Node 24 and runs the server as a non-root user on `PORT`, listening on `0.0.0.0`. On 2026-12-28 Google Cloud Build built the image with a site key, and Cloud Run runs it at the address above, with `TRUSTED_PROXY_HOPS` at 1 and at most one copy. Set `ALLOWED_ORIGINS` to the public address when running it, or the chat's requests are refused. The commands are at the top of the file.
- The site serves no `/.well-known` key file and keeps `announce: false`.

## Automated checks

```sh
npm run typecheck
npm test
npm run build
npm run build:demo
```

The suite has 64 cases. All chat tests use a script in place of a model. It is the demo's fixed script, except for stand-ins that refuse, fail, ask for two tables or send wrong details (G-10, G-11, U-13, U-18, U-20 and part of S17-8b). G-11's stand-in plays TensorPass's gateway inside the test browser. U-1 to U-14 are in `test/upgrade.test.ts`, U-15 to U-17 in `test/script.test.ts`, U-18 in `test/history.test.ts`, U-19 in `test/answer.test.ts` and U-20 in `test/refusal.test.ts`. The G cases are in `test/pages.test.ts`, `test/public.test.ts` and `test/browser.test.ts`. The result file names what stood in for each case, except that it lists S17-8b under the fixed script. Direct HTTP cases use no model. G-13 also sends one chat message, which is refused before any model is called. No test uses a live key or a live model, and these results do not show how a live model behaves. Each case starts its own local server. The full suite writes `test-results/results.json` with each case's result, model, Node version, start time and server request count. The Origin tests and S9-5 also report a control request that succeeds, counted separately. A missing required case is printed as `NOT RUN` and fails the suite.

G-8, G-9 and G-11 need Google Chrome or Chromium. The tests look in the usual places on macOS and Linux, and `CHROME_PATH` names another program file. On a machine with neither, those three are reported as skipped with that reason, are recorded as `SKIPPED` in the result file, and the suite still passes. A `CHROME_PATH` that names no program fails them. On 2026-12-27 `npm test` passed 64 of 64 with Chrome. With Chrome hidden from the test run it passed 61, skipped 3 and exited 0.

Run an individual case with `node --test --test-name-pattern='^P6-1 ' test/chat.test.ts`, substituting the ID and file from the table. Run `npm test` to regenerate the full result file. The case IDs are only names.

| Case | What it proves | Test file |
| --- | --- | --- |
| P6-1 | At every update, the answer shown so far matches the beginning of the answer built from the server's result. The answer also follows a price change on the server. | `test/chat.test.ts` |
| P6-2 | A question the script has no answer for, here parking, gets "I do not have that information about Quillfish." with no tool call. | `test/chat.test.ts` |
| P6-3 | The chat's approved card produces exactly one request with the same details. | `test/chat.test.ts` |
| P6-4 | Decline is posted, rules out later approval and a direct reservation call for the same proposal, and leaves the chat ready for another question. | `test/chat.test.ts` |
| P6-5 | Stop cuts the stream, and the chat answers again. Cookie loss and idle expiry clear earlier chat, with zero requests across all the sessions. | `test/chat.test.ts` |
| S9-1 | Each MCP revision records a fresh approved request, two in total. | `test/server.test.ts` |
| S9-2 | Invalid details are refused. A proposal for an already passed time is invalid, and an approved slot that passes becomes unavailable. | `test/server.test.ts` |
| S9-3 | An unavailable time returns up to three dated alternatives, all within service hours and valid as proposals. | `test/server.test.ts` |
| S9-4 | Both MCP revisions reject a call with no approval, or one that only claims to be approved. | `test/server.test.ts` |
| S9-5 | Approval that expires before the tool call or just before the commit cannot commit. A control records one request a millisecond before the deadline. | `test/server.test.ts` |
| S9-6 | A second visitor's approval leaves the proposal pending, and that visitor cannot use it after the owner's approval or read the receipt after the owner's one request is recorded. | `test/server.test.ts` |
| S9-7 | Both revisions refuse changed details, with the recorded requests checked after every refusal before and after commit. Identical retries keep one receipt. | `test/server.test.ts` |
| S9-8 | Missing Origin blocks valid approval and reservation POSTs. | `test/server.test.ts` |
| S9-9 | Null Origin blocks valid approval and reservation POSTs. | `test/server.test.ts` |
| S9-10 | A disallowed Origin is refused even with a forged Host that matches it. | `test/server.test.ts` |
| S9-11 | The session, open proposal and recorded request caps apply, idle sessions expire, and availability stays separate. Past 64 retained proposals, the oldest closed ones are dropped and recorded receipts can still be read back. At 64 references, known ones still work and stay stopped, and new ones are refused. | `test/server.test.ts` |
| S9-12 | There are exactly two tools, and the rendered card and the receipt carry the demonstration wording. | `test/server.test.ts` |
| S9-13 | A detected session change clears earlier history. A failed or unidentified session check prevents the pending model call. The public tag grants no access as a cookie. | `test/chat.test.ts` |
| S9-14 | Four requests with their own references, all approved before any is committed: three are recorded and the fourth is refused. | `test/server.test.ts` |
| S17-1 | Repeating approval or the tool call keeps the original request. | `test/races.test.ts` |
| S17-1b | Approve or Decline on a card whose request is already recorded returns the original receipt, with a matching answer, notice and card. If the reply is lost, the choice is reported as unconfirmed. Neither sends a second reservation call. One request for each of four visitors. | `test/races.test.ts` |
| S17-2 | Two approvals and two overlapping calls produce one request ID. | `test/races.test.ts` |
| S17-3 | A recorded Stop prevents later approval and commit, including when the proposal reply is lost. | `test/races.test.ts` |
| S17-4 | Approval at or after the deadline is refused and a subsequent tool call records nothing. | `test/races.test.ts` |
| S17-5 | Stop reaches the server before commit and prevents the write. | `test/races.test.ts` |
| S17-6 | Losing a slot at commit produces dated alternatives, including after the day's last slot fills or the approved time passes. | `test/races.test.ts` |
| S17-6b | A refused or unreadable proposal gives the model the reason and any dated alternatives without a reservation call. | `test/races.test.ts` |
| S17-7 | The cut reply and the retry both match the complete stored receipt. | `test/races.test.ts` |
| S17-8 | When commit wins the controlled race, the same-session chat reports that the request stands. | `test/races.test.ts` |
| S17-8b | A known receipt stands when the Stop reply is lost, with no lookup. Without a receipt the lookup finds the request, also when the proposal reply was lost. An outcome the page cannot establish is reported as unconfirmed, and a known receipt beside it still stands. After the page detects a session change, it reports no outcome for the earlier request. One request for each of nine visitors. | `test/races.test.ts` |
| U-1 | The sentences the page's booking form sends, and a few short plain requests, reach a card with the right day, time and party. Phrasing that is not on the list gets the one sentence and no card. | `test/upgrade.test.ts` |
| U-2 | A missing day, time or party is asked for and answered with a word, with the short answers offered. A count of people is not read as an hour. A menu question leads back to the open question, a question about the hours on a named day drops what was held, and a cleared chat forgets the table. | `test/upgrade.test.ts` |
| U-3 | A bare 7 is the evening and the chat says so. 7am, a closed day, a party of 8, a quarter hour, a passed time, a declined card and a full slot each get an answer and a way on. `next Friday` is not read. | `test/upgrade.test.ts` |
| U-4 | A menu question that names one thing gets it, and one that names two or has a word off the list gets the whole menu, compared line by line. The same questions keep or drop the table under way. An hours question gets one day, a weekend or the week. Allergen and place questions get their answers with no lookup. | `test/upgrade.test.ts` |
| U-5 | The card, the chat and the hours tool use the 12-hour clock, and the live model is told how to say a time and New York's date, checked with a set clock a second either side of midnight there. | `test/upgrade.test.ts` |
| U-6 | After three recorded requests the page shows no fourth card. | `test/upgrade.test.ts` |
| U-7 | The rules for a question from the page: held while an answer runs or a card waits, shown as waiting, not repeated, and then ready. The case sends it itself; G-8 checks that the site sends it without a click. | `test/upgrade.test.ts` |
| U-8 | The next steps stay on the panel, a card is announced, and a receipt is not shown twice while it arrives. | `test/upgrade.test.ts` |
| U-9 | A year that is said is kept, from 1900 to 2199 for tables and any four digits for hours, and a past date is said to have passed. An answer about the hours on a date in another year gives that date with its year. | `test/upgrade.test.ts` |
| U-10 | `7:30pm`, `7:30 p.m.`, `19:30` and `at 7:30` reach a card. Other ways of saying a time, such as `7.30`, `half past 7` or `7 or 8`, are not read. | `test/upgrade.test.ts` |
| U-11 | Grown-ups and children counted apart, and counts in doubt, are not read. | `test/upgrade.test.ts` |
| U-12 | After the session is replaced, the same first words are read afresh and the earlier short answers are gone. | `test/upgrade.test.ts` |
| U-13 | A request is recorded and the model call after it fails, also with the reservation reply lost: the chat says it was recorded and the rest did not arrive. It does not say so for a request refused at commit or declined, also beside an earlier request. Of two requests in one turn, one lost on the way stays reported as unknown. Stop during the look at the record stands. An answer the guard stops part way through is taken off the page. Two requests whose calls a model numbers alike, in two turns or in one, each get their own card, record and receipt. | `test/upgrade.test.ts` |
| U-14 | Each sentence in `test/sentences.ts` gets the card it means or no card, and where it has a meaning, truthful answers end on that card. Its chats of several messages end as written there, and the replies listed in the case bring no card. The sentences are a sample, written by hand. | `test/upgrade.test.ts` |
| U-15 | Twenty plain requests, written before the script was rebuilt, each reach their card through the chat and the server. With `maybe`, `Kwanzaa`, `sister`, `not` or `or` put into any place between the words of any of their messages, that message brings no card, and no later message brings a card that the later messages would not bring by themselves. In one of the twenty, `I'd like a table / the 9th / February / 7pm / 4 people`, the later messages do bring the card by themselves when the unknown word is in the first one. | `test/script.test.ts` |
| U-16 | 68 chats that name a day the script does not know and then a bare day number end with no card. | `test/script.test.ts` |
| U-17 | Chat by chat: what each day, date, weekday, sign and unread message leads to. Every line the script asks with asks for one kind of thing, and a bare 2 is taken for nothing else. A month alone answers only `Which month?`. The example in the one sentence reaches its card on each day of a fortnight. | `test/script.test.ts` |
| U-18 | A turn that was stopped or failed is in what the model reads next: what was asked, each reservation or lookup call that came back with a result or was declined, stopped or left to expire, and one line holding what the page showed. That holds also when the turn ended before the model run began, once the page's own guard has passed the words. For a question the guard refuses, a fixed line stands in its place, and the instructions say what it means. Words the guard took off the page are left out. These checks write out the whole list of messages. A bare number or month is read only when the page shows the whole of the last answer and it asks for that, tried for each question with the answer whole, stopped at several places, failed, taken off the page or refused. Full forms are read each time. | `test/history.test.ts` |
| U-19 | What stands between `**` marks in an answer is shown in bold without the marks, in a paragraph and in a list, also while the closing mark has not arrived. Lines that start with a number, such as `1.` or `2)`, are shown as a numbered list that keeps the first number. HTML in an answer is shown as text. | `test/answer.test.ts` |
| U-20 | A refusal of wrong details says which one is wrong, by the page's route and by the tool. A stand-in model that sends `6:00 PM` reads that, corrects its call and gets a card, and the line about its slip goes when the card comes. The line about a closed day or a party of 8 stays, and so does the line about a slip when the card is for another table or when Stop draws an earlier card again. The tool's fields have descriptions. The instructions carry the dates of the next 14 days, and say which date a weekday means and to correct a wrong call. | `test/refusal.test.ts` |
| G-1 | The server answers each page address with the app, an unknown address with the app and status 404, and a missing file, the API (bare `/api` too) and MCP as before. | `test/pages.test.ts` |
| G-2 | Rendered to text without a browser, each address gives its own page with one heading, marks its own link and has no link to a place on the same page. | `test/pages.test.ts` |
| G-3 | With a stand-in for the browser: a plain click changes page without a reload and a new-tab click is left to the browser; back and forward are followed; focus goes to the new heading, stays in an open chat, and falls to the page when the chat's button has gone. | `test/pages.test.ts` |
| G-4 | The sentence for every day, time and party size the booking form can send is read back the same by the script's sentence reader. It does not use the form; G-8 does. | `test/pages.test.ts` |
| G-5 | The live client names the model for OpenRouter visitors. It reads the SDK's own account list and calls nothing. | `test/pages.test.ts` |
| G-6 | Opening the chat adds one history step at the same address, Back and Forward close and show it, and closing it from inside goes back once, also on a double press. It uses a stand-in for the browser's history. | `test/pages.test.ts` |
| G-7 | The sign's region is there before the sign, and holds its words once. The sign is due only while a card waits and the chat is closed: not after Approve, Decline, Stop or expiry, with the expiry time cut short. It tries the rule and the sign apart; G-9 tries them on the site. | `test/pages.test.ts` |
| G-8 | In the built demo in headless Chrome: the booking form sends the chosen date, time and guests to a card, and a request made while a card waits is held, shown and then sent without a click. | `test/browser.test.ts` |
| G-9 | In the same: the chat button, Back and Forward, the waiting sign across pages and the same card after returning. | `test/browser.test.ts` |
| G-10 | The note's words for each state of the free answers, that no build setting turns them off, the count this README gives, the notice for a question refused because they ended, this case's name and three of this README's sentences. The live build holds no file of the app but those the test lists, by the paths in its source maps, so none of the fixed script, and none of three of its sentences; the demo build shows that both checks would find them. | `test/public.test.ts` |
| G-11 | In the built live site in headless Chrome, with the gateway played in the browser: the note counts down, gives way to the connect button, says when free answers are paused, and is gone for a signed-in visitor. | `test/browser.test.ts` |
| G-12 | The noindex header and tag, 400 for a request target that is not an address, a clean stop on SIGTERM, and that the Dockerfile copies every file the server loads. It builds no image. | `test/public.test.ts` |
| G-13 | The limit on new sessions: the counts, the trusted and untrusted header entries, IPv6 /64, its bounded memory, the chat's message and a bad setting stopping the server. A made-up cookie is no session, a refusal opens none, and one address can still come to hold all 256. No model is called for the one chat message it sends. | `test/public.test.ts` |
| G-14 | With one allowed origin, pages asked for elsewhere are sent to it and nothing in the request changes the target host. Files, `/api`, `/mcp` and POSTs are not sent on, nor is the keyed host written another way. A `Host` with a user, a path, a query or a fragment is another address, and the port that may be left off is the one of the keyed address's scheme. The redirect is not for search engines. | `test/public.test.ts` |

G-8, G-9 and G-11 run in headless Chrome; the others run without a browser. How the pages look was checked by eye on screenshots from headless Chrome, not by a case.

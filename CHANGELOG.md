# CHANGELOG

Newest first. 2-4 lines per task: what changed, where, how it was verified. Archived decisions at the bottom.

## 2026-12-12 - Family Hub 2 test build (branch ai/rebuild, prerelease)
- New bottom bar (Today, Calendar, +, Money, Ask AI); More moved to the header; one quick-add sheet with chips + voice.
- Today: plan first, Everyone / Mine / partner filter, colour stripe per person, ideas folded into one row.
- Android: home-screen widget (today's plan, no money), long-press shortcuts, familyhub://tab/<name> links.
- Money card: points to entering today's balance (the old "connect your bank" text predates the Plaid removal).

## 2026-12-12 Bank link (Plaid) removed
- The owner removed the live bank connection. Gone: Connect bank / Refresh / Fix / Remove, the bank sync, webhook and
  link routes, and the bank and payday pushes that came from it. Past transactions stay.
- The Worker's 6 h job cuts any stored bank link at Plaid's side, deletes it, then runs the daily review for every hub.
- Money now comes from the phone's bank alerts (counted right away, no longer "pending") plus statement imports, which
  confirm a matching alert row and fix its name and date. A weekly + payday check against the bank catches misses.
- Verified: `npm test` (63), `npx vite build`.
- CI (owner's OK): the Worker deploy no longer needs PLAID_SECRET, so the GitHub Plaid secrets can be deleted; the
  Worker keeps its own copy until a deploy replaces its secrets, for the one-time link retirement.

## 2026-12-12 Ask AI: fresh operation status
- Opening Ask AI re-reads the operation feed, so answers never use status from before the last change.

## 2026-12-12 Ask AI overhaul, stage 3: requests to the phone worker
- New `ask_operation` tool: Ask AI can pass a request to the phone worker ("rerun the money check"). It waits for
  Confirm, then goes to the phone's local inbox (127.0.0.1 only). The worker treats it as untrusted until the owner OKs
  anything beyond status and app work.
- Requests about money, trades, payments, passwords or codes are refused three times: in the app, by the phone's
  inbox, and by the worker's own rules.

## 2026-12-12 Ask AI overhaul, stage 2: "do our numbers match?"
- The operation feed's money check now carries a verdict (MATCH / NO MATCH / rerun), both totals, each gap, the extra
  rows and how to fix them. Ask AI answers from it, with Wealthsimple as the master, without reading the raw report.

## 2026-12-12 Ask AI overhaul, stage 1: the household operation
- New read-only `operation` tool: TEV3 paper status, phone worker jobs, PC requests, business backlog, routines and the
  last Wealthsimple check. Served only by the phone worker on 127.0.0.1 (Android allows plain http to 127.0.0.1 only).
- Everything from the feed is redacted before the model sees it (long numbers keep their last 4; passwords, codes,
  keys and tokens are hidden).
- Hard rules in the prompt: read-only on Wealthsimple, ADP, banks and trading; never passwords or account numbers;
  Wealthsimple is the master for money. Design: docs/ASKAI_OVERHAUL.md.

## 2026-12-12 Wealthsimple is the master
- A Wealthsimple statement import now also moves a matched bank row to the statement's date (the bank feed is sometimes a day off); the next bank sync keeps it.
- Pending charges (bank alerts and the bank's own pending records) stay out of the month's totals until they post.

## 2026-12-12 Bank feed vs Wealthsimple: refunds, names, missing account
- Found: the Wealthsimple card feed sends every card row as "Prepaid Card" (no store, refunds as purchases, wrong
  Plaid category); only one Wealthsimple account is connected, so the other account's payments never arrive.
- shared.js `sameMoney`/`twinFix`/`ownTransferPairs`/`unlinkedAccounts` (tests: test/twins.test.js): alerts and
  statement refunds now name the bank row and flip a refund booked as a purchase; sync keeps edited kind (and fixes on
  a pending row carry to its posted one); own-transfer pairs need both legs to be transfers (no e-Transfers);
  Money shows "Not connected: <account>" with "Add it to the connection" (Plaid update mode, account selection).

## 2026-12-12 Bills clear from unnamed bank rows
- `billForPayment` in shared.js (Worker sync + new client `settleBills`): unnamed bank rows pay a bill on exact amount,
  5-day window, single candidate. Tests: test/bills.test.js. Refund sign and missing merchants still open (HANDOFF §5).

## 2026-12-11: ai/tests merged to main
- Unit tests (`npm test`, run in CI before the build) and the handoff system are on main.

## 2026-12-11: handoff protocol fix
- `CLAUDE.md` Session end: never say "safe to /clear" while a question is open; record it in `HANDOFF.md` §4 under
  "Awaiting the user's decision:" and end with "Waiting on your answer before /clear."

## 2026-12-11: session handoff system
- `HANDOFF.md` rewritten into the fixed template (250-line limit); detail moved to `docs/FEATURES.md`, `docs/DEV.md`.
- New `CHANGELOG.md`; `CLAUDE.md` gains mandatory session start/end blocks; `AGENTS.md` points at the new sections.
- Docs only, branch `ai/tests`.

## 2026-12-11: unit tests (another session, branch ai/tests, commit d1eaa1e)
- `test/*.test.js` with `node:test` for plan, money, shared, cal, recipes, meals; `npm test`; CI runs it before the
  build (`.github/workflows/android.yml`). CI run 156 passed. Not merged to main yet.

## 2026-12-11: ai/people merged (release v155)
- Private assistant memory per person, asker-aware Ask AI, own pay first + "Whose pay is X?", bank-based Today box,
  Money > Subs and This paycheque switches, bank alerts -> Pending (native `BankNotifService`, Worker `/sync` settles),
  private-to-phone chats with Invite, chat box back at the bottom, Settings > Colours. See `docs/FEATURES.md`.
- Verified on the phone (test builds v145-v153): click-through smoke test with no errors, New chat answered, Virgin
  bill switch moved the Today box $639 -> $752 -> $639, Wealthsimple alert wording parsed. Fixed: New chat crash
  (`two` undefined in `vAsk`), Vite build failure (stray `: ''` in `snapshot`).

## 2026-12-10: ai/revamp merged (release v143)
- Schedule + money first (Today/Calendar/Money/Ask AI/More), phone calendars, pay reading, Memories in R2, Settings >
  Usage, Ask AI chat list, assistant intelligence (know.js, dateSheet, fact-check, tools household/know).
- Verified on the phone; AI exam on Cloudflare Gemma 1.5/5 -> ~4.5/5.

## Archived decisions (moved from HANDOFF; full text as it was)
- 2026-12-11: Ask AI chats are private to the phone (never leave it) until shared with Invite; shared chats live in
  `households/{hid}/chat`. Uninstalling the app loses private chats (user asked for phone-private).
- 2026-12-11: assistant memory split: family notes stay in `households/{hid}.memory`; personal notes in `users/{uid}.memory`
  (only that person can read; existing rules already allow it). remember tool has scope me|family.
- 2026-12: Cloudflare + Firestore live sync kept (user likes it). AI: free Gemma on Workers AI; Claude optional via
  the user's own key through the relay (key never in the app bundle).
- 2026-12: Grocery classification = learned corrections -> local rules -> Gemma (only for unknowns).
- 2026-12: Instead of an in-app script sandbox / LoRA, Gemma gets typed tools plus a learning loop of family corrections.
- 2026-12: Android Back is handled natively in `MainActivity` (OnBackPressedCallback -> `window.fhBack()`), not with
  @capacitor/app, because adding an npm dependency needs a lockfile update and the PC has no npm.
- 2026-12 (branch ai/ask-ai-overhaul): Ask AI no longer gets a ~35k-char JSON dump; it gets a ~400-word snapshot and
  looks everything else up with read tools. In the chat, every write tool waits for the user's Confirm tap (the
  quick-add bar still writes at once, with Undo). History = earlier questions only (no old answers to copy).
  Free Gemma passes the stress test with tools, so the Claude relay stays optional (no "smart mode" needed yet).
- 2026-12 (branch ai/meal-plan): meal plan = collection `meals` (doc id `YYYY-MM-DD-dinner|lunch`: date, slot, name,
  mins, servings, ingredients [{name, qty, unit g|ml|each, staple}], steps, locked). Preferences in household field
  `mealPrefs`. Items gained `boughtOn`, `openedOn`, and plan notes `need`, `needText`, `store`, `price`, `deal`,
  `forMeals` (cleared when bought). Drafts live only on the planning phone (localStorage) until Confirm. `/flyers`
  returns the 4 cheapest plus the cheapest per store (max 12) per search. No rules change needed (generic `{coll}`).
- 2026-12 (branch): meals come only from stored recipes (no AI-invented recipes). `recipes/{id}` (id `link-...`,
  `family-...`, `mealdb-<id>`): name, source link|mealdb|family, url, site, original, author, image, servings, mins,
  category, cuisine, mealdbId, ingredients [{name, qty, unit g|ml|each|null, staple, text}] (old docs: plain strings,
  parsed on read), steps. Meals add recipeId, source, url, site, image, protein, style. TheMealDB key: Worker secret
  `MEALDB_KEY` (GitHub secret, optional). Personal use: one page per import, always credited and linked.
- 2026-12 (branch ai/meal-plan): Firestore reads. App listens to `txns` with `date >= 1st of the month ~92 days ago`
  (forecast 60 d, leaks 90 d, week summary 8 weeks all fit); `needTx(from)` / `ensureTxns(from)` fetch older months for
  month view, tax, debts, Ask AI tools, statement import (from the phone cache if already fetched today). Read counts per
  phone in localStorage, shared via `households/{hid}/meta/reads-{Pacific day}` (one write per 10 min). Worker: verified
  token -> uid and membership remembered in memory up to 10 min (never past token expiry; only positive results);
  AI usage/state cached 20-30 s; Worker reads/writes counted into `fsUsage/{day}` (one write per minute), `/fs-usage`.
- 2026-12 (branch ai/debt-plan): `debts` docs gain `ends` (last payment date) and `estBal` (balance worked out from
  payment + ends at the loan's rate). No rules change.
- 2026-12 (branch ai/loan-import): loan statements are read by the Worker, not stored: a PDF becomes text with Workers
  AI `toMarkdown` (free) and goes through the free chain with `LOAN_SCHEMA`; photos go to Cloudflare vision. The prompt
  asks only for loan figures (no account numbers, names, addresses). Nothing new in Firestore beyond the debt fields.
- 2026-12 (branch ai/revamp): new collection `calShare/{uid}` {events:[{id,date,endDate,time,endTime,title,loc,allDay,
  calName}], at} = phone-calendar events a member chose to share (no rules change: generic `{coll}`). Household gains
  `incomeNames` {payerKey:{label, who, kind pay|benefit|regular}}, `ownNames`, `notOwn`. New income category
  "Government benefits". Android permission READ_CALENDAR (read-only). WebView debugging only in ai/** test builds.
  Memories: collections `photos/{id}` {takenAt, date, w, h, lat?, lon?, place, album, status new|asked|sorted, ask,
  dateFrom photo|file, by} and `albums/{id}` {title, cover, from, to, place}; image bytes only in private R2 bucket
  `photostorage` (binding PHOTOS, shared by live and test Workers) behind the member check. Place names: rounded
  coordinates (about 100 m) to OpenStreetMap Nominatim through the Worker; the photo itself never leaves Cloudflare.
  Assistant memory (`home.memory`, max 60 notes) now holds ~21 family facts incl. sensitive money details (user's choice,
  2026-12-10); both members can see and delete them in Settings.
- 2026-12 (branch ai/baby-mode): household `family` map gains `bag` {key:true}, `ctx` [{s,e} ms, last 60, 24 h],
  `go` {hosp, hospPhone, care, carePhone, sit1, sit1Phone, sit2, sit2Phone, notes}, `born`, `dueWas`. Written by dotted
  key (`family.ctx`...) so both phones can change different parts at once. No rules change.

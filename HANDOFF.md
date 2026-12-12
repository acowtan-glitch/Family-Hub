# HANDOFF
Last updated: 2026-12-12 (Toronto) | Branch: main | Last commit: see `git log -1`

Rules for this file: overwrite §4 and §5 every task; add a 2-4 line entry to the top of `CHANGELOG.md`; touch §2, §6,
§7 only when something changed; real paths/functions/errors only; max 250 lines (move old decisions and failed
approaches to `CHANGELOG.md` first). If stopping mid-task, say so in §4 with the exact next action.
PUBLIC repo: no personal data here (no names beyond "the family"/"the user", no addresses, bank data, IPs, keys).
Private device/test details: `C:\Users\ACowt\Family Hub\LOCAL_NOTES.md` (outside the repo, never copy it in).

## 1. Project summary
- Family Hub: a private household app for one family (two adults, kids): schedule + money first (Today, Calendar,
  Money, Ask AI, More: groceries/meals, gifts, baby, memories, settings). Android app; both phones sync live.
- Web app: Vite + plain JS, no framework. `src/main.js` (~3,900 lines: state, views `vXxx()` returning HTML strings,
  one delegated `data-act` click map, AI chat, tools) plus pure modules `src/plan.js` (forecast, payday plan, debts),
  `money.js` (income streams), `shared.js` (dates, categories, quick-add parser), `cal.js`, `meals.js`, `recipes.js`,
  `grocery.js`, `orders.js`, `photos.js`, `know.js` (assistant expert notes), `style.css`. Entry: `index.html` -> `src/main.js`.
- Android: Capacitor 9 (`android/`, appId `com.familyhub.app`). Native code in
  `android/app/src/main/java/com/familyhub/app/`: `MainActivity` (Back, Share), `PhoneCalendarPlugin` (read-only phone
  calendars), `BankNotifService` + `BankNotifPlugin` (bank alerts -> transactions, counted right away).
- Data: Firebase Auth + Firestore. `households/{hid}` doc + collections in `COLLS` (live-synced into `S[coll]`);
  `users/{uid}` (household pointer + private assistant memory). Rules in `firestore.rules` (published by the user).
- Server: Cloudflare Worker `family-hub-bank` (`worker/src/index.js`): no bank link (Plaid retired 2026-12-12; the 6 h cron cuts leftover links, then
  runs the daily review for every hub),
  free AI chain (`worker/src/ai.js`: Groq -> Cloudflare Gemma 4 -> OpenRouter), optional `/claude` relay with the
  family's own key, push (`push.js`), recipes (`recipes.js`), photos in private R2 bucket `photostorage`.
- Every route that touches data checks household membership (`member()`); never weaken it.

## 2. How to run / build / test
- This PC has NO Node/npm. CI is the build: push and watch GitHub Actions (`.github/workflows/android.yml`).
- Push to `main`: deploy Worker -> `npm ci` -> `npm test` -> `vite build` -> signed APK -> GitHub release `v<run>`.
  Push to `ai/**`: same build, Worker deployed to the test env, APK published as a prerelease with WebView debugging.
- Unit tests: `npm test` (= `node --test test/*.test.js`, Node 22.15+, no deps; pure modules only; runs in CI).
- Check a run without auth: `https://api.github.com/repos/acowtan-glitch/Family-Hub/actions/runs?head_sha=<sha>`, then
  `.../runs/<id>/jobs`, `.../actions/jobs/<job id>` (failed step) and `.../check-runs/<job id>/annotations`.
  Full logs need auth (no `gh` on this PC). To find a JS syntax error, parse the pushed file in Chrome
  (`raw.githubusercontent.com/.../<sha>/src/main.js`, `new Function(src)` after stripping imports).
- Private helper scripts (hold the phone address; outside the repo) in `C:\Users\ACowt\Family Hub\tools\`:
  `ci.sh <sha>` (wait for the run, install the APK over adb), `syncheck.py <file>` (parse-check JS in the app's
  WebView; test builds only), `js.py "<js>"` (run JS in the app; test builds only), `ai_eval.js`, `ai_replay.js`.
- Phone testing needs the phone on Tailscale with Wireless debugging on; details in `LOCAL_NOTES.md` and `docs/DEV.md`.
- Install for the family: `https://github.com/acowtan-glitch/Family-Hub/releases/latest/download/FamilyHub.apk`
  (the app also offers updates itself).

## 3. Key documents (links only)
- `AGENTS.md`: hard rules for any agent (public repo, no TEV3, one writer, pull --rebase, rules publishing, secrets).
- `CLAUDE.md`: session start/end protocol (points here).
- `CHANGELOG.md`: what each task changed, newest first, plus archived decisions. Read only when asked.
- `docs/DEV.md`: stack detail, code patterns, build/release detail, phone testing workflow.
- `docs/FEATURES.md`: how features work (groceries, Ask AI tools and intelligence, AI provider chain, meal plan,
  calendar/pay/memories revamp, people/private chats/bank alerts).
- `firestore.rules`: database security rules (changes must be published by the user in the Firebase console).
- `worker/wrangler.toml`: Worker config (crons, test env).
- Private, outside the repo: `C:\Users\ACowt\Family Hub\LOCAL_NOTES.md`, `C:\Users\ACowt\Family Hub\audit-2026-12-10.md`.

## 4. Current state
- Current goal: make Family Hub's money match the bank app (user asked for the root-cause fix).
- Last task completed (2026-12-12, later): Plaid bank link removed at the owner's request (see CHANGELOG). Money =
  bank alerts + statement imports; the phone worker's weekly/payday money-check reconciles with the bank. The GitHub
  secrets PLAID_CLIENT_ID/PLAID_SECRET stay (CI checks PLAID_SECRET; pipeline unchanged) - the owner may delete them
  later, after CI no longer requires it.
- Earlier (2026-12-12): root causes of the bank-app gap. The Wealthsimple card feed (Plaid) sends every
  card row as "Prepaid Card": no store name, refunds as purchases of the same amount, a wrong Plaid category. Only one
  Wealthsimple account is connected; the statements show a second one whose bills/gas never arrive.
  Fixes: `sameMoney`/`twinFix` (shared.js) used by Worker sync alert + duplicate matching, client `takeAlert`,
  `matchAlerts`, statement import (`fixBank`): a named record (alert, statement row) names the bank row and turns a
  refund booked as a purchase into money in / Refunds. Sync keeps an edited row's kind (was: only note/category) and
  carries fixes from a pending row to its posted one. `ownTransferPairs`: both legs must be transfers, never an
  Interac e-Transfer. `unlinkedAccounts` -> Money > Bank shows "Not connected" + "Add it to the connection"
  (`/link-token` with `pick` = Plaid update mode with account selection). Rules: `\benergy\b`, `wrhn@` -> Transport,
  `shoppers` -> Health. Verified: `npm test`, `vite build`, CI release.
- Uncommitted / in-progress work: none.

- 2026-12-12 (v162-v163): Wealthsimple is the master. A statement import fixes bank-feed dates and names hand-categorised "Card purchase" rows. Pending charges stay out of month totals. The phone worker feeds the WS list through a CSV import (private, never in this repo).

## 5. Next steps
1. The user: Money > Bank > "Add it to the connection" (sign in, tick the second account). Its payments then arrive.
2. Bank alerts are on but no app has posted one ("none seen yet"): check the bank app's own notification settings
   (purchase alerts on). Alerts are the only same-day source of store names and refund signs for card rows.
3. Unnamed card rows get names from the month's statement import (Bank, statements & tax > import) or alerts.
4. Check Invite on the second phone; "Whose pay is X?" in Money > Pay.

## 6. Known issues and failed approaches
- Not yet tried live: a real bank alert settling; Invite between two phones.
- Private chats live only on the phone (localStorage): uninstalling or clearing app data loses them (user's choice).
- Confirm on a change in a shared chat needs internet (Firestore transaction so it runs once on both phones).
- Android's photo picker strips GPS from gallery photos (user said leave it; fix = native picker with
  READ_MEDIA_IMAGES + ACCESS_MEDIA_LOCATION). Videos in Memories were tried and dropped at the user's request.
- Gemma "thinking" mode: same answer quality at 36-60 s vs 3-6 s, so it stays off for chat.
- Gemma ignores some rules ("Would you like me to...", "I'll remember"); fixed by post-processing in `askAI`, not prompts.
- Name clashes break the Vite build (e.g. `classify` vs `classifyGrocery`, `toB64` vs `blobB64`). The phone syntax
  check misses missing variables: run a click-through smoke test with a window error listener (docs/DEV.md).
- Installing Python packages on this PC (e.g. a JS engine) is blocked by the permission classifier; use the phone
  WebView or Chrome to parse JS.
- `ReferenceError` in a view leaves the previous screen up with no visible error (how the New chat bug hid).
- Ideas waiting (user chooses): Money > Month UX (one dump = ~300 elements): collapse Bills/Subs by default, show a
  bank-vs-hub check line under the totals, put Pending + latest 10 transactions above the category list; Pay & Tax (paystub PDFs, CPP/EI, tax estimate); PC Express shelf prices; split
  `main.js` into modules.
- UNKNOWN - ask the user: whether the loans found in bills were entered in Money > Debt and the 0% rates checked.

## 7. Decisions log (10 most recent; older ones in CHANGELOG.md)
- 2026-12-12: an edited bank row keeps its kind (money in/out) through syncs; alerts/statement refunds may flip an
  unnamed bank "purchase" to Refunds (exact amount). Why: the card feed books refunds as purchases.
- 2026-12-11: Ask AI chats are private to the phone until shared with Invite; shared chats live in
  `households/{hid}/chat` with `home.sharedChats`. Why: the user wants chats private by default.
- 2026-12-11: bank alerts become pending txns (`source:'notif'`), settled by the Worker when the bank record arrives.
  Why: Plaid only checks the bank a few times a day; the alert is instant.
- 2026-12-11: bills can be `paused` (Subs) or `skip`ped for one due date; all money math uses `liveBills()`.
  Why: keep the app in step with what really comes out of the bank.
- 2026-12-11: Today money box = bank balance - bills before the next paycheque + deposits + pending alerts.
  Why: the old "short before payday" figure compared one cheque to all bills and didn't match the bank.
- 2026-12-11: assistant memory split: family notes in `households/{hid}.memory`, personal notes in `users/{uid}.memory`
  (only that person can read; existing rules allow it). Why: one person's notes must not reach the other's answers.
- 2026-12-11: colours are per phone (localStorage `fh-colors`). Why: each person picks their own look.
- 2026-12-10: Memories: `photos`/`albums` collections; image bytes only in private R2 `photostorage` behind the member
  check; place names from rounded coordinates via the Worker. Why: photos never leave the family's Cloudflare.
- 2026-12-10: assistant memory holds ~21 family facts incl. sensitive money notes (user's choice); sensitive ones only
  reach questions about those topics. Why: the user wants the assistant to know the family situation.
- 2026-12-10: `calShare/{uid}` for shared phone-calendar events; `incomeNames`/`ownNames`/`notOwn` on the household;
  READ_CALENDAR permission (read-only). Why: schedule + money first revamp.
- 2026-12: free AI chain (Groq -> Cloudflare Gemma -> OpenRouter, only providers that don't train on prompts); Claude
  optional through the relay with the family's own key. Why: no running cost.

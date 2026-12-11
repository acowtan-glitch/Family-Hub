# HANDOFF
Last updated: 2026-12-11 evening (Toronto) | Branch: ai/tests | Last commit: see `git log -1` (handoff setup on top of d1eaa1e "Add unit tests for pure modules")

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
  calendars), `BankNotifService` + `BankNotifPlugin` (bank alerts -> pending transactions).
- Data: Firebase Auth + Firestore. `households/{hid}` doc + collections in `COLLS` (live-synced into `S[coll]`);
  `users/{uid}` (household pointer + private assistant memory). Rules in `firestore.rules` (published by the user).
- Server: Cloudflare Worker `family-hub-bank` (`worker/src/index.js`): Plaid bank sync (`/sync`, webhook, 6 h cron),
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
- Current goal: session handoff system (this file in the template, `CHANGELOG.md`, protocol in `CLAUDE.md`).
- Last task completed: handoff setup, plus the "don't say safe to /clear while a question is open" rule in `CLAUDE.md`. Rewrote `HANDOFF.md` into the template; moved the old detailed sections to
  `docs/FEATURES.md` and `docs/DEV.md`; created `CHANGELOG.md` (recent work + archived decisions); added the
  session start/end block to `CLAUDE.md`; pointed `AGENTS.md` at the new section numbers. Docs only, no code change.
  Before that: ai/people merged to main and released as v155 (verified on the phone: every screen clicked without
  errors, New chat, a private chat answer, a bill switch moving the Today box).
- Last prompt from the user (summarized): set up a session handoff system (HANDOFF.md template with a 250-line limit,
  CHANGELOG.md, mandatory session start/end blocks in CLAUDE.md), fill it from the repo, mark unknowns, show the result,
  then follow the protocol for the rest of the project.
- Awaiting the user's decision: merge branch `ai/tests` (unit tests + handoff docs) into main? Asked 2026-12-11.
  Nothing else is blocked on it; if yes: `git checkout main && git pull --rebase origin main && git merge --no-ff
  ai/tests`, push, watch the run, then clear this line.
- Uncommitted / in-progress work: none after this commit. Branch `ai/tests` (unit tests from another session, CI run
  156 passed, + this handoff setup) is pushed but NOT merged to main.

## 5. Next steps
1. Act on the merge decision in §4 (Awaiting the user's decision).
2. After the user turns on bank alerts (Money > Month > Turn on -> Notification access), check that a real
   Wealthsimple alert shows under Pending and settles when the bank record arrives (Worker `/sync`).
3. Check Invite on the second phone (shared chat appears there and updates live).
4. The user still has to answer "Whose pay is X?" in Money > Pay for both income sources.
5. Then the user picks the next feature (see §6 "Ideas waiting").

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
- Ideas waiting (user chooses): Pay & Tax (paystub PDFs, CPP/EI, tax estimate); PC Express shelf prices; split
  `main.js` into modules.
- UNKNOWN - ask the user: whether the loans found in bills were entered in Money > Debt and the 0% rates checked.

## 7. Decisions log (10 most recent; older ones in CHANGELOG.md)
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

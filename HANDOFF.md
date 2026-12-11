# HANDOFF — Family Hub

Read this first (rules: `AGENTS.md`). Keep under ~200 lines; replace stale text instead of appending.
Public repo: no personal data here. Device details: `C:\Users\ACowt\Family Hub\LOCAL_NOTES.md` (local, private).

## 1. Current state (update every session)
- **Branch ai/people (2026-12-11, awaiting OK to merge):** each person has a private assistant memory
  (`users/{uid}.memory`, `myMem`; Settings: Make private / Share), Ask AI knows who is asking and whose pay/calendar is
  whose; Pay shows your own pay first and asks "Whose pay is X?"; Create/Join a family wording. Today money box =
  bank balance - bills before the next paycheque + other deposits (`payWindow`; money_view payday uses the same).
  Phone calendars re-read on return to the app (`loadPhoneCal('resume')`), new phone calendars picked up, event counts.
- ai/people also: Money > Subs (switch any repeating bill off: `paused`, left out by `liveBills()` everywhere);
  This paycheque switches (`skip` = this due date only); bank alerts: native `BankNotifService` (Notification access,
  keeps only $-alerts) -> `takeAlert`/`parseAlert` -> txns `source:'notif', pending:true` (merchant, marks a matching bill
  paid with `alertPaid`); Worker `/sync` replaces the alert with the bank record (alertId carried pending->posted, no
  double bill move), client `matchAlerts` does the same for records already there. Today box adds alerts since lastSync.
- ai/people also: Ask AI chats private to the phone (localStorage `fh-pchat`, `cw()` writes where the chat lives);
  Invite moves a chat to Firestore `chat` + `home.sharedChats[thread].members` (live for both; private notes left out
  via `chatShared`). Older Firestore chats show to whoever took part. Box at the bottom, opens at the newest message
  (`chatJump`), no autofocus. Settings > Colours (`fh-colors`, `applyColours`, per phone).
- **2026-12-10 merged ai/revamp:** schedule + money first, phone calendars, pay reading, Memories (R2), Settings >
  Usage, smarter Ask AI with chat list (§12). Natalie's phone updates from the /releases/latest APK link.
- On main: Ask AI overhaul (§9), free AI provider chain (§10), Firestore read fixes (§8, Settings > Database use).
- **2026-12-07 merged:** meal plan from real recipes (§11); Money > Debt additions (a loan by payment + last payment
  date via `balanceFromEnd`, "leaves out N loans" on the debt-free date, lender-date warning); "Read a statement"
  (photo/screenshot/PDF -> Worker `/loan-doc` -> debt form to check; matches a debt or a loan in the bills). Tested with
  made-up statements only; not tested: a real lender's PDF, a scanned PDF.
- **Merged v120:** cleanup (Today 4 cards + "more" row, Month/Forecast tidy, chat date lines, meal photos).
- **Merged (baby mode stage 1):** the baby sheet (`openBaby`, Today card, Schedule > Baby) gains a countdown
  (weeks + days), baby appointments (events matching `BABY_APPT`, "+ Appointment"), hospital bag checklist (`BAG`),
  contraction timer (`ctxBox`, live on both phones, 5-1-1 alert, Today card while timing), go-time plan (hospital,
  midwife, who watches the kids, one-tap call/text). Ask AI snapshot gets a `babySnap()` line.
- Waiting on the user: enter the loans found in bills (Money > Debt) and check the 0% rates.
- Confirm on a chat change needs internet (it is claimed in a Firestore transaction so it runs once on both phones).

## 2. Stack
- Web app: Vite + plain JS (`src/main.js` ~2,000 lines, `plan.js`, `shared.js`, `orders.js`, `grocery.js`),
  wrapped by Capacitor 9 (`android/`, appId `com.familyhub.app`).
- Data: Firebase Firestore, household doc `households/{hid}` + collections listed in `COLLS` in main.js
  (each is live-synced into `S[coll]`). `private/` docs are write-only for members (`firestore.rules`).
- Cloudflare Worker `family-hub-bank` (`worker/`): Plaid bank sync, free AI (Workers AI
  `@cf/google/gemma-4-26b-a4b-it`, `ai.js`), `/claude` relay (user's own Anthropic key from Firestore
  `private/ai`, member-checked, 20 MB cap), `/flyers` (Flipp search, 6 h cache), push (`push.js`).

## 3. Code patterns
- Writes: `put(coll,obj)`, `putMany`, `w(coll,id,null)` delete, `saveHome(patch)`; Worker calls `bankCall(path, body)`.
- UI: views `vXxx()` return HTML strings; clicks go through the `data-act` map (handler gets the clicked element `t`);
  sheets `openSheet`/`closeSheet`.
- AI tools: add to `TOOL_DEFS` and handle in `runTool`.
- Name clashes break the build: main.js already has `classify(groups)` (bank statements) — the grocery one is
  imported as `classifyGrocery`. Avoid apostrophes inside single-quoted strings.

## 4. Grocery features (Groceries > Prices)
Import a saved Walmart order page (.mht/.html; `orders.js` parses item tiles exactly, other stores fall back to AI),
price book with history/unit price/price moves, restock due (usual buying gap), flyer deals by postal code (stored in
the household doc, not the repo), Sort & tidy with Gemma, kitchen_manager JSON import/remove.

## 5. Build, release, install
- Push to `main` -> `.github/workflows/android.yml`: deploy Worker (secrets from GitHub) -> build web -> Gradle
  `assembleRelease` signed -> GitHub release `v<run number>` with `FamilyHub.apk`. The app offers updates itself.
- Check CI without auth: `https://api.github.com/repos/acowtan-glitch/Family-Hub/actions/runs?per_page=3`, then
  `.../runs/<id>/jobs` and `.../check-runs/<job id>/annotations` for the error line (full logs need auth).
- No Node/npm on the user's PC: CI is the build check. After pushing, poll the runs API until success.
- Test branches `ai/**` build too: the Worker is NOT deployed (only its address is read), the APK is published as a
  **prerelease** `v<run>` (phones only offer `releases/latest`, so nobody gets it as an update) and has
  `VITE_AI_DEBUG=1` (full AI request dumped to logcat). Install it by adb from `.../releases/download/v<run>/FamilyHub.apk`.
- Install on a phone: download `https://github.com/acowtan-glitch/Family-Hub/releases/latest/download/FamilyHub.apk`
  and either let the user tap it, or `adb install -r` (see §6).

## 6. Phone testing workflow (agent)
Full device details are in `LOCAL_NOTES.md`. Summary:
1. Only works when the user's phone is on Tailscale with **Wireless debugging** on (Developer options). It turns
   itself off; the connect port changes each time. If the user is away or it's off, don't try — ask, or let the
   user install from the release page.
2. adb lives in the TEV3 toolchain folder (path in LOCAL_NOTES; just use the binary, touch nothing else there).
   Find the port: TCP-scan the phone's Tailscale IP ports 30000–50000, then `adb connect ip:port`.
3. Git Bash: prefix `MSYS_NO_PATHCONV=1` and use Windows paths for `adb push`/`install`.
4. Verify cheaply: test builds (ai/**) have WebView debugging, so `python -I tools/js.py "<js>"` reads the app's state
   (`window.__fh.S`, `__fh.tab = 'plan'`) and `document.querySelector('#view').innerText` without tapping. Otherwise
   `adb shell uiautomator dump` + read the XML. Screenshots only when layout matters, downscaled.
5. Logs: `adb logcat -d -s Capacitor/Console` (release builds need `"loggingBehavior": "production"` on a test branch).
   Settings > "AI debug" keeps the last 10 AI exchanges on that phone. Helper scripts (private, hold the phone address):
   `C:\Users\ACowt\Family Hub\tools\` (js.py, syncheck.py, ci.sh, ask.py, ui.sh/tap.sh). Never tap below y=2200.
7. Taps: only after a fresh uiautomator dump and checking `topResumedActivity` is com.familyhub.app. Back/Esc call
   `window.fhBack`. Ask AI shares one thread with the other phone: never press "New chat" while testing.
6. Test files (order pages, exports) go to `/sdcard/Download` via `adb push`; they stay on the PC outside the repo.

## 7. Next steps (user chooses)
1. Pay & Tax (PDF paystubs, ADP reader, CPP/EI across employers, tax estimate, tax pack) — user sends the prompt.
2. PC Express regular shelf prices via the Worker (cheapest-store coverage).
3. Optimization pass of main.js (split views into modules; `cal.js` and `money.js` are the start).

## 8. Decisions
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

## 9. Ask AI (branch ai/ask-ai-overhaul)
- What it sees: CHAT_SYS + one user message from `chatInput()` (see §12). RULES()/ctx() still serve quick-add, briefing, cook.
- Read tools: `search_records` (every collection in COLLS, text/category/date filters, sort largest, trimmed fields,
  "shopping list" understood), `order_items` (every line: qty, weight, $/kg, unit price, paid, category, plus
  fruitLines/vegetableLines decided by the app, weighedItems), `spending_summary`, `price_check` (plural-safe, weighed
  items show what was paid, flyer item named with its size), `price_changes`, `money_view` (+ `outlook` = month-end
  estimate), `find_transactions`. Write tools (held for Confirm): add/update/delete_record, pay_bill,
  set_category_for_payee, update_settings, add_to_list, add_task, add_event, mark_done; "who" names map to member ids.
- Robustness: glued tool calls split, bad arguments never sent back, markdown stripped, offline-safe chat writes.
  Private test notes: `C:\Users\ACowt\Family Hub\ai-stress-test-2026-12-06.md`, `tools/ai_eval.js`.

## 10. Free AI provider chain
- `worker/src/ai.js` `PROVIDERS`, in order: Groq qwen3.8-27b -> Groq gpt-oss-120b -> Cloudflare Gemma 4 26B -> OpenRouter
  gemma-4-31b-it:free (`data_collection: deny`). Only providers that don't train on prompts (Gemini free is out). All
  OpenAI format; Groq/OpenRouter streamed (no first token in 8 s = next). Photo calls only to Cloudflare (vision).
- Failover: 429 rests until the reset header, else 00:00 UTC only for real daily limits (per day/RPD/TPD); 401-403 1 h,
  404 6 h, 5xx 2 min, stall 1 min; 413/malformed -> next, no rest. State `aiChain/state`, usage `aiUsage/{day}`. All
  resting -> app shows "AI is resting until HH:MM". Keys: Worker secrets `GROQ_API_KEY`, `OPENROUTER_API_KEY`.
  Free limits: Groq 1,000 req + 200k tokens/day/model, 8k tokens/min; Cloudflare 10k neurons/day; OpenRouter 50 req/day.
- App: Settings > Usage (one % per day); with AI debug: per-provider detail, force one provider (`/use <id>`), fake a
  limit (`/fail <id>`). Test Worker `family-hub-bank-test` (`[env.test]`, no cron) refuses bank link/relink/remove.

## 11. Weekly meal plan -> shopping list (branch ai/meal-plan)
- Math in `src/meals.js` (pure): `daysLeft` (expiry date, else purchase date + shelf life by food; opened items first),
  `allocate` (week in date order, soonest-to-spoil first; an item used by an earlier meal is gone for later ones;
  pieces vs packages: "8 perogies" = one bag, "2 eggs" from a carton of 12), `priceIng` (price book by short name ->
  flyer deal at our stores (same-kind check, no prepared foods, absurd prices ignored) -> our average $/kg for that
  category -> unknown with a rough guess for the budget), `plate` (Food Guide badge), `needsOf`, `compareStores`.
- Recipes (`src/recipes.js`, pure): `parseIngredient` is the ONE parser for every source (links, TheMealDB, typed, old
  kitchen_manager strings): amounts at start or end, fractions, ranges, cups/tbsp/tsp -> ml, lb/oz -> g, cloves -> g,
  bracketed can sizes, staples flagged; `scaleRecipe` (to our servings; no amount -> typical per-serving amount, `est`);
  `proteinOf`, `styleOf`, `isDinner` (no desserts/sides/breakfast). Worker `worker/src/recipes.js`: `/recipe-import`
  (one page, schema.org Recipe JSON-LD incl. @graph, HowToSection; no recipe -> `noRecipe` with title for "Type it in
  instead"), `/mealdb` (search / by ingredient / id; key = Worker secret `MEALDB_KEY`, free key "1" when unset; cached 1 day).
- UI: Groceries > Meals: Plan my week / Regenerate unlocked, Recipes (library: import from link, Share -> Family Hub
  from the browser (`MainActivity` hands EXTRA_TEXT to `window.fhShare`), TheMealDB search, type/edit, credit + link),
  Preferences. Planner = `pickWeek` (no AI): scores stored dinners by use-soonest pantry, deals, likes, family recipes,
  plate, cost vs budget; hard rules: no repeats, each main protein and cooking style <= 2 a week, no dislikes/diet
  conflicts; up to 2 cheaper swaps if over budget; empty days say so and suggest importing. Too little choice -> a few
  TheMealDB recipes for proteins we have / on sale, kept on the phone (`fh-mdbcache`) and saved to `recipes` only on
  Confirm. Works offline from the stored library. Drafts -> Confirm/Discard; lock, swap, remove; Today shows tonight.
  Make shopping list (preview, Confirm) merges needs per food, skips what's on the list, groups by store with price/deal.
  Cheapest store: per store subtotal, X of Y priced, unknown items, low-coverage warning, 2-store split over threshold.
  Ask AI: `meal_plan`, `where_to_shop` (read), `plan_meal` (stored recipe names only, held for Confirm).

## 12. Revamp: schedule + money first (branch ai/revamp)
- Tabs: Today · Calendar · Money · Ask AI · More (Groceries & meals, Gifts, Baby, Family, Binder, Settings). `TAB_OF`
  keeps More lit on screens opened from it; Back returns to More. Today = greeting, quick add, one money card
  (`todayMoney`: safe to spend until payday, next pay, bills this week, cash-short warning), 2 cards + "more", this week
  (`todayAhead`, paydays and bills included), briefing folded. Grocery stats/"use it up" left Today.
- Calendar (`vPlan`, helpers `src/cal.js`): Agenda (2 weeks / month / 3 / 6 months / year, week headers past a month,
  empty days hidden), Month grid with dots (family, phone, payday, bill) + day list, To-dos. Event repeats: none, weekly,
  every 2 weeks, monthly, yearly + optional `until` (`occurs`). `agenda(from, days, { money })` adds paydays
  (`payDates` from `payInfo`) and later due dates of repeating bills (`proj`). "Paydays & bills" toggle per phone.
- Phone calendars: native `PhoneCalendarPlugin.java` (READ_CALENDAR, asked only on Connect; read-only; Instances query
  expands repeats). Per calendar: Show (this phone only, cached in localStorage `fh-pcal-ev`) and Share (next 120 days,
  title/time/place, to `calShare/{uid}`, written only when changed). Tap -> details, "Copy to family calendar".
- Money > Pay (`vPay`, logic `src/money.js`): income sources read from the bank (`incomeStreams`: payer from
  "X - Direct deposit"/"X - INTERAC e-Transfer", 3+ deposits at a steady gap, usual weekday from the live feed, typical
  /range/last/next, missed deposits), editable name/whose/kind (`home.incomeNames`), "is this one of you?" for
  e-transfers from a member's name (`home.ownNames` -> not income or spending; `notOwn`), paystubs, pay schedule.
  Government deposits -> new income category "Government benefits" (Worker, statement import, and an in-app fix-up).
  Unnamed Wealthsimple card purchases ("Prepaid Card" -> "Card purchase") get "probably <store>" from exact-amount
  history on statements (`unnamedGuesses`). Money segments: Month · Pay · Forecast · Debt · Savings (goals + leaks);
  Month folds bank/statements/tax away.
- AI: snapshot + briefing get `payFacts()`; `money_view income`; transaction results carry `probably`, `ownTransfer`,
  `pending`; CHAT_SYS explains pay questions and bank wording. Ask chips are schedule/money questions. Tool `calendar`
  (any range up to a year: family + phone events, paydays at the typical amount, debt-capped bills, to-dos).
- Debts cap their bills in the calendar: none after `ends` or once `left` is paid; the last shows the remainder.
- Memories (More > Memories, `vMemories`, helpers `src/photos.js`): camera (`capture`) or gallery picker -> EXIF
  date/GPS read on the phone -> resized (2048 px + 480 px thumb, EXIF dropped by the re-encode) -> Worker
  `/photo-put` into private R2 `photostorage` at `{hid}/{id}.jpg` (members only; `/photo-get`, `/photo-del`;
  phones cache in Cache Storage `fh-photos`). `/geo` sends rounded coordinates to OpenStreetMap Nominatim, cached.
  Photos close in time/place -> assistant chat message (`kind:'photoAsk'`) "make an album or keep in the gallery?".
  Albums play full screen (`playAlbum`: title card, pan/zoom, crossfades, date/place captions). AI tool `memories`.
  CI binds the user's bucket `photostorage` (R2 enabled 2026-12-10); stored ~150 KB a photo (originals 1-20 MB).
  Android's photo picker strips GPS, so gallery picks get dates but no place (user: leave it; fix would be a native
  plugin with READ_MEDIA_IMAGES + ACCESS_MEDIA_LOCATION). Videos were tried and dropped at the user's request.
- Ask AI intelligence (2026-12-10): `chatInput()` = snapshot (with the remembered notes that match the question,
  `memoryFor`) + `dateSheet()` (next 14 days with weekdays, this weekend, next week) + expert notes from `src/know.js`
  (`notesFor`: Ontario/Canada pay, benefits, RDSP, tax, debt, bills, budget, baby, postpartum, leave, speech, food,
  kids; general info only, no personal data). CHAT_SYS: advisor reasoning (bottom line, facts, next step, one proactive
  line), 2 examples. Tools added: `household` (everything not in a list), `know`; search_records covers every collection.
  Money results carry a plain `summary`. Fact-check: a dollar amount not in the data (or a sum/difference of two) gets
  one "check before answering" retry (`unbacked`). Thinking mode tested and left off (same quality, 36-60 s vs 3-6 s).
  Exam (private tools/ai_eval.js, 5 hard questions, Cloudflare Gemma): before 1.5/5, after ~4.5/5.
- Ask AI screens: chat list (New chat + chats by last activity, `vChats`); inside a chat the box is on top and the newest
  messages come first. Each phone keeps its own open chat (localStorage `fh-thread`). Follow-ups see the last answer
  (30 min). Corrections -> update_record held for Confirm; day-of-month dates fixed in `fixArgs`; the app drops
  "Tap Confirm"/"Would you like me to add" when nothing is held and "I'll remember" when nothing was saved. Sensitive
  memory notes (trustee, credit, collections, family loans, help lines) only reach questions about those topics.
  Private test tools: tools/ai_replay.js (replays a conversation; `__rp.sys` patches the prompt live, no build).
- Settings > Usage: one bar each for the assistant (mean of each provider's share of its daily allowance) and the
  database (% of 50k reads). Provider/collection detail only with AI debug on.
- Look: plain header (no teal band), softer cards, smaller headings, teal primary buttons, active tab pill.
- Test builds (ai/** only) turn on WebView debugging and expose `window.__fh`; the private `tools/js.py` runs JS in
  the app over adb and `tools/syncheck.py` parse-checks JS on the phone (no Node on the PC).

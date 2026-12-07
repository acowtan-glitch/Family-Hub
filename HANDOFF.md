# HANDOFF — Family Hub

Read this first (rules: `AGENTS.md`). Keep under ~200 lines; replace stale text instead of appending.
Public repo: no personal data here. Device details: `C:\Users\ACowt\Family Hub\LOCAL_NOTES.md` (local, private).

## 1. Current state (update every session)
- **2026-12-06: Ask AI overhaul merged to main** (branch `ai/ask-ai-overhaul`, reviewed with `/code-review ultra`, all
  findings fixed). See §9 for the design and stress-test results. Release built from this merge and installed on the
  S26 Ultra; the S25 updates itself.
- Fixed: wrong order counts (bananas), copying old answers, "AI is not responding" (8007: Gemma glued tool calls into
  one arguments string; now split/sanitised), biggest bill, offline hang, question cut off by closing the app.
- To check by the user after the free AI quota resets (7pm): banana questions, add eggs (no "I've added" before
  Confirm), a non-existent bill ("can't find" instead of Confirm). Delete the to-do "Sync test from Claude (delete me)".
- **2026-12-06: free AI provider chain merged to main** (branch `ai/provider-chain`, `/code-review ultra` findings
  fixed). See §10. Keys `GROQ_API_KEY`, `OPENROUTER_API_KEY` are GitHub secrets -> Worker secrets.
- **Branch `ai/meal-plan` (not merged; waiting for the user's review):** weekly meal plan -> shopping list and the
  cheapest-store comparison, see §11. Test builds use the test Worker but the SAME Firestore (plan and list changes
  made while testing are real household data).
- **2026-12-06 ~21:30: Firestore free daily quota ran out** (Worker got 429, so AI/flyers/bank all failed until 3 am
  Eastern). Fixed on the branch (v91): only ~3 months of `txns` are live, older months load on demand; the Worker
  remembers members and AI state for a few minutes; Settings > Database use shows today's reads (this phone, other
  phone, Worker) and what read most. Verified 2026-12-07: a cold start cost ~1,350 reads for
  3 months of txns + 616 once for history (was up to 8,000 for txns alone); Worker 13 reads all morning; old months
  (May, June) load on demand. The other phone shows in Database use only once it runs this build.
- **Pending check (2026-12-07):** the first daily money review on the live Worker after the merge. Settings shows
  "Last money review: date · answered by ...". Result: _not checked yet_ (update this line).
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
4. Verify cheaply (user asked to keep usage lean): prefer `adb logcat -d | grep -i capacitor`,
   `adb shell dumpsys package com.familyhub.app | grep versionName`, `adb shell uiautomator dump` + read the XML.
   Screenshots only when layout itself matters, and downscale them.
5. Web console: `adb logcat -d -s Capacitor/Console`. Release builds print nothing there unless `capacitor.config.json`
   has `"loggingBehavior": "production"` (set it on a test branch only, revert before merging). The app logs `[ai] done`
   (time, tools, held writes), `[ai] fixed-calls`, `[ai] confirm` and `[sync] server confirmed ...` lines.
   Settings > "AI debug" (off by default, this phone only) keeps the last 10 exchanges: prompt, tool calls, the exact
   tool results Gemma got, replies, timing; Ask AI shows a Debug button while it is on. Read it with uiautomator.
   Helper scripts (ask.py: ask + time + record; ui.sh/tap.sh/top.sh; collect.sh reads a long sheet) are private, in
   `C:\Users\ACowt\Family Hub\tools\` (they hold the phone address). Never tap below y=2200 (system nav bar).
7. Driving the UI: tap only after a fresh uiautomator dump and after checking `dumpsys activity activities |
   grep topResumedActivity` is com.familyhub.app (otherwise taps land in other apps). Lists scroll, so re-dump
   right before each tap. Keyevent 111 (Esc) and 4 (Back) now trigger `window.fhBack` (close sheet / go to Today).
   The off-screen postal input reports EditText bounds [0,0][0,0]: skip it. With the keyboard up, sheets move above it.
   Chat with the AI shares one thread with the other phone: don't press "New chat" while testing.
6. Test files (order pages, exports) go to `/sdcard/Download` via `adb push`; they stay on the PC outside the repo.

## 7. Next steps (user chooses)
1. Meal planner from real recipes only (TheMealDB + import from link + family recipes); research done, waiting for OK.
2. PC Express regular shelf prices via the Worker, to raise cheapest-store coverage for No Frills/Superstore/Zehrs.
3. Optimization pass of main.js (split views into modules).

## 8. Decisions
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

- 2026-12 (branch ai/meal-plan): Firestore reads. App listens to `txns` with `date >= 1st of the month ~92 days ago`
  (forecast 60 d, leaks 90 d, week summary 8 weeks all fit); `needTx(from)` / `ensureTxns(from)` fetch older months for
  month view, tax, debts, Ask AI tools, statement import (from the phone cache if already fetched today). Read counts per
  phone in localStorage, shared via `households/{hid}/meta/reads-{Pacific day}` (one write per 10 min). Worker: verified
  token -> uid and membership remembered in memory up to 10 min (never past token expiry; only positive results);
  AI usage/state cached 20-30 s; Worker reads/writes counted into `fsUsage/{day}` (one write per minute), `/fs-usage`.

## 9. Ask AI (branch ai/ask-ai-overhaul)
- What it sees: `RULES()` + `SHARED()` + `CHAT_RULES` (system), then one user message: `snapshot()` (today, 7-day
  events and meal plan, to-dos, bills due, shopping list, house count + low, restock due, month spend vs budget, last
  order date/store/lines/total, memory) + the last 4 questions (12 h) + the new question. Only a reply like "yes, add
  those" also gets the last answer. `ctx()` (the old dump) is still used by quick-add, briefing and cook ideas.
- Read tools: `search_records` (every collection in COLLS, text/category/date filters, sort largest, trimmed fields,
  "shopping list" understood), `order_items` (every line: qty, weight, $/kg, unit price, paid, category, plus
  fruitLines/vegetableLines decided by the app, weighedItems), `spending_summary`, `price_check` (plural-safe, weighed
  items show what was paid, flyer item named with its size), `price_changes`, `money_view` (+ `outlook` = month-end
  estimate), `find_transactions`. Write tools (held for Confirm): add/update/delete_record, pay_bill,
  set_category_for_payee, update_settings, add_to_list, add_task, add_event, mark_done; "who" names map to member ids.
- Robustness: glued tool calls `{..}{..}` are split, unreadable arguments never sent back (was the 8007 "AI is not
  responding"); markdown stripped; chat writes not awaited (offline no longer hangs; clear no-internet message); a
  question cut off by closing the app shows "No answer" right after restart; a question typed while busy is kept.
- Stress test 2026-12-06 on the S26 Ultra (v53-v62, free Gemma). Exact answers with real figures are private:
  `C:\Users\ACowt\Family Hub\ai-stress-test-2026-12-06.md`. Times: median 5.3 s, average 7.1 s, slowest 27.1 s.

  Summary of the 2026-12-06 stress test (full table with real figures in that private file): order counts incl. weighed
  items, calendar, to-dos, list/house/restock, prices and flyer deals, spending and budget follow-ups, bills, writes
  held for Confirm, rapid-fire and long questions, offline, kill mid-answer, re-import, live sync: all pass after fixes.

## 10. Free AI provider chain
- `worker/src/ai.js` `PROVIDERS`, tried in order: Groq qwen3.8-27b (best answers) -> Groq gpt-oss-120b -> Cloudflare Gemma 4 26B ->
  OpenRouter gemma-4-31b-it:free (`provider.data_collection: deny`). Nemotron 3 Ultra was dropped: OpenRouter serves it
  free only to accounts that allow training on prompts (404 "No endpoints found matching your data policy"). All OpenAI format,
  so tools, snapshot, rules and Confirm work the same everywhere. Groq/OpenRouter are streamed: no first token in 8 s = next.
- Failover on 429/quota (rests until the provider's retry-after / reset header, else 00:00 UTC), 401/402/403 (1 h), 404
  (6 h), 5xx (2 min), stall/no first token in 8 s/cut stream (1 min); 413 too large and malformed tool call or empty reply:
  next provider, no rest (if no provider does better, the malformed reply is returned and the app repairs it). Stops that
  only apply to one caller (Cloudflare chat cap 9,000 of 10,000 neurons, test `/fail`) are not saved for everyone.
  JSON-schema calls are not streamed (Groq structured outputs can't stream); photo calls only go to Cloudflare (vision).
  The test Worker (`TEST_WORKER=1`) refuses bank link/relink/remove so a bank's Plaid webhook can't point at it. State in
  Firestore `aiChain/state` (until, why, recent answers); usage per UTC day in `aiUsage/{day}` (`calls_<id>`, `tokens_<id>`).
  All resting -> `AI_RESTING` + time -> app shows "AI is resting until HH:MM". JSON-schema calls use Groq gpt-oss or Cloudflare.
- Keys (Worker secrets, from GitHub Actions secrets via `secret bulk`; empty = provider skipped): `GROQ_API_KEY`,
  `OPENROUTER_API_KEY`. Neither expires unless one is set when created. Free limits: Groq 30 req/min, 1,000 req/day,
  8k tokens/min, 200k tokens/day per model (rolling); Cloudflare 10k neurons/day (00:00 UTC = 7pm EST); OpenRouter 50
  req/day for all free models together (00:00 UTC; 1,000/day after a one-time $10 credit, which the user declined for now).
- Privacy: only providers that don't train on prompts. Gemini's free tier does (and humans may read it), so it's out.
- App: chat uses the compact `CHAT_SYS()` + `CHAT_TOOLS` (short descriptions); tool results capped at 6,000 chars.
  Settings > "Free AI usage" (per provider: ready/resting/no key, today's use vs limit, reset; recent answers) and
  "Show which AI answered" (off by default). With AI debug on, that sheet can force one provider and fake a limit.
- Tokens: a typical question = 2 calls, about 2,500 + 3,300 tokens (compact prompt + compact order_items text). Groq
  per-minute limits (8k TPM; Qwen also counts input per minute) mean about one question a minute per Groq model; the
  chain hands the next call to the next provider (tested: GPT-OSS limit mid-question -> Qwen finished, ~5 s, no break).
  Groq 200k tokens/day = about 35 questions per model.
- Testing (AI debug on): type `/use groq_qwen` (or groq_oss, cf_gemma, or_gemma, all) or `/fail <id>` / `/fail none` in
  Ask AI; not sent to the AI. Logs: `[ai] call` has `provider` and `failover`; `[ai] error` has `tried` (reasons).
- Results 2026-12-06 (v71-v75, quick set: fruit count, "Bananas?", order total, budget, dentist (no data), add eggs):
  | Provider | Pass | Typical time | Notes |
  |---|---|---|---|
  | Groq GPT-OSS 120B | 11/11 (6 quick + 5 core) | 4.8 s | terse; once mixed the forecast's lowest balance into the budget answer |
  | Groq Qwen 3.8 27B | 6/6 | 4.8 s | best answers (names items, offers next step) |
  | Cloudflare Gemma 4 26B | 5/6, then 3/3 banana retest | 5.0 s | once read "Bananas?" as house stock; echoed "Alex:" (now stripped) |
  | OpenRouter Gemma 4 31B | not testable | - | "temporarily rate-limited upstream" all evening (shared free capacity) |
  Failover: fake limits on both Groq -> Cloudflare answered, ~5 s. All exhausted -> "AI is resting until HH:MM"; a
  short per-minute wait -> "busy for a moment, try again at HH:MM".
- Money review (`reviewHousehold`) stores `review.by` (provider), `review.tried` (skipped) and `review.aiError`; Settings
  shows them under "Run the money review now" (the button only re-runs if today's review hasn't run yet).
- Test Worker: `ai/**` pushes deploy `family-hub-bank-test` (wrangler `[env.test]`, no cron) with the same secrets.

## 11. Weekly meal plan -> shopping list (branch ai/meal-plan)
- Math in `src/meals.js` (pure): `daysLeft` (expiry date, else purchase date + shelf life by food; opened items first),
  `allocate` (week in date order, soonest-to-spoil first; an item used by an earlier meal is gone for later ones;
  pieces vs packages: "8 perogies" = one bag, "2 eggs" from a carton of 12), `priceIng` (price book by short name ->
  flyer deal at our stores (same-kind check, no prepared foods, absurd prices ignored) -> our average $/kg for that
  category -> unknown with a rough guess for the budget), `plate` (Food Guide badge), `needsOf`, `compareStores`.
- UI: Groceries > Meals (first segment). Plan my week = AI chain, 2 + 2 + 3 dinners so they fill in as they arrive;
  each part gets the pantry left after earlier meals; repeated meals dropped and re-asked; one cheaper redo of the 2
  priciest if over budget. Prompt: use-first list (spoils soonest), rest of the house (tagged packaged/fruit/frozen),
  deals at our stores (dinner basics searched too), usual buys, family recipe names. Plain JSON reply (Qwen first), strict
  JSON-schema retry. Drafts -> Confirm/Discard; lock, swap (↻), remove, save recipe; Today shows tonight's dinner.
  Make shopping list (preview, Confirm) merges needs per food, skips what's on the list, groups by store with price/deal.
  Cheapest store (list + meals): per store subtotal, X of Y priced, unknown items, low-coverage warning, 2-store split
  over the threshold. Ask AI: `meal_plan`, `where_to_shop` (read), `plan_meal` (held for Confirm); snapshot has tonight.
- Tested 2026-12-06 on the S26 Ultra (v83-v88): full week 12-16 s; regenerate 5 with 2 locked 17 s (locked kept);
  pantry allocation checked (Beef noodles x3: Fri and Sat each take one); list: 11 items, no duplicates, grouped by store
  with deals; Walmart subtotal checked by hand ($21.11 = 11.18 + 0.15 + 1.97 + 3.93 + 2.98 + 0.90; the onion/potato lines
  then turned out to match perogies, fixed); kill/relaunch keeps drafts and plan; Back closes sheet -> Today -> exits.
  2026-12-07 (v91): swap 3.5 s; week $66.36 of $70; Ask AI "dinner tonight" (2.0 s) and "where to shop" (Walmart,
  1.2 s) correct. Found: the cheaper redo after a swap skipped the repeat check (tonight's stir-fry came back) -> fixed (v93). Regenerate 6 (v93): ~20 s, $64.93 of $70.
  Still weak: AI-invented dishes (fruit in mains, 3 stir-fries a week) -> replace with real recipes (next steps 1).

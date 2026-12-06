# HANDOFF — Family Hub

Read this first (rules: `AGENTS.md`). Keep under ~200 lines; replace stale text instead of appending.
Public repo: no personal data here. Device details: `C:\Users\ACowt\Family Hub\LOCAL_NOTES.md` (local, private).

## 1. Current state (update every session)
- **main = release v49** (v48 code). The user tested v48 by hand: all good except Ask AI (wrong answers).
- **Branch `ai/ask-ai-overhaul` (not merged, waiting for the user's approval + `/code-review ultra`):** Ask AI rebuilt
  (see §9), stress-tested on the S26 Ultra with test builds v50-v64 (prereleases, never offered as updates).
- **Before merging the branch:** `capacitor.config.json` `loggingBehavior` is already reverted on the branch (it was
  "production" for testing). Then merge, push, watch the release, install it, update this file and LOCAL_NOTES.
- The "AI is not responding" bug was found and fixed on the branch: Gemma glued several tool calls into one
  arguments string; the app sent it back and Workers AI rejected the request (8007). Now split/sanitised.
- A to-do "Sync test from Claude (delete me)" was left for the user to check sync on the S25.
- `/code-review ultra` findings fixed on the branch (v64+): chat changes are checked before they are shown for Confirm
  (bad id/name/category goes back to the model), Confirm is claimed in a Firestore transaction (runs once across both
  phones; needs internet), the model's answer is kept with the Confirm hint, up to 25 changes, the offline answer is
  written at once (`wNow`), test branches have their own CI queue. Confirm re-tested on v64; AI questions re-test after
  the free quota resets.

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
1. Weekly meal plan -> shopping list minus "In the house", grouped by store with prices.
2. PC Express shelf prices / store lookup via the Worker (recommended over calling from the phone).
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

| Question (redacted) | Expected | Result | Pass |
|---|---|---|---|
| Fruit in last order / "Bananas?" / "They were on it, no?" | 4 incl. bananas; re-checks | 4 incl. bananas, re-checked each time (was 3, no bananas, copied) | yes (after fixes) |
| List every item / produce count / by weight / total / most expensive | match the 20 lines | all match order_items | yes |
| Calendar this week, Thursday, dentist (none) | from events | correct, "I don't have that" for dentist | yes |
| Overdue to-dos, partner's chores | from tasks | correct (one call hit a non-existent tool, recovered) | yes |
| Shopping list, milk in house, running low, restock | from items/products | correct; restock wording odd | yes |
| Caviar price (no data), potatoes per kg, price went up | not found / $/kg / none yet | correct after adding unit price + price_changes | yes (after fixes) |
| Blueberry deal, paper towel cheaper | flyer vs paid | correct, flyer item named | yes |
| Groceries this month, "and last month?", Walmart in Nov | spending totals | follow-up understood | yes |
| Bills this week, biggest bill | bills | biggest bill was wrong (top-15 cut) -> fixed with sort | yes (after fix) |
| Budget / "are we ok?" / "are you sure?" | month-end estimate, consistent | consistent after money_view outlook | yes (after fix) |
| Debts, biggest category, recipes, binder, memory, gifts, "help" | from data / none | correct | yes |
| Same question twice | 2nd re-checks | both called tools | yes |
| Writes: add to list (Confirm), to-do (Cancel), event (Cancel), mark bought (Confirm) | held until tap | correct; fixed "I've added" wording and "Someone" | yes (after fixes) |
| 5 rapid-fire questions | all answered | all answered, 1-2.5 s each | yes |
| One very long 5-part question | all parts | first try: "AI is not responding" 8007 -> fixed; 16 s, all parts | yes (after fix) |
| Network cut (app firewall) then back | graceful + recover | "No internet" message, next question fine | yes (after fix) |
| Kill app mid-answer, relaunch | graceful | "No answer" shown at once, next question fine | yes (after fix) |
| Whole app: all tabs, Money sections, sheets, Back, kill/relaunch | no errors | no console errors, Back closes sheet -> Today -> out | yes |
| Re-import sample Walmart order | no duplicates | 1 order, 20 products, each bought 1x | yes |
| Live sync: new to-do | server confirms | `[sync] server confirmed write tasks` | yes (S25: user checks) |

# HANDOFF — Family Hub

Read this first (rules: `AGENTS.md`). Keep under ~200 lines; replace stale text instead of appending.
Public repo: no personal data here. Device details: `C:\Users\ACowt\Family Hub\LOCAL_NOTES.md` (local, private).

## 1. Current state (update every session)
- **2026-12-06: release v48** (commit 5724c37) installed on the S26 Ultra and verified over adb. Both phones (S26 Ultra
  + S25) sync live through Firestore. Pantry was reset: kitchen_manager items removed, "In the house" = the 20 items
  of the first Walmart order.
- **Verified on the phone (v47/v48):** Price book correction sheet (saves, survives restart, renames the In the house
  item too), unit prices on Price book rows ($/kg, $/L, "pack of 24" parsed), Check flyers (produce no longer matches
  Banana Bites / frozen cases), Ask AI price_check (works; note: if the exact same question is already in the chat,
  Gemma tends to copy its old answer), kitchen_manager "Remove its 46 pantry items", Android Back button
  (closes sheet -> Today -> background).
- **Waiting on the user:** hands-on check of the above and feedback before the next feature.
- **Open bug:** free AI sometimes says "AI is not responding" (not seen in ~6 calls this session); `worker/src/ai.js`
  returns the model's reason, ask the user for the exact message.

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
5. Web console errors of the app: `adb logcat -d -s Capacitor/Console`.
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

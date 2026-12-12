# Developer notes — Family Hub

Code patterns, build/release details and the phone testing workflow. Linked from `HANDOFF.md` §3.

## Stack
- Web app: Vite + plain JS (`src/main.js` ~4,000 lines, `plan.js`, `shared.js`, `orders.js`, `grocery.js`),
  wrapped by Capacitor 9 (`android/`, appId `com.familyhub.app`).
- Data: Firebase Firestore, household doc `households/{hid}` + collections listed in `COLLS` in main.js
  (each is live-synced into `S[coll]`). `private/` docs are write-only for members (`firestore.rules`).
- Cloudflare Worker `family-hub-bank` (`worker/`): no bank link (Plaid retired 2026-12-12), free AI (Workers AI
  `@cf/google/gemma-4-26b-a4b-it`, `ai.js`), `/claude` relay (user's own Anthropic key from Firestore
  `private/ai`, member-checked, 20 MB cap), `/flyers` (Flipp search, 6 h cache), push (`push.js`).

## Code patterns
- Writes: `put(coll,obj)`, `putMany`, `w(coll,id,null)` delete, `saveHome(patch)`; Worker calls `bankCall(path, body)`.
- UI: views `vXxx()` return HTML strings; clicks go through the `data-act` map (handler gets the clicked element `t`);
  sheets `openSheet`/`closeSheet`.
- AI tools: add to `TOOL_DEFS` and handle in `runTool`.
- Name clashes break the build: main.js already has `classify(groups)` (bank statements) — the grocery one is
  imported as `classifyGrocery`. Avoid apostrophes inside single-quoted strings.

## Build, release, install
- Push to `main` -> `.github/workflows/android.yml`: deploy Worker (secrets from GitHub) -> build web -> Gradle
  `assembleRelease` signed -> GitHub release `v<run number>` with `FamilyHub.apk`. The app offers updates itself.
- Check CI without auth: `https://api.github.com/repos/acowtan-glitch/Family-Hub/actions/runs?per_page=3`, then
  `.../runs/<id>/jobs` and `.../check-runs/<job id>/annotations` for the error line (full logs need auth).
- No Node/npm on the user's PC: CI is the build check. After pushing, poll the runs API until success.
- Unit tests: `test/*.test.js` (Node's built-in `node:test`, no extra deps) cover the pure modules plan, money, shared,
  cal, recipes, meals. Run `npm test` (= `node --test test/*.test.js`, Node 22.15+). CI runs it after `npm ci` in the
  build job: a failing test stops the APK/release. Fixtures are made up and dates frozen (pass `today`/`now`).
  meals/recipes load via `test/helpers/json-hook.js` (grocery.js's JSON import has no attribute). grocery.js not tested.
- Test branches `ai/**` build too: the Worker is NOT deployed (only its address is read), the APK is published as a
  **prerelease** `v<run>` (phones only offer `releases/latest`, so nobody gets it as an update) and has
  `VITE_AI_DEBUG=1` (full AI request dumped to logcat). Install it by adb from `.../releases/download/v<run>/FamilyHub.apk`.
- Install on a phone: download `https://github.com/acowtan-glitch/Family-Hub/releases/latest/download/FamilyHub.apk`
  and either let the user tap it, or `adb install -r` (see §6).

## Phone testing workflow (agent)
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
6. Taps: only after a fresh uiautomator dump and checking `topResumedActivity` is com.familyhub.app. Back/Esc call
   `window.fhBack`. Don't create chats or invite anyone while testing unless the user asks.
7. Smoke test: click every tab/segment/sheet from `tools/js.py` with a `window` error listener and list any errors
   (caught the New chat crash on 2026-12-11).
8. Test files (order pages, exports) go to `/sdcard/Download` via `adb push`; they stay on the PC outside the repo.

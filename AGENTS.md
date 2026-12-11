# Agent instructions — Family Hub (Codex, Claude, any coding agent)

1. **Read `HANDOFF.md` first.** It is the source of truth; do not rely on memory of earlier sessions.
   The private local notes (device addresses, sample files) live OUTSIDE this repo in
   `C:\Users\ACowt\Family Hub\LOCAL_NOTES.md` — read them on the user's PC, never copy them in here.
2. **This repo is PUBLIC.** Never commit personal data: postal codes, addresses, names beyond "the family",
   pantry/order/bank exports, sample `.mht` order pages, phone IPs/ports, API keys, Firebase service accounts,
   keystores. Secrets live only in GitHub Actions secrets, Cloudflare secrets or Firestore `private/` docs.
3. **Separate project.** Family Hub has nothing to do with Trading Engine V3 (`D:\Trading Engine V3`). Do not
   read, edit, commit to or mention TEV3 files here, and never put Family Hub files in the TEV3 repo.
   If a session is opened in the TEV3 folder, switch to `C:\Users\ACowt\Family Hub\repo` before working.
4. **One writer at a time.** Other sessions (including cloud sessions) push to `main`. Always
   `git pull --rebase origin main` before you start and again before `git push`.
5. Every push to `main` deploys the Cloudflare Worker and builds + publishes a signed APK release (`vN`).
   A broken build ships nothing: check the Actions run (see HANDOFF §2) and fix forward.
6. Before you finish a session:
   - this PC has no Node/npm: syntax-check changed files with `node --check` if Node exists, otherwise push and watch
     the Actions run until the APK release appears (fix forward on failure),
   - update `HANDOFF.md` by its own rules (max 250 lines; overwrite §4/§5) and add an entry to `CHANGELOG.md`,
   - add any decision that changes data model, security, AI provider or sync to `HANDOFF.md` §7 "Decisions log",
   - update the private `LOCAL_NOTES.md` if device details changed,
   - commit with a clear message, pull --rebase, push.
7. Hard rules: `firestore.rules` changes are published by the user (CI doesn't deploy them) — say so when you change
   them. Never weaken the Worker's member check on `/claude`, `/ai`, Plaid routes. Never commit `android/app/*.jks`.

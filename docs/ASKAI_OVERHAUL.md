# Ask AI overhaul: one assistant for the whole household operation

Status: stages 1-3 shipped 2026-12-12 (v165-v167). Stages ship one at a time; each is tested and noted in CHANGELOG.md.

## How Ask AI works today
- Models: free providers through the Worker's `/ai`, with failover: Groq (Qwen 3.8 27B, GPT-OSS 120B), Cloudflare
  Workers AI (Gemma 4 26B), OpenRouter (Gemma 4 31B). The daily free allowance is shown in the app. If the household adds
  a Claude API key on the Worker (`/claude-status` says on), Claude is used instead. That key is paid, so it's off until
  the owner adds it.
- Prompt: `CHAT_SYS()`, kept short for free-tier token limits, plus a data snapshot.
- Tools: 27 (`TOOL_DEFS`). Reads cover records, money views, spending, prices, meals, photos and public web pages.
  Writes (`WRITE_TOOLS`) are held behind Confirm and Cancel buttons.
- Sees: only Family Hub's own data (Firestore). It knows nothing about the rest of the operation: the TEV3 paper
  trading engine, the phone worker's jobs, PC work, the side business, routines, or whether the bank numbers match
  Wealthsimple.

## Goal
Ask AI becomes the front desk for the whole operation, read-first and safe:
"What's running today?", "Did last night's research finish?", "Do our numbers match Wealthsimple?",
"What's left before the store page can go live?", "Ask the phone to rerun the money check."

## Hard rules (enforced in code, not just in the prompt)
1. Read-only on Wealthsimple, ADP, banks and trading. No tool can move money or place, change or cancel a trade.
   TEV3 is paper only, and Ask AI only reads its status.
2. Never hold or show passwords, codes, keys or full account numbers. Every operation answer goes through `redact()`
   (long digit runs keep only their last 4, and key/token/password-looking strings become [hidden]) before the model sees it.
3. The family's private data stays inside Family Hub and on this phone. The operation feed is served only on the phone
   itself (127.0.0.1), never over the internet, and it isn't stored in the cloud database.
4. Wealthsimple is the master for money. When Family Hub and Wealthsimple disagree, Ask AI says Family Hub is wrong and
   names the fix.
5. Anything that needs the owner (new account, API key, payment, accepting terms) is reported, never done.

## Design
- **Operation feed (phone only).** The phone worker serves `GET http://127.0.0.1:8765/ops.json`, rebuilt from local
  status files at most every 5 minutes: TEV3 paper status and last runs, the worker's open items and recent tasks, PC
  requests, the side-business backlog, routines, and the last money check (match yes or no, plus the gaps).
  The app reads it with Capacitor's native HTTP. Cleartext is allowed for 127.0.0.1 only. On phones without the
  feed, the tool says so.
- **New read tools:** `operation` (sections: overview, tev3, worker, pc, business, routines, money_check).
- **Requests to the operation (stage 3):** `ask_operation` is a write tool (Confirm first). It posts a plain-language
  request to `POST 127.0.0.1:8765/inbox`, and the phone worker picks it up at its next session start. It never carries
  money or trade actions: the server refuses those words, and the worker's own rules refuse them again.
- **Prompt:** one short operation paragraph plus the hard rules. Still small enough for the free tiers.

## Stages
1. Operation feed + `operation` read tool + `redact()` + hard-rule prompt lines. Tests: redaction, refusal words,
   feed parsing.
2. Money-check awareness: "do the numbers match?" answers from the last check, Wealthsimple as the master.
3. `ask_operation` inbox (Confirm-gated) + the worker reading its inbox. Note: any app on the phone can reach
   127.0.0.1, so inbox lines are only requests: the worker never runs them blindly.
4. Later, if the owner wants: Claude for Ask AI (needs the owner's API key and billing), and voice.

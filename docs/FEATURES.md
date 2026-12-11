# Feature notes — Family Hub

How the main features work, for agents changing them. Linked from `HANDOFF.md` §3. Public repo: no personal data.

## Groceries: Grocery features (Groceries > Prices)
Import a saved Walmart order page (.mht/.html; `orders.js` parses item tiles exactly, other stores fall back to AI),
price book with history/unit price/price moves, restock due (usual buying gap), flyer deals by postal code (stored in
the household doc, not the repo), Sort & tidy with Gemma, kitchen_manager JSON import/remove.

## Ask AI tools: Ask AI (branch ai/ask-ai-overhaul)
- What it sees: CHAT_SYS + one user message from `chatInput()` (see §12). RULES()/ctx() still serve quick-add, briefing, cook.
- Read tools: `search_records` (every collection in COLLS, text/category/date filters, sort largest, trimmed fields,
  "shopping list" understood), `order_items` (every line: qty, weight, $/kg, unit price, paid, category, plus
  fruitLines/vegetableLines decided by the app, weighedItems), `spending_summary`, `price_check` (plural-safe, weighed
  items show what was paid, flyer item named with its size), `price_changes`, `money_view` (+ `outlook` = month-end
  estimate), `find_transactions`. Write tools (held for Confirm): add/update/delete_record, pay_bill,
  set_category_for_payee, update_settings, add_to_list, add_task, add_event, mark_done; "who" names map to member ids.
- Robustness: glued tool calls split, bad arguments never sent back, markdown stripped, offline-safe chat writes.
  Private test notes: `C:\Users\ACowt\Family Hub\ai-stress-test-2026-12-06.md`, `tools/ai_eval.js`.

## Free AI provider chain: Free AI provider chain
- `worker/src/ai.js` `PROVIDERS`, in order: Groq qwen3.8-27b -> Groq gpt-oss-120b -> Cloudflare Gemma 4 26B -> OpenRouter
  gemma-4-31b-it:free (`data_collection: deny`). Only providers that don't train on prompts (Gemini free is out). All
  OpenAI format; Groq/OpenRouter streamed (no first token in 8 s = next). Photo calls only to Cloudflare (vision).
- Failover: 429 rests until the reset header, else 00:00 UTC only for real daily limits (per day/RPD/TPD); 401-403 1 h,
  404 6 h, 5xx 2 min, stall 1 min; 413/malformed -> next, no rest. State `aiChain/state`, usage `aiUsage/{day}`. All
  resting -> app shows "AI is resting until HH:MM". Keys: Worker secrets `GROQ_API_KEY`, `OPENROUTER_API_KEY`.
  Free limits: Groq 1,000 req + 200k tokens/day/model, 8k tokens/min; Cloudflare 10k neurons/day; OpenRouter 50 req/day.
- App: Settings > Usage (one % per day); with AI debug: per-provider detail, force one provider (`/use <id>`), fake a
  limit (`/fail <id>`). Test Worker `family-hub-bank-test` (`[env.test]`, no cron) refuses bank link/relink/remove.

## Meal plan: Weekly meal plan -> shopping list (branch ai/meal-plan)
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

## Revamp: Revamp: schedule + money first (merged 2026-12-10)
- Tabs: Today · Calendar · Money · Ask AI · More (Groceries & meals, Gifts, Baby, Family, Binder, Settings). `TAB_OF`
  keeps More lit on screens opened from it. Today = greeting, quick add, money box (`todayMoney`, see §1), 2 cards +
  "more", this week (`todayAhead`, paydays and bills included).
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
  Government deposits -> "Government benefits". Unnamed card purchases get "probably <store>" (`unnamedGuesses`).
  Money segments: Month (Pending + transactions) · Pay · Subs · Forecast · Debt · Savings.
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
  CI binds bucket `photostorage`; ~150 KB a photo. The photo picker strips GPS (user: leave it). No videos (user).
- Ask AI intelligence (2026-12-10): `chatInput()` = snapshot (with the remembered notes that match the question,
  `memoryFor`) + `dateSheet()` (next 14 days with weekdays, this weekend, next week) + expert notes from `src/know.js`
  (`notesFor`: Ontario/Canada pay, benefits, RDSP, tax, debt, bills, budget, baby, postpartum, leave, speech, food,
  kids; general info only, no personal data). CHAT_SYS: advisor reasoning (bottom line, facts, next step, one proactive
  line), 2 examples. Tools added: `household` (everything not in a list), `know`; search_records covers every collection.
  Money results carry a plain `summary`. Fact-check: a dollar amount not in the data (or a sum/difference of two) gets
  one "check before answering" retry (`unbacked`). Thinking mode tested and left off (same quality, 36-60 s vs 3-6 s).
  Exam (private tools/ai_eval.js, 5 hard questions, Cloudflare Gemma): before 1.5/5, after ~4.5/5.
- Ask AI screens: chat list (New chat + chats by last activity, `vChats`); inside a chat messages run oldest to newest,
  the box is at the bottom (`form.ask.dock`), it opens at the newest message (`chatJump`) with no autofocus. Each phone
  keeps its own open chat (localStorage `fh-thread`). Follow-ups see the last answer
  (30 min). Corrections -> update_record held for Confirm; day-of-month dates fixed in `fixArgs`; the app drops
  "Tap Confirm"/"Would you like me to add" when nothing is held and "I'll remember" when nothing was saved. Sensitive
  memory notes (trustee, credit, collections, family loans, help lines) only reach questions about those topics.
  Private test tools: tools/ai_replay.js (replays a conversation; `__rp.sys` patches the prompt live, no build).
- Settings > Usage: one bar each for the assistant (mean of each provider's share of its daily allowance) and the
  database (% of 50k reads). Provider/collection detail only with AI debug on.
- Look: plain header (no teal band), softer cards, smaller headings, teal primary buttons, active tab pill.
- Test builds (ai/** only) turn on WebView debugging and expose `window.__fh`; the private `tools/js.py` runs JS in
  the app over adb and `tools/syncheck.py` parse-checks JS on the phone (no Node on the PC).

## People, private chats, money switches, bank alerts (merged 2026-12-11)
- Private assistant memory per person: `users/{uid}.memory` (`myMem`, `saveMine`); family notes stay in `home.memory`.
  remember tool has `scope` me|family; forget numbers family notes first, then private. Settings: Make private / Share.
  `CHAT_SYS` names the person asking (`nm(me.uid)`); private notes never go into a shared chat (`chatShared`).
- Ask AI chats: private ones live only on the phone (localStorage `fh-pchat`, max 600 msgs); `cw(id, data)` writes a
  message where its chat lives. Invite (`inviteChat`) copies the chat to Firestore `chat` and sets
  `home.sharedChats[thread] = {members, by, at, title}`; Confirm on held changes uses a Firestore transaction only in
  shared chats (`claimHeld`). Older Firestore chats (no meta) show to whoever wrote in them (`canSee`).
- Pay: `vPay` shows the asker's own pay first; "Whose pay is X?" buttons (`streamwho`) set `incomeNames[key].who`.
- Today money box (`todayMoney`, `payWindow`): bank balance (`cashNow`) - open bills due before the next paycheque +
  other deposits before then + pending alerts since the last bank read (`alertsSinceBalance`). money_view payday uses
  the same numbers.
- Bills: `paused` (Money > Subs switch) leaves a bill out everywhere via `liveBills()`/`openBills()`; `skip` = this due
  date only (This paycheque switch in `openPlan`; `skippedNow` lists them); `paydayPlan` items carry `id`, `autopay`.
- Bank alerts: `android/.../BankNotifService.java` (NotificationListenerService, keeps only notifications with a $
  amount, queue in SharedPreferences) + `BankNotifPlugin.java` (`status`, `openSettings`, `take`, live `alert` events).
  App: `takeAlert` (apps chosen in "Choose apps", bank apps on by default via `BANK_PKG`) -> `parseAlert` (amount,
  in/out, merchant; Wealthsimple "$X CAD was paid to NAME." handled) -> txn `source:'notif', pending:true, merchant,
  alertAt`; a matching bill is marked paid at once (`alertPaid`). Worker `/sync` deletes the alert when the bank record
  arrives (same amount/direction, -1..+7 days), copies the merchant onto vague bank names, carries `alertId` from the
  pending to the posted record so the bill isn't moved twice. Client `matchAlerts` does the same for records already
  there. Money > Month shows Pending (alerts + bank pending) above settled transactions.
- Phone calendars re-read when the app returns to the front (`loadPhoneCal('resume')`), new calendars added, counts.
- Settings > Colours: per phone (`fh-colors`: theme, band, acc, hi; `applyColours`, `PALETTES`); dark mode gets lighter
  mixes via `light-dark()`.

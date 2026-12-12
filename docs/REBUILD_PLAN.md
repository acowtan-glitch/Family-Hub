# Family Hub 2 - rebuild plan (branch ai/rebuild)

Goal (owner, 2026-12-12): rebuild how Family Hub looks, runs and how the two adults use it; use what a current
Samsung flagship offers; keep every feature and all data. Builds from `ai/**` are prereleases (phones never offer
them as updates); `main` (v170) stays the restore point until the owner approves.

Kept as is: data model (Firestore collections), Worker, AI chain, bank alerts, statement import, all feature modules.
Money numbers: the bank app is the source of truth; nothing here changes how totals are computed.

## Measured before (v169/v170 on the phone)
- Today: 27 tap targets, 6 suggestion cards above the agenda; agenda starts below the first screen.
- Money: 71 tap targets, 6-way segment bar; route to Money 15 s (phone-route timing).

## Changes
1. Look: new design system (tokens, light + dark following the phone, larger type and 48 dp targets,
   one accent per person so "who" is visible at a glance).
2. Navigation: 4 tabs (Today, Calendar, Money, Chat) + a centre "+" that opens one quick-add sheet (type or speak);
   "More" moves to the header menu.
3. Today: glance row (next up, bills before payday, left until payday), then today + tomorrow, then "for you two";
   suggestions fold into one "Ideas" row with a count.
4. Two people: person chips on every item, a Mine / Both / Partner filter on Today, colours per person.
5. Phone integration: app shortcuts (long-press the icon: Add, Money, Calendar, Chat), a home-screen widget with
   today's glance, deep links `familyhub://tab/<name>` so routes and shortcuts land directly.
6. Runs: first paint from the local cache, no blocking work before the shell; time-to-usable measured by routes.
7. No personal defaults in code (the default employer name; follow-up with a migration).

## Status (2026-12-12)
- Done on ai/rebuild: 1 look, 2 nav, 3 Today, 4 two people (filter + colours), 5 widget + shortcuts + familyhub://
  links. Prerelease v171 installed on the owner's phone; phone routes use the direct links (Money 15 s -> 8 s).
- Measured after: Today 25 tap targets (was 27) with the plan on the first screen; suggestions folded into one row.
- Open: Money screen simplification (still 71 targets), item 7 (default employer name; needs a data migration so
  existing pay setups keep working), owner + partner try it, owner approves -> merge to main.

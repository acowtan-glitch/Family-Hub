// Planning math: 30-day cash forecast, debt-free plan, money leaks. Pure functions, no UI.
import { BILL_CATS, PAY_RE, payeeKey, nextDue, dayDiff, addDays, pd } from './shared.js';

const r2 = n => Math.round(n * 100) / 100;
const median = xs => { const a = xs.slice().sort((x, y) => x - y); return a.length ? a[Math.floor((a.length - 1) / 2)] : 0; };
export const PER_MONTH = { weekly: 52 / 12, biweekly: 26 / 12, monthly: 1, yearly: 1 / 12, none: 0, once: 0 };
const isTransferish = t => /^transfer\b/i.test(String(t.note || ''));
const isGeneric = t => t.generic || /^card purchase$/i.test(String(t.note || ''));
const repeatOf = dates => {
  const d = [...new Set(dates)].sort(); if (d.length < 2) return null;
  const gaps = []; for (let i = 1; i < d.length; i++) gaps.push(dayDiff(d[i - 1], d[i]));
  const m = median(gaps);
  return m <= 9 ? 'weekly' : m <= 20 ? 'biweekly' : m <= 45 ? 'monthly' : null;
};

// ---------- 30-day cash forecast ----------
// start: today's cash. Bills come out on their due dates, paycheques arrive on their usual rhythm,
// and everyday spending is spread evenly using the last 60 days.
export function forecast({ start, bills, txns, today, days = 30, pays = [], caps = [], extra = [] }) {
  const end = addDays(today, days), events = [];
  // Planned one-off spending (e.g. Christmas gifts still to buy).
  for (const e of extra) if (+e.amount > 0 && e.date && e.date <= end) events.push({ date: e.date < today ? today : e.date, amount: -r2(+e.amount), label: e.label, kind: 'bill' });
  for (const b of bills) {
    if (b.paidOn || !(+b.amount > 0) || !b.due) continue;
    let due = b.due < today ? today : b.due, n = 0;
    const cap = caps.find(c => c.keys.includes(payeeKey(b.name)));
    while (due <= end && n++ < 40) {
      // A loan you're tracking stops once its balance is paid; the last payment is just what's left.
      const amt = cap ? Math.min(+b.amount, cap.left) : +b.amount; if (cap) cap.left = r2(cap.left - amt);
      if (amt > 0.005) events.push({ date: due, amount: -r2(amt), label: b.name, kind: 'bill', late: b.due < today && n === 1 });
      if (cap && cap.left <= 0.005) break;
      if (!b.repeat || b.repeat === 'none') break;
      due = nextDue(n === 1 ? b.due : due, b.repeat); while (due < today) due = nextDue(due, b.repeat);
    }
  }
  // Pay schedules you set (employer, how often, next payday). Amount defaults to the usual deposit.
  const since = addDays(today, -90), groups = {}, incomes = [], payKeys = new Set();
  const deposits = txns.filter(t => t.kind === 'income' && t.date >= since && t.date <= today && !t.pending);
  for (const p of pays) {
    const key = payeeKey(p.name), rep = PER_MONTH[p.repeat] ? p.repeat : 'weekly'; if (!key) continue; payKeys.add(key);
    const seen = deposits.filter(t => payeeKey(t.note) === key).sort((a, b) => a.date.localeCompare(b.date));
    const auto = seen.length ? r2(median(seen.slice(-6).map(t => +t.amount))) : 0, amt = +p.amount > 0 ? r2(+p.amount) : auto;
    let d = p.next || (seen.length ? nextDue(seen.at(-1).date, rep) : null), n = 0;
    if (d) { while (d < today && n++ < 60) d = nextDue(d, rep); if (d === today && seen.some(t => t.date === today)) d = nextDue(d, rep); }
    incomes.push({ label: p.name, repeat: rep, amount: amt, auto, next: d, seen: seen.length });
    if (d && amt > 0) for (n = 0; d <= end && n < 40; n++, d = nextDue(d, rep)) events.push({ date: d, amount: amt, label: p.name, kind: 'income' });
  }
  // Other regular income: anything categorised Paycheque (or Side income, or that looks like payroll) seen at least twice in 90 days.
  for (const t of deposits) if ((/Paycheque|Side income/.test(t.category) || PAY_RE.test(t.note || '')) && !payKeys.has(payeeKey(t.note)))
    (groups[payeeKey(t.note) || t.category] ||= []).push(t);
  for (const g of Object.values(groups)) {
    const rep = repeatOf(g.map(t => t.date)); if (!rep) continue;
    const last = g.map(t => t.date).sort().at(-1), amt = r2(median(g.slice().sort((a, b) => a.date.localeCompare(b.date)).slice(-3).map(t => +t.amount)));
    let d = nextDue(last, rep), n = 0; while (d <= today && n++ < 20) d = nextDue(d, rep);
    incomes.push({ label: g.at(-1).note || 'Pay', repeat: rep, amount: amt });
    for (n = 0; d <= end && n < 40; n++, d = nextDue(d, rep)) events.push({ date: d, amount: amt, label: g.at(-1).note || 'Pay', kind: 'income' });
  }
  // Everyday spending (not bills, loans or subscriptions), averaged per day.
  const from = addDays(today, -60), first = txns.reduce((m, t) => t.date && t.date < m ? t.date : m, today);
  const span = Math.max(14, Math.min(60, dayDiff(first > from ? first : from, today)));
  const evd = txns.filter(t => t.kind !== 'income' && t.date > addDays(today, -span) && t.date <= today && !BILL_CATS.includes(t.category) && t.category !== 'Subscriptions' && t.category !== 'Savings' && !isTransferish(t));
  const daily = r2(evd.reduce((a, t) => a + (+t.amount || 0), 0) / span);
  const evBy = {}; evd.forEach(t => evBy[t.category || 'Other'] = r2((evBy[t.category || 'Other'] || 0) + (+t.amount || 0)));
  const everyday = { days: span, total: r2(daily * span), byCategory: evBy,
    biggest: evd.slice().sort((a, b) => b.amount - a.amount).slice(0, 8).map(t => ({ date: t.date, amount: +t.amount, note: t.note || '', category: t.category || 'Other' })) };
  const series = []; let bal = +start || 0, low = { bal: Infinity };
  for (let i = 0; i <= days; i++) {
    const date = addDays(today, i), ev = events.filter(e => e.date === date);
    bal = r2(bal + ev.reduce((a, e) => a + e.amount, 0) - (i ? daily : 0));
    series.push({ date, bal, ev });
    if (bal < low.bal) low = { date, bal };
  }
  const short = series.find(p => p.bal < 0);
  return { series, low, short: short ? short.date : null, end: series.at(-1).bal, daily, everyday, incomes,
    events: events.sort((a, b) => a.date.localeCompare(b.date)),
    billsTotal: r2(-events.filter(e => e.kind === 'bill').reduce((a, e) => a + e.amount, 0)),
    incomeTotal: r2(events.filter(e => e.kind === 'income').reduce((a, e) => a + e.amount, 0)) };
}

// ---------- debt-free plan ----------
// Balance today: the balance you entered, plus interest since then, minus payments the bank has seen.
export function debtNow(d, txns, today) {
  const keys = [payeeKey(d.name), d.billName ? payeeKey(d.billName) : ''].filter(Boolean);
  const paid = txns.filter(t => t.kind !== 'income' && d.asOf && t.date > d.asOf && t.date <= today && keys.includes(payeeKey(t.note)))
    .reduce((a, t) => a + (+t.amount || 0), 0);
  const days = d.asOf ? Math.max(0, dayDiff(d.asOf, today)) : 0;
  return Math.max(0, r2((+d.balance || 0) * (1 + (+d.apr || 0) / 100 * days / 365) - paid));
}
// Installment loan known only by its payment and last payment date: what's left today (payments still to come,
// discounted at the loan's rate; 0% = payments x count). Used when the balance isn't to hand.
export function balanceFromEnd(d, today) {
  const rep = PER_MONTH[d.repeat] ? d.repeat : 'monthly', pay = +d.payment || 0;
  if (!pay || !/^\d{4}-\d\d-\d\d$/.test(d.ends || '') || d.ends < today) return 0;
  let next = d.next && d.next >= today ? d.next : nextDue(today, rep), n = 0;
  const last = addDays(d.ends, 3);
  while (next <= last && n < 2000) { n++; next = nextDue(next, rep); }
  const i = (+d.apr || 0) / 100 / (12 * PER_MONTH[rep]);
  return r2(i ? pay * (1 - (1 + i) ** -n) / i : pay * n);
}
// Day by day, on each debt's real payment dates. Every debt gets its payment; the extra amount (added on the 1st),
// plus payments freed by debts already gone, goes to one target at a time.
// Avalanche = highest interest first, snowball = smallest balance first. d.next = next payment date.
export function debtPlan(debts, extra = 0, method = 'avalanche', today) {
  const ds = debts.filter(d => d.now > 0).map(d => {
    const rep = PER_MONTH[d.repeat] ? d.repeat : 'monthly';
    let next = d.next || addDays(today, 1), n = 0; while (next < today && n++ < 400) next = nextDue(next, rep);
    return { id: d.id, name: d.name, apr: +d.apr || 0, bal: d.now, pay: +d.payment || 0, rep, next, paidOn: null, interest: 0 };
  });
  if (!ds.length) return { months: 0, days: 0, interest: 0, order: [], stuck: [], date: null };
  let interest = 0, pool = 0, n = 0, day = today;
  const open = () => ds.filter(d => d.bal > 0.005);
  for (; n <= 365 * 40 && open().length; n++) {
    day = addDays(today, n);
    if (n) for (const d of open()) { const i = d.bal * d.apr / 36500; d.bal += i; d.interest += i; interest += i; }
    if (n && day.endsWith('-01')) pool += +extra || 0;
    for (const d of ds) if (d.next === day) {
      d.next = nextDue(day, d.rep);
      if (d.bal > 0.005) { const p = Math.min(d.bal, d.pay); d.bal -= p; pool += d.pay - p; } else pool += d.pay;
    }
    if (pool > 0.005) for (const d of open().sort(method === 'snowball' ? (a, b) => a.bal - b.bal : (a, b) => b.apr - a.apr || a.bal - b.bal)) {
      const p = Math.min(d.bal, pool); d.bal -= p; pool -= p; if (pool <= 0.005) break;
    }
    for (const d of ds) if (d.bal <= 0.005 && !d.paidOn) { d.bal = 0; d.paidOn = day; }
  }
  const order = ds.slice().sort((a, b) => (a.paidOn || '9999').localeCompare(b.paidOn || '9999'))
    .map(d => ({ id: d.id, name: d.name, paidOn: d.paidOn, date: d.paidOn ? pd(d.paidOn) : null, interest: r2(d.interest) }));
  const stuck = ds.filter(d => !d.paidOn).map(d => d.name), last = stuck.length ? null : order.at(-1).paidOn;
  const days = last ? dayDiff(today, last) : null;
  return { days, months: days === null ? null : Math.round(days / 30.44), interest: r2(interest), order, stuck, date: last ? pd(last) : null, paidOn: last };
}

// ---------- money leaks ----------
const OVERLAP = [
  ['AI tools', /chatgpt|openai|claude|anthropic|grok|gemini|copilot|perplexity|midjourney/i],
  ['Streaming', /netflix|prime video|disney|crave|youtube|spotify|apple tv|paramount|apple music/i],
  ['Gaming', /xbox|game pass|playstation|nintendo|steam|pgsharp/i],
];
export function leaks({ txns, bills, today }) {
  const since = addDays(today, -90), recent = txns.filter(t => t.kind !== 'income' && t.date > since && t.date <= today && !isTransferish(t));
  const spend = recent.filter(t => !BILL_CATS.includes(t.category) && t.category !== 'Subscriptions' && t.category !== 'Savings');
  // Habits: the same place 6+ times in 90 days.
  const by = {};
  for (const t of spend) { if (isGeneric(t) || /Groceries|Health|Transport|Kids|Housing/.test(t.category)) continue; const k = payeeKey(t.note); if (!k) continue; const g = by[k] ||= { name: t.note, n: 0, total: 0, category: t.category }; g.n++; g.total += +t.amount || 0; }
  const habits = Object.values(by).filter(g => g.n >= 6).map(g => ({ ...g, total: r2(g.total), perMonth: r2(g.total / 3), perYear: r2(g.total / 3 * 12), timesPerMonth: Math.round(g.n / 3) }))
    .sort((a, b) => b.perYear - a.perYear).slice(0, 6);
  // Overlapping subscriptions.
  const subs = bills.filter(b => b.type === 'subscription' && !b.paidOn);
  const overlaps = OVERLAP.map(([group, re]) => { const xs = subs.filter(b => re.test(b.name)); return { group, items: xs.map(b => ({ name: b.name, perMonth: r2((+b.amount || 0) * (PER_MONTH[b.repeat] ?? 1)) })) }; })
    .filter(o => o.items.length >= 2).map(o => ({ ...o, perMonth: r2(o.items.reduce((a, x) => a + x.perMonth, 0)) }));
  const subsTotal = r2(subs.reduce((a, b) => a + (+b.amount || 0) * (PER_MONTH[b.repeat] ?? 1), 0));
  // Fees and interest charges.
  const feeTx = recent.filter(t => /\bfee\b|fees|nsf|overdraft|interest charge|service charge|atm/i.test(t.note || ''));
  const fees = { n: feeTx.length, total: r2(feeTx.reduce((a, t) => a + (+t.amount || 0), 0)) };
  // Categories up a lot: last 30 days vs the 60 before.
  const cat = (a, b) => { const o = {}; for (const t of spend) if (t.date > a && t.date <= b) o[t.category] = (o[t.category] || 0) + (+t.amount || 0); return o; };
  const now = cat(addDays(today, -30), today), before = cat(addDays(today, -90), addDays(today, -30));
  const rising = Object.entries(now).map(([c, v]) => ({ category: c, now: r2(v), usual: r2((before[c] || 0) / 2) }))
    .filter(x => x.usual > 0 && x.now - x.usual >= 50 && x.now >= x.usual * 1.25 && x.category !== 'Other').sort((a, b) => (b.now - b.usual) - (a.now - a.usual)).slice(0, 3);
  const generic = spend.filter(isGeneric), unnamed = { n: generic.length, total: r2(generic.reduce((a, t) => a + (+t.amount || 0), 0)) };
  return { habits, overlaps, subsTotal, subsCount: subs.length, fees, rising, unnamed };
}

// ---------- weekly check-in ----------
// The last 7 days (today included) against the usual week from up to 8 weeks before.
export function weekSummary({ txns, today }) {
  const from = addDays(today, -6), real = txns.filter(t => !isTransferish(t) && t.date && t.date <= today);
  const wk = real.filter(t => t.date >= from), sum = xs => r2(xs.reduce((a, t) => a + (+t.amount || 0), 0));
  const out = wk.filter(t => t.kind !== 'income'), cats = {};
  for (const t of out) cats[t.category || 'Other'] = (cats[t.category || 'Other'] || 0) + (+t.amount || 0);
  const first = real.reduce((m, t) => t.date < m ? t.date : m, today), weeks = Math.min(8, Math.floor(dayDiff(first, from) / 7));
  let usual = weeks >= 2 ? r2(sum(real.filter(t => t.kind !== 'income' && t.date >= addDays(from, -7 * weeks) && t.date < from)) / weeks) : null;
  if (!(usual > 0)) usual = null;
  return { from, in: sum(wk.filter(t => t.kind === 'income')), out: sum(out), usual,
    top: Object.entries(cats).map(([c, v]) => ({ category: c, total: r2(v) })).sort((a, b) => b.total - a.total).slice(0, 3),
    unnamed: out.filter(isGeneric).length };
}

// ---------- goals ----------
// How much per payday to reach a goal by its date, or when it's reached at a given amount per payday.
export function goalPace({ target, have, by, repeat = 'weekly', per = 0, today }) {
  const left = Math.max(0, r2((+target || 0) - (+have || 0))), step = { weekly: 7, biweekly: 14, monthly: 30.44 }[repeat] || 7;
  if (!left) return { left, done: true };
  const out = { left, done: false };
  if (by && by > today) { const n = Math.max(1, Math.floor(dayDiff(today, by) / step)); out.perPay = Math.ceil(left / n); out.pays = n; }
  if (per > 0) { const n = Math.ceil(left / per); out.at = addDays(today, Math.round(n * step)); out.paysAt = n; }
  return out;
}

// ---------- payday plan ----------
// Gives every paycheque a job. Each upcoming bill is split across the paydays left before it's due, so big ones
// (rent, yearly insurance, Christmas) are set aside a little at a time; bills due before the next payday are paid in full.
// paid: this paycheque's date; next: the payday after it. extras: [{ label, amount, due }] for planned spending.
export function paydayPlan({ amount, paid, next, repeat = 'weekly', bills = [], caps = [], goals = [], extras = [], today }) {
  const horizon = addDays(today, 366), days = [paid];
  for (let d = next, n = 0; d && d <= horizon && n < 80; n++, d = nextDue(d, PER_MONTH[repeat] ? repeat : 'weekly')) days.push(d);
  const items = [], left = new Map(caps.map(c => [c, c.left]));
  const add = (label, total, due, extra = {}) => {
    if (!(total > 0.5) || !due || due > horizon) return;
    const n = Math.max(1, days.filter(p => p <= due).length), share = n === 1 ? r2(total) : Math.ceil(total / n);
    items.push({ label, amount: share, total: r2(total), due, n, kind: n === 1 ? 'due' : 'save', ...extra });
  };
  for (const b of bills) {
    if (b.paidOn || !(+b.amount > 0) || !b.due) continue;
    const cap = caps.find(c => c.keys.includes(payeeKey(b.name)));
    const amt = cap ? Math.min(+b.amount, left.get(cap)) : +b.amount; if (cap) left.set(cap, r2(left.get(cap) - amt));
    add(b.name, amt, b.due < today ? today : b.due, { yearly: b.type === 'planned' || b.repeat === 'yearly', late: b.due < today, id: b.id, autopay: !!b.autopay });
  }
  for (const e of extras) add(e.label, +e.amount, e.due < today ? today : e.due, { yearly: true });
  for (const g of goals) if (+g.per > 0 && !g.done) items.push({ label: g.name, amount: r2(+g.per), kind: 'goal' });
  const order = { due: 0, save: 1, goal: 2 };
  items.sort((a, b) => order[a.kind] - order[b.kind] || (a.kind === 'due' ? a.due.localeCompare(b.due) : b.amount - a.amount));
  const total = r2(items.reduce((a, i) => a + i.amount, 0)), rest = r2(amount - total);
  const span = Math.max(1, dayDiff(paid > today ? paid : today, next || addDays(today, 7)));
  return { amount: r2(amount), paid, next, items, total, left: rest, perDay: r2(Math.max(0, rest) / span), days: span,
    due: r2(items.filter(i => i.kind === 'due').reduce((a, i) => a + i.amount, 0)),
    save: r2(items.filter(i => i.kind === 'save').reduce((a, i) => a + i.amount, 0)),
    goals: r2(items.filter(i => i.kind === 'goal').reduce((a, i) => a + i.amount, 0)) };
}

// ---------- tax folder ----------
export const TAX_TYPES = { medical: 'Medical', donation: 'Donations', childcare: 'Childcare', work: 'Work & union dues', other: 'Other tax receipts' };
const TAX_RE = [
  ['medical', /pharma|drug ?mart|shoppers drug|rexall|guardian|dental|dentist|denture|orthodont|optom|optic|eye ?care|vision|physio|chiro|massage therap|clinic|hospital|medical|hearing|lifelabs|naturopath|psycholog|counsel/i],
  ['donation', /donat|canadahelps|red cross|united way|salvation army|charit|food ?bank|sickkids|foundation|church|parish|mosque|temple|world vision|unicef/i],
  ['childcare', /daycare|day care|child ?care|montessori|nanny|babysit|day camp|summer camp|ymca|before ?school|after ?school/i],
  ['work', /union|local \d+|ua local|unifor|iam\b|snap-?on|mac tools|matco|safety boots|work boots|mark'?s work/i]
];
// Best guess at whether a transaction belongs in the tax folder (null = probably not).
export function taxGuess(t) {
  if (t.kind === 'income' || t.tax) return null;
  const s = `${t.note || ''} ${t.desc || ''}`;
  for (const [k, re] of TAX_RE) if (re.test(s)) return k;
  return t.category === 'Health' ? 'medical' : null;
}

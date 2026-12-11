// How to read our bank (pure, shared by the app and the AI tools): who pays us and how often, which deposits are
// pay vs government benefits vs our own money moving between accounts, and best guesses for unnamed card purchases.
import { addDays, dayDiff, pd, nextDue, PAY_RE } from './shared.js';

// Government of Canada / Ontario deposits: EI, Canada Child Benefit, GST/HST credit, Ontario Trillium, CPP, tax refund.
export const BENEFIT_RE = /^(canada|gov(ernment)? of canada|receiver general|service canada|cra|canada revenue|ei\b|employment ins|ccb|canada child|gst|hst|ontario trillium|province of ontario|ontario\b(?! ?\d))/i;
// "EGAR TOOL AND D - Direct deposit" -> { payer:'EGAR TOOL AND D', via:'deposit' }
export function payerOf(t) {
  const s = String(t.desc || t.note || '').replace(/\s+/g, ' ').trim();
  let m = s.match(/^(.*?)\s*-\s*direct deposit$/i); if (m && m[1]) return { payer: m[1].trim(), via: 'deposit' };
  m = s.match(/^(.*?)\s*-\s*interac e-?transfer/i); if (m && m[1]) return { payer: m[1].trim(), via: 'etransfer' };
  m = s.match(/^(?:interac e-?transfer®?\s*(?:received|from|in)?:?)\s*(.+)$/i); if (m && m[1]) return { payer: m[1].trim(), via: 'etransfer' };
  m = s.match(/^direct deposit (?:from )?(.+)$/i); if (m) return { payer: m[1].trim(), via: 'deposit' };
  return { payer: String(t.note || s || 'Deposit').trim(), via: '' };
}
export const payerKey = p => String(p || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
// Our own money moving in (an e-transfer from our own name, e.g. from another bank): not income.
export function isOwnMove(t, ownNames = []) {
  if (!ownNames.length) return false;
  const { payer, via } = payerOf(t); if (via !== 'etransfer') return false;
  const k = payerKey(payer); return ownNames.some(n => payerKey(n) === k);
}
const median = xs => { const a = xs.slice().sort((x, y) => x - y), n = a.length; return n ? (n % 2 ? a[(n - 1) / 2] : (a[n / 2 - 1] + a[n / 2]) / 2) : 0; };
const r2 = x => Math.round(x * 100) / 100;
const WD = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

// Regular deposits, grouped by payer (last 180 days). A stream needs 3+ deposits at a steady gap (weekly, every 2 weeks,
// monthly). Labels and owners the family set (home.incomeNames) win.
export function incomeStreams(txns, today, home = {}) {
  const since = addDays(today, -180), own = home.ownNames || [], names = home.incomeNames || {}, groups = {};
  for (const t of txns) {
    if (t.kind !== 'income' || t.pending || !t.date || t.date < since || t.date > today || !(+t.amount > 0)) continue;
    if (/Refunds|Interest/.test(t.category || '') || isOwnMove(t, own)) continue;
    const { payer, via } = payerOf(t); if (!via && t.category !== 'Paycheque' && !PAY_RE.test(payer)) continue;
    let k = payerKey(payer); if (PAY_RE.test(payer) || t.category === 'Paycheque') k = payerKey(payer.replace(/\s+and\s+d$/i, ' and d'));
    (groups[k] ||= { payer, via, list: [] }).list.push(t);
  }
  const out = [];
  for (const [k, g] of Object.entries(groups)) {
    // one deposit per day (a statement and the bank feed can both have it)
    const byDay = {}; for (const t of g.list) if (!byDay[t.date] || t.source === 'bank') byDay[t.date] = t;
    const list = Object.values(byDay).sort((a, b) => a.date.localeCompare(b.date));
    if (list.length < 3 && !names[k]) continue;
    const gaps = list.slice(1).map((t, i) => dayDiff(list[i].date, t.date)), gap = median(gaps);
    const repeat = gap >= 5 && gap <= 9 ? 'weekly' : gap >= 12 && gap <= 16 ? 'biweekly' : gap >= 26 && gap <= 35 ? 'monthly' : null;
    if (!repeat && !names[k]) continue;
    const set = names[k] || {}, last = list.at(-1), amounts = list.slice(-6).map(t => +t.amount);
    const benefit = BENEFIT_RE.test(g.payer), pay = PAY_RE.test(g.payer) || list.some(t => t.category === 'Paycheque');
    const kind = set.kind || (benefit ? 'benefit' : pay ? 'pay' : g.via === 'deposit' ? 'maybe-pay' : 'regular');
    // usual weekday it lands: the live bank feed's dates (statements can show it a day earlier)
    const fromBank = list.slice(-8).filter(t => t.source === 'bank'), wd = {}; for (const t of (fromBank.length >= 2 ? fromBank : list.slice(-8))) wd[pd(t.date).getDay()] = (wd[pd(t.date).getDay()] || 0) + 1;
    const day = +Object.entries(wd).sort((a, b) => b[1] - a[1])[0][0];
    const step = repeat || 'monthly';
    let next = nextDue(last.date, step), n = 0; while (next <= today && n++ < 30) next = nextDue(next, step);
    // expected deposits that never came (only after the first one, and allowing 3 days late)
    const missed = []; if (repeat) for (let d = nextDue(list[0].date, repeat), i = 0; d < addDays(today, -3) && i < 60; d = nextDue(d, repeat), i++)
      if (!list.some(t => Math.abs(dayDiff(t.date, d)) <= 3)) missed.push(d);
    out.push({ key: k, payer: g.payer, label: set.label || g.payer, who: set.who || '', kind, repeat: repeat || 'irregular', weekday: WD[day],
      typical: r2(median(amounts)), low: r2(Math.min(...amounts)), high: r2(Math.max(...amounts)), last: { date: last.date, amount: +last.amount },
      next, count: list.length, perMonth: r2(median(amounts) * ({ weekly: 52 / 12, biweekly: 26 / 12, monthly: 1 }[repeat] || 0)),
      recent: list.slice(-8).reverse().map(t => ({ date: t.date, amount: +t.amount })), missed: missed.slice(-3), account: last.account || '' });
  }
  const rank = { pay: 0, 'maybe-pay': 1, benefit: 2, regular: 3 };
  return out.sort((a, b) => (rank[a.kind] ?? 9) - (rank[b.kind] ?? 9) || b.perMonth - a.perMonth);
}

// Senders of e-transfers in whose name matches one of us (first name), not yet confirmed: "is this you?"
export function ownNameSuggestions(txns, firstNames = [], home = {}) {
  const known = new Set([...(home.ownNames || []), ...(home.notOwn || [])].map(payerKey)), seen = {};
  const fn = firstNames.map(n => String(n || '').toLowerCase().split(/\s+/)[0]).filter(n => n.length > 1);
  for (const t of txns) {
    if (t.kind !== 'income') continue;
    const { payer, via } = payerOf(t); if (via !== 'etransfer') continue;
    const k = payerKey(payer); if (known.has(k) || !fn.includes(k.split(' ')[0]) || k.split(' ').length < 2) continue;
    (seen[k] ||= { payer, n: 0, total: 0 }); seen[k].n++; seen[k].total = r2(seen[k].total + +t.amount);
  }
  return Object.values(seen).sort((a, b) => b.total - a.total);
}

// Card purchases the bank sent without a store name: guess the store from what that exact amount usually was on
// statements (e.g. $2.25 has always been Tim Hortons). Only a guess when one store explains 70%+ of 3+ matches.
export function unnamedGuesses(txns) {
  const named = {}, out = {};
  for (const t of txns) if (t.kind !== 'income' && !t.generic && t.source === 'statement' && +t.amount > 0 && +t.amount < 200) {
    const a = (+t.amount).toFixed(2); (named[a] ||= {}); named[a][t.note] = (named[a][t.note] || { n: 0, category: t.category }); named[a][t.note].n++;
  }
  for (const t of txns) if (t.generic && t.kind !== 'income') {
    const m = named[(+t.amount).toFixed(2)]; if (!m) continue;
    const tot = Object.values(m).reduce((a, x) => a + x.n, 0), [note, best] = Object.entries(m).sort((a, b) => b[1].n - a[1].n)[0];
    if (tot >= 3 && best.n / tot >= 0.7) out[t.id] = { note, category: best.category, n: best.n };
  }
  return out;
}

// Shared by the app and the bank-sync server, so both sort transactions the same way.
export const CATS = ['Groceries','Housing','Utilities','Transport','Dining','Kids','Health','Entertainment','Shopping','Subscriptions','Insurance','Debt & loans','Savings','Income','Other'];
export const INC_CATS = ['Paycheque','Government benefits','Side income','Gifts & other income','Refunds','Interest'];
export const ALL_CATS = [...CATS, ...INC_CATS];
export const pad = n => String(n).padStart(2,'0');
export const ymd = d => `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;
export const pd = s => { const [y,m,d] = String(s).split('-').map(Number); return new Date(y,(m||1)-1,d||1); };
export const today = () => ymd(new Date());
export const addDays = (s,n) => { const d = pd(s); d.setDate(d.getDate()+n); return ymd(d); };
export const addMonths = (s,n) => { const d = pd(s), day = d.getDate(); d.setDate(1); d.setMonth(d.getMonth()+n); d.setDate(Math.min(day,new Date(d.getFullYear(),d.getMonth()+1,0).getDate())); return ymd(d); };
export const nextDue = (s,r) => r==='weekly'?addDays(s,7):r==='biweekly'?addDays(s,14):r==='daily'?addDays(s,1):r==='yearly'?addMonths(s,12):r==='monthly'?addMonths(s,1):s;
export const dayDiff = (a,b) => Math.round((pd(b)-pd(a))/864e5);

// Wealthsimple statement type codes that move money between your own accounts.
export const WS_TRANSFER = /^(TRFIN|TRFOUT|TRFINTF|TRFOUTTF|EFT)$/;
export const cleanDesc = s => String(s).replace(/\s+#?\d{3,}.*$/, '').replace(/\s+(ON|QC|BC|AB|MB|SK|NS|NB|NL|PE)$/i, '').replace(/\s{2,}/g, ' ').trim().toLowerCase();

// Built-in sorting rules. Order matters: first match wins.
export const RULES_TABLE = [
  ['Subscriptions', /netflix|spotify|youtube|disney|crave|prime video|amazon prime|onedrive|google one|icloud|apple\.com\/bill|snapchat|xbox game pa|game ?pass|playstation plus|nintendo|patreon|audible|chatgpt|openai|claude|anthropic|grok|adobe|dropbox|paramount|apple music|google \*services|cloudflare|massive\.com|ovulation|pgsharp/, 'subscription'],
  ['Debt & loans', /\bfcu\b|easyfinancial|mdg finance|icash|borrowell|american express|amex|visa|mastercard card|capital one|fairstone|money ?mart|cash money|flexiti|affirm|paybright|klarna|\bloan\b|line of credit|lendful|spring financial/, 'bill'],
  ['Insurance', /insurance|economical ins|\bins\.|intact|aviva|desjardins|belair|sonnet|square one|assurance/, 'bill'],
  ['Utilities', /bell mobility|bell canada|rogers(?! ce)|telus|fido|koodo|virgin plus|virgin mobile|freedom mobile|public mobile|chatr|lucky mobile|hydro|enova|enbridge|alectra|westario|kitchener utilities|\(city\) util|reliance|water heater|power corp|power colle/, 'bill'],
  ['Housing', /landlord|\brent\b|mortgage|property tax|condo fee/, 'bill'],
  ['Groceries', /walmart|wal-mart|no ?frills|food basics|freshco|loblaw|sobeys|\bmetro\b|zehrs|fortinos|costco|superstore|farm boy|giant tiger|foodland|longo|t&t|national pasta|bulk barn|m&m food|valu-?mart|independent grocer|dollar tree/],
  ['Dining', /tim hortons|mcdonald|starbucks|subway|a&w|wendy|burger king|pizza|kfc|taco bell|popeyes|harvey|swiss chalet|kelseys|chuck's roadhouse|skipthedishes|skip the dishes|uber ?eats|doordash|dairy queen|booster juice|krispy kreme|chick-fil-a|firehouse subs|baskin|creamer|\bcone\b|ice cream|take-out|halibut house|simply south|restaurant|cafe|coffee|kitchen\b|tbj concessions|shawarma|sushi|bakery|donut/],
  ['Transport', /petro-?canada|esso|shell|pioneer|ultramar|husky|mobil|circle k|gas|energy station|\benergy\b|wrhn@|air-serv|parking|parkedin|\bpark\b|presto|metrolinx|go transit|407|mr lube|car wash|auto service|k-tuned|princess auto|\buber\b|lyft|serviceontario|ontario service/],
  ['Health', /hospital|health network|pharmacy|shoppers drug|\bshoppers\b(?! stop)|rexall|dental|dentist|clinic|optical|physio|obgyn|\bdr\b|medical|chiro|massage/],
  ['Kids', /school|catholic dist|daycare|children|toys|carter|pegasus|birth\/other|buddyleague/],
  ['Entertainment', /cineplex|steam|ticketmaster|eventbrite|zoo|wonderland|conserva|jays shop|xsolla|pokemon|kingshot|google \*|xbox|playstation|bowling|arcade|cannabis|canna|vape|vapour|cigar|highlife/],
  ['Shopping', /amazon|amzn|dollarama|canadian tire|home depot|best buy|winners|marshalls|temu|shein|ikea|staples|ebay|aliexpress|party ?city|pet valu|tip top|apple\.com|future tech|nails|great clips|laundr|variety|convenie|7-eleven|store/],
];
// Category for a spending description (lower-case), plus whether it looks like a bill or subscription.
export function ruleCategory(s){
  for (const [c, re, rec] of RULES_TABLE) if (re.test(s)) return { category:c, recurring:rec || 'none' };
  return { category:'Other', recurring:'none' };
}
export const titleCase = s => s.replace(/(^|[\s(\-\/&.*])([a-z])/g, (m, b, c) => b + c.toUpperCase());
export function ruleClassify(groups){
  const map = {};
  for (const g of groups){
    const d = cleanDesc(g.sample).replace(/^(pre-authorized debit to|online bill payment for|interac e-transfer® (out to|out:|out|received from|received)|direct deposit from|google \*|google\*|sq \*|hcm\*|wc\*|sp\+aff\*)\s*/,'').replace(/[,:].*$/,'').trim();
    const name = titleCase(d || g.sample.toLowerCase()).slice(0,60);
    const t = String(g.type).toUpperCase(), s = String(g.sample).toLowerCase();
    let category = 'Other', recurring = 'none', transfer = WS_TRANSFER.test(t);
    if (g.kind === 'income'){
      category = t==='INT' ? 'Interest' : (t==='SPEND_REFUND' || t==='CASHBACK' || /refund|reimburse/.test(s)) ? 'Refunds'
        : t==='AFT_IN' && !/health|insurance|assure|canada|cra|gst|ccb|benefit/.test(s) ? 'Paycheque' : /canada|cra|gst|ccb|benefit|ontario trillium/.test(s) && !/health|insurance|assure/.test(s) ? 'Government benefits' : 'Gifts & other income';
      if (t==='E_TRFIN' && /tangerine|td bank|rbc|scotia|cibc|bmo/.test(s)) transfer = true;
    } else {
      ({ category, recurring } = ruleCategory(s));
      if (t==='E_TRFOUT' && /out to (tangerine|td bank|rbc|scotia|cibc|bmo)$/.test(cleanDesc(s))) transfer = true;
    }
    map[g.key] = { key:g.key, name, category, transfer, recurring, repeat:'monthly' };
  }
  return map;
}

// One clear name per payee, so "Openai *Chatgpt" and "Openai* Chatgpt" (or four spellings of rent) become one bill.
export const CANON = [
  [/egar tool/, 'Egar Tool & Die'],
  [/chatgpt|openai/, 'ChatGPT'], [/claude/, 'Claude'], [/^anthropic$/, 'Anthropic API'], [/grok/, 'Grok'],
  [/landlord|rent pay|e-transfer.*\brent\b/, 'Rent'], [/borrowell/, 'Borrowell rent advance'],
  [/\bfcu\b/, 'Car payment (FCU)'], [/mdg finance/, 'MDG Finance loan'], [/easyfinancial/, 'easyfinancial loan'], [/icash/, 'iCash loan'],
  [/american express|\bamex\b/, 'Amex card payment'], [/visa - toronto|td visa/, 'TD Visa payment'],
  [/economical/, 'Economical Insurance'], [/bell mobility/, 'Bell Mobility'], [/virgin plus/, 'Virgin Plus'], [/enova/, 'Enova Power (hydro)'], [/kitchener.*util/, 'Kitchener Utilities'],
  [/youtube/, 'YouTube Premium'], [/google one/, 'Google One'], [/xbox game pa|game pass/, 'Xbox Game Pass'], [/prime video/, 'Prime Video'], [/onedrive/, 'Microsoft OneDrive'],
  [/snapchat/, 'Snapchat+'], [/netflix/, 'Netflix'], [/spotify/, 'Spotify'], [/disney/, 'Disney+'], [/crave/, 'Crave'], [/pgsharp/, 'PGSharp'], [/massive\.com/, 'Massive.com data API'], [/cloudflare/, 'Cloudflare'],
];
export const canonName = s => { const d = String(s||'').toLowerCase(); for (const [re, n] of CANON) if (re.test(d)) return n; return null; };
export const payeeKey = s => (canonName(s) || String(s||'')).toLowerCase().replace(/[^a-z]+/g, '');
// Deposits that are job pay, whatever the bank calls them.
export const PAY_RE = /egar tool|payroll|pay ?roll|salary|wages|\bpay ?cheque|\bpaycheck/i;
export const BILL_CATS = ['Housing','Insurance','Debt & loans','Utilities'];

// ---------- Quick-add without AI ----------
// Understands short notes like "spent $42 groceries", "rent $1800 due the 1st", "dentist Thu 3pm",
// "milk and eggs", "out of coffee", "got paid $1500", "todo call the bank". Returns [{ coll, data }] or [].
const WD = ['sunday','monday','tuesday','wednesday','thursday','friday','saturday'];
const MON = ['january','february','march','april','may','june','july','august','september','october','november','december'];
const wdRe = '(sun|mon|tues?|wed(?:nes)?|thu(?:rs?)?|fri|sat(?:ur)?)(?:day)?';
const monRe = '(jan|feb|mar|apr|may|jun|jul|aug|sept?|oct|nov|dec)[a-z]*\\.?';
function takeWhen(s, now, past = false){
  let date = null, time = null; const base = ymd(now);
  const cut = re => { const m = s.match(re); if (m) s = (s.slice(0, m.index) + ' ' + s.slice(m.index + m[0].length)).replace(/\s+/g,' ').trim(); return m; };
  let m;
  if ((m = cut(/\b(?:at\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)/i))){ let h = +m[1] % 12; if (/p/i.test(m[3])) h += 12; time = `${pad(h)}:${m[2]||'00'}`; }
  else if ((m = cut(/\b(?:at\s+)?([01]?\d|2[0-3]):([0-5]\d)\b/))) time = `${pad(+m[1])}:${m[2]}`;
  else if ((m = cut(/\bat\s+(noon|midnight)\b/i))) time = m[1].toLowerCase()==='noon' ? '12:00' : '00:00';
  else if ((m = cut(/\bat\s+(\d{1,2})\b(?!\s*(?:\$|dollars?))/i))){ let h = +m[1]; if (h >= 1 && h <= 7) h += 12; time = `${pad(h)}:00`; }
  if ((m = cut(/\b(today|tonight)\b/i))){ date = base; if (!time && /night/i.test(m[1])) time = '19:00'; }
  else if ((m = cut(/\btomorrow\b/i))) date = addDays(base, 1);
  else if ((m = cut(/\byesterday\b/i))) date = addDays(base, -1);
  else if ((m = cut(new RegExp(`\\b(?:on\\s+|this\\s+|next\\s+)?${wdRe}\\b`, 'i')))){
    const want = WD.findIndex(d => d.startsWith(m[1].toLowerCase().slice(0,3)));
    date = past ? addDays(base, -((now.getDay() - want + 7) % 7 || 7)) : addDays(base, (want - now.getDay() + 7) % 7 || 7);
  }
  else if ((m = cut(new RegExp(`\\b(?:on\\s+)?${monRe}\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b`, 'i'))) || (m = cut(new RegExp(`\\b(?:on\\s+)?(?:the\\s+)?(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?${monRe}`, 'i')))){
    const word = isNaN(+m[1]) ? m[1] : m[2], day = isNaN(+m[1]) ? +m[2] : +m[1];
    const mi = MON.findIndex(x => x.startsWith(word.toLowerCase().slice(0,3)));
    let d = new Date(now.getFullYear(), mi, day); if (!past && ymd(d) < base) d = new Date(now.getFullYear()+1, mi, day); if (past && ymd(d) > base) d = new Date(now.getFullYear()-1, mi, day); date = ymd(d);
  }
  else if ((m = cut(/\b(?:on\s+)?the\s+(\d{1,2})(?:st|nd|rd|th)\b/i)) || (m = cut(/\bon\s+(\d{1,2})(?:st|nd|rd|th)\b/i))){
    const day = +m[1]; let d = new Date(now.getFullYear(), now.getMonth(), day); if (!past && ymd(d) < base) d = new Date(now.getFullYear(), now.getMonth()+1, day); if (past && ymd(d) > base) d = new Date(now.getFullYear(), now.getMonth()-1, day); date = ymd(d);
  }
  return { rest:s, date, time };
}
function takeAmount(s, bareOk){
  let m = s.match(/(?:\$\s?(\d[\d,]*(?:\.\d{1,2})?))|(?:\b(\d[\d,]*(?:\.\d{1,2})?)\s*(?:\$|dollars?|bucks)\b)/i);
  if (!m && bareOk) m = s.match(/\b(\d[\d,]*(?:\.\d{1,2})?)\b/);
  if (!m) return null;
  const v = parseFloat(String(m[1] || m[2]).replace(/,/g, ''));
  if (!(v > 0) || v > 1e6) return null;
  return { value:Math.round(v*100)/100, rest:(s.slice(0, m.index) + ' ' + s.slice(m.index + m[0].length)).replace(/\s+/g,' ').trim() };
}
const tidy = s => s.replace(/^(?:i\s+|we\s+)?(?:spent|paid|bought|got|for|on|at|a|an|the)\s+/i, '').replace(/\s+(?:for|on|at)$/i, '').replace(/^[\s,.:;-]+|[\s,.:;-]+$/g, '').trim();
const cap1 = s => s ? s[0].toUpperCase() + s.slice(1) : s;
const nameCase = s => !s || /[A-Z]/.test(s) ? cap1(s) : titleCase(s.toLowerCase()).replace(/ (And|Of|At|From|To|The|For|With|A|An) /g, w => w.toLowerCase());
const QUICK_CATS = [['Groceries', /grocer|food basics|no ?frills|walmart|costco|sobeys|freshco|zehrs|metro\b/], ['Transport', /\bgas\b|fuel|uber|taxi|parking|bus|go train|presto|oil change|car wash/],
  ['Dining', /lunch|dinner|breakfast|coffee|takeout|take-out|pizza|restaurant|tim(mies| hortons)|mcdonald|starbucks/], ['Kids', /kids?|daycare|school|diapers|toys/], ['Shopping', /\bshoes?\b|sneakers|boots|clothes|clothing|shirt|pants|jeans|jacket|dress\b/],
  ['Health', /pharmacy|medicine|doctor|dentist|vitamins|prescription/], ['Entertainment', /movie|game|concert|netflix|vape|cannabis/], ['Housing', /\brent\b|mortgage/], ['Debt & loans', /car payment|loan|credit card|visa|amex|mastercard/], ['Insurance', /insurance/], ['Utilities', /hydro|phone bill|internet|water bill|electric/]];
export function parseQuick(input, now = new Date()){
  let s = String(input||'').trim().replace(/\s+/g, ' '); if (!s) return [];
  const low = s.toLowerCase();
  // To-dos
  let m = s.match(/^(?:to-?do|todo|remind me to|remember to|need to|don'?t forget to)\s*:?\s+(.+)/i);
  if (m){ const w = takeWhen(m[1], now); return [{ coll:'tasks', data:{ title:cap1(tidy(w.rest) || w.rest), who:'both', due:w.date || '', repeat:'none' } }]; }
  // Groceries: "out of milk", "need eggs", "buy bread and butter", "milk, eggs and bread"
  m = s.match(/^(?:we(?:'re| are)?\s+)?(?:out of|need|buy|get|pick up|running low on|low on|almost out of)\s+(.+)/i);
  const listLike = !/\d/.test(s) && /^[a-z' -]+(?:(?:,\s*|\s+(?:and|&)\s+)[a-z' -]+)+$/i.test(s) && s.split(/,|\band\b|&/).every(x => x.trim().split(' ').length <= 3);
  if ((m && !/\$|\d{2,}/.test(m[1])) || listLike){
    const lowFlag = !!m && /out of|low on/i.test(m[0]);
    return (m ? m[1] : s).split(/,\s*|\s+(?:and|&)\s+/).map(x => tidy(x.replace(/^(some|more)\s+/i,''))).filter(Boolean).slice(0, 20)
      .map(name => ({ coll:'items', data:{ name:cap1(name), qty:0, low:1, location:'Pantry', onList:true, out:lowFlag } }));
  }
  const w = takeWhen(s, now), wp = takeWhen(s, now, true);
  const moneyWord = /\b(spent|spend|paid|pay|bought|cost|bill|due|owe|got paid|received|income|refund|paycheque|paycheck|deposit)\b/i.test(low);
  const amt = takeAmount(w.rest, moneyWord);
  if (amt){
    const rest = amt.rest;
    // Money in
    if (/\b(got paid|paid me|received|income|refund|paycheque|paycheck|deposit|e-?transfer from|sold)\b/i.test(low)){
      const category = /refund|return/i.test(low) ? 'Refunds' : /paycheque|paycheck|got paid|salary|wages/i.test(low) ? 'Paycheque' : /sold|side|cash job|kijiji|marketplace/i.test(low) ? 'Side income' : 'Gifts & other income';
      return [{ coll:'txns', data:{ kind:'income', amount:amt.value, category, note:nameCase(tidy(rest.replace(/\b(got paid|paid me|received|income|deposit)\b/ig, '')) || category), date:wp.date || ymd(now) } }];
    }
    // Bills: "rent $1800 due the 1st", "netflix $17 monthly", "phone bill $90 every month"
    if (/\b(due|bill|monthly|every (?:month|week|2 weeks|two weeks|other week)|biweekly|weekly|yearly|annually|subscription)\b/i.test(low)){
      const repeat = /every (?:2|two|other) weeks?|biweekly|bi-weekly/i.test(low) ? 'biweekly' : /weekly|every week/i.test(low) ? 'weekly' : /yearly|annual|every year/i.test(low) ? 'yearly' : /\bonce\b|one-?time/i.test(low) ? 'none' : 'monthly';
      const name = nameCase(tidy(rest.replace(/\b(due|bill|monthly|every (?:month|week|2 weeks|two weeks|other week|year)|biweekly|bi-weekly|weekly|yearly|annually|subscription|is|on|of|my|our)\b/ig, ' ').replace(/\s+/g,' '))) || 'Bill';
      const sub = ruleCategory(name.toLowerCase()).category === 'Subscriptions' || /subscription/i.test(low);
      return [{ coll:'bills', data:{ name:canonName(name) || name, type:sub ? 'subscription' : 'bill', amount:amt.value, due:w.date || ymd(now), repeat, category:sub ? 'Subscriptions' : ((QUICK_CATS.find(([, re]) => re.test(name.toLowerCase())) || [])[0] || ruleCategory(name.toLowerCase()).category), autopay:false } }];
    }
    // Spending
    const note = nameCase(tidy(rest)) || 'Purchase', l = note.toLowerCase();
    let category = (QUICK_CATS.find(([, re]) => re.test(l)) || [])[0] || ruleCategory(l).category;
    return [{ coll:'txns', data:{ kind:'expense', amount:amt.value, category, note:canonName(note) || note, date:wp.date || ymd(now) } }];
  }
  // Plans: anything with a day or time
  if (w.date || w.time){ const title = cap1(tidy(w.rest)) || 'Plan'; return [{ coll:'events', data:{ title, date:w.date || ymd(now), time:w.time || '', who:'both', repeat:'none', notes:'' } }]; }
  return [];
}

// The bill a posted payment pays, or null. A named payment matches on name, amount (within 3% or $1) and a due date
// within 12 days. A bank row with no shop name ("Card purchase") can't match on name, so it matches only on the exact
// amount, within 5 days of the due date, and only when exactly one open bill has that amount.
export function billForPayment(bills, p){
  const amt = +p.amount || 0, note = String(p.note || '').toLowerCase();
  const open = (bills || []).filter(b => !b.paidOn && !b.paused && b.due);
  const named = open.find(b => Math.abs((+b.amount||0) - amt) <= Math.max(1, amt*0.03) && Math.abs(dayDiff(p.date, b.due)) <= 12
    && (payeeKey(b.name) === payeeKey(p.note) || String(b.name).toLowerCase().split(/\s+/).some(w => w.length > 2 && note.includes(w))));
  if (named || !p.generic) return named || null;
  const exact = open.filter(b => Math.abs((+b.amount||0) - amt) < 0.015 && Math.abs(dayDiff(p.date, b.due)) <= 5);
  return exact.length === 1 ? exact[0] : null;
}

// ---------- named records vs. the bank's unnamed rows ----------
// Wealthsimple's card feed (through Plaid) sends every card purchase as "Prepaid Card": no store name, and a refund
// comes through as a purchase of the same amount. A named record of the same money (a bank alert, a statement row)
// fixes the bank row: it gets the name and category, and a refund booked as a purchase becomes money back.
export const isRefundText = s => /\b(refund(ed)?|return(ed)?|reversal|reversed|credited back|money back)\b/i.test(String(s || ''));
// r (a named record: {amount, kind, refund}) is the same money as bank row t.
export const sameMoney = (r, t) => Math.abs((+t.amount||0) - (+r.amount||0)) < 0.005
  && (t.kind === r.kind || (r.kind === 'income' && !!r.refund && t.kind === 'expense' && !!t.generic));
// The fields to write on bank row t from named record r ({note, category, kind}).
// Not posted yet: a bank-app alert or the bank's own pending record. Shown, but kept out of the month's totals.
// Bank alerts caught on the phone are the record now (the bank link is gone), so they count; only the old
// bank feed's pending rows wait.
export const isPendingTx = t => t.source === 'bank' && !!t.pending;
// The bank feed's label when it had no store name (kept even after someone picked a category by hand).
export const isGenericNote = s => /^\s*card purchase\s*$/i.test(String(s || ''));
export function twinFix(t, r, opt = {}){
  const p = {};
  // a statement (Wealthsimple is the master) also sets the date the bank feed got wrong
  if (opt.date && /^\d{4}-\d{2}-\d{2}$/.test(r.date || '') && t.date !== r.date){ p.date = r.date; p.dateFixed = true; }
  if (r.note && (t.generic || !t.note || isGenericNote(t.note)) && !isGenericNote(r.note)){ p.note = r.note; p.generic = false; }
  if (r.kind && t.kind !== r.kind){ p.kind = r.kind; p.category = 'Refunds'; p.refund = true; }
  else if (r.category && r.category !== 'Other' && (t.generic || t.category === 'Other')) p.category = r.category;
  if (Object.keys(p).length) p.edited = true; // the next bank sync keeps it
  return p;
}
// Pairs of rows that are your own money moving between two connected accounts (same amount out and in, within
// 2 days). Both legs must look like a transfer: an Interac e-Transfer is money to or from a person, and a bill or
// a purchase that happens to match a top-up is still spending.
const moveLeg = x => !/e-?transfer/i.test(`${x.name||''} ${x.original_description||''}`)
  && (/\btransfer/i.test(x.name || '') || /^TRANSFER_(IN|OUT)$/.test(x.personal_finance_category?.primary || ''));
export function ownTransferPairs(all){
  const pair = new Set();
  for (const t of all) if (t.amount > 0 && !pair.has(t.transaction_id) && moveLeg(t)){
    const o = all.find(u => u.amount === -t.amount && u.account_id !== t.account_id && !pair.has(u.transaction_id) && Math.abs(dayDiff(u.date, t.date)) <= 2 && moveLeg(u));
    if (o){ pair.add(t.transaction_id); pair.add(o.transaction_id); }
  }
  return pair;
}
// Accounts that statements show but the live bank connection doesn't read (their payments never arrive by themselves).
// "Wealthsimple Home" vs connected "Wallet ••3378": the account's own word must appear in a connected account's name.
export function unlinkedAccounts(statementAccounts, bankAccounts){
  const linked = (bankAccounts || []).map(a => String(a).toLowerCase());
  const word = a => String(a).toLowerCase().replace(/wealthsimple|account|statement|[^a-z ]/g, ' ').trim().split(/\s+/).filter(w => w.length > 2);
  return [...new Set((statementAccounts || []).filter(a => { const ws = word(a); return ws.length && !ws.some(w => linked.some(l => l.includes(w))); }))];
}

// ---------- Ask AI: the household operation feed (phone only) ----------
// Every string from the feed is cleaned again here before the model sees it: long numbers keep only their last 4,
// and anything that looks like a password, code, key or token is hidden. ISO dates stay.
export function redactOps(s){
  s = String(s ?? '');
  s = s.replace(/\b(password|passcode|token|secret|api[_ -]?key|pin|code)\b\s*[:=]\s*\S+/gi, '$1: [hidden]');
  s = s.replace(/\b(?:sk|pk|ghp|gho|github_pat|xox[bp]|AIza)[A-Za-z0-9_-]{12,}/g, '[hidden]');
  s = s.replace(/\d{4}-\d\d-\d\d/g, d => d.replace(/-/g, '‑'));
  s = s.replace(/\b\d[\d -]{5,}\d\b/g, g => { const dg = g.replace(/\D/g, ''); return dg.length >= 7 ? '••' + dg.slice(-4) : g; });
  return s.replace(/‑/g, '-');
}
export const OPS_SECTIONS = ['overview', 'tev3', 'worker', 'pc', 'business', 'routines', 'money_check'];
// One section of the feed as compact text for the model (overview = a short line per area).
export function opsSection(feed, section = 'overview'){
  if (!feed || typeof feed !== 'object') return 'No operation feed.';
  const j = v => redactOps(typeof v === 'string' ? v : JSON.stringify(v));
  const head = `Feed built ${redactOps(feed.built_at || '?')}. ${redactOps(feed.rules || '')}`;
  if (section === 'money_check' && feed.money_check?.verdict){ const { report, ...mc } = feed.money_check; return `${head}\n${j(mc)}`.slice(0, 6000); }
  if (section !== 'overview') return `${head}\n${j(feed[section] ?? 'Nothing in this section.')}`.slice(0, 6000);
  const t = feed.tev3 || {}, pc = feed.pc || [], mc = feed.money_check || {};
  const open = pc.filter(x => !/^DONE|WITHDRAWN/i.test(String(x.status || '')));
  const firstLine = s => String(s || '').split('\n').find(l => l.trim()) || '';
  return [head,
    `TEV3 (paper only): last run ${j((t.last_runs || []).slice(-1)[0] || 'none')}`,
    `Phone worker open items: ${j(firstLine((feed.worker || {}).open_items) || 'none')}`,
    `PC requests: ${pc.length} total, ${open.length} not done${open.length ? ': ' + j(open.map(x => `${x.id} (${x.status})`).join('; ')) : ''}`,
    `Business: ${j(firstLine((feed.business || {}).backlog) || 'no backlog')}`,
    `Money check (Wealthsimple is the master): ${mc.checked_at ? `${j(mc.verdict || 'see money_check')} (last run ${j(mc.checked_at)})` : 'never run'}`].join('\n').slice(0, 6000);
}
// Requests to the phone worker never carry money, trade or secret actions (the phone refuses them again).
export const OPS_BLOCK = /\b(buy|sell|trade|trades|order|transfer|e-?transfer|send money|pay|payment|withdraw|deposit|short|options?|crypto|password|passcode|pin|2fa|code|token|api key|account number|go live|mode: live)\b/i;
export const opsRequestBlocked = t => OPS_BLOCK.test(String(t || ''));

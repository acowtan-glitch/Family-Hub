// Shared by the app and the bank-sync server, so both sort transactions the same way.
export const CATS = ['Groceries','Housing','Utilities','Transport','Dining','Kids','Health','Entertainment','Shopping','Subscriptions','Insurance','Debt & loans','Savings','Income','Other'];
export const INC_CATS = ['Paycheque','Side income','Gifts & other income','Refunds','Interest'];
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
  ['Transport', /petro-?canada|esso|shell|pioneer|ultramar|husky|mobil|circle k|gas|energy station|air-serv|parking|parkedin|\bpark\b|presto|metrolinx|go transit|407|mr lube|car wash|auto service|k-tuned|princess auto|\buber\b|lyft|serviceontario|ontario service/],
  ['Health', /hospital|health network|pharmacy|shoppers drug|rexall|dental|dentist|clinic|optical|physio|obgyn|\bdr\b|medical|chiro|massage/],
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
        : t==='AFT_IN' && !/health|insurance|assure|canada|cra|gst|ccb|benefit/.test(s) ? 'Paycheque' : 'Gifts & other income';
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
export const BILL_CATS = ['Housing','Insurance','Debt & loans','Utilities'];

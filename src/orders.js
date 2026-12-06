// Grocery orders: reads a saved online-order page exactly and keeps a price book per product.
// Walmart.ca "Order details" pages (saved as .mht/.mhtml web archives or .html) are parsed from the page's own item
// tiles, so names, quantities and prices are exact. Other stores' pages return their text for the AI to read.

const MONTHS = { jan:1, feb:2, mar:3, apr:4, may:5, jun:6, jul:7, aug:8, sep:9, oct:10, nov:11, dec:12 };
const money = s => { const m = String(s ?? '').replace(/,/g, '').match(/(\d+(?:\.\d+)?)/); return m ? Math.round(parseFloat(m[1]) * 100) / 100 : 0; };
const txt = el => (el?.textContent || '').replace(/\s+/g, ' ').trim();
export const addDays = (ymd, n) => new Date(Date.parse(ymd + 'T12:00:00') + n * 864e5).toISOString().slice(0, 10);

export const GROCERY_CATS = ['Produce', 'Meat & fish', 'Dairy & eggs', 'Bakery', 'Pantry', 'Frozen', 'Snacks', 'Drinks', 'Baby', 'Household', 'Personal care', 'Other'];
export const CAT_LOC = { 'Produce':'Fridge', 'Meat & fish':'Fridge', 'Dairy & eggs':'Fridge', 'Frozen':'Freezer', 'Bakery':'Pantry', 'Pantry':'Pantry',
  'Snacks':'Pantry', 'Drinks':'Pantry', 'Baby':'Household', 'Household':'Household', 'Personal care':'Household', 'Other':'Other' };
export const SORT_SCHEMA = { type:'object', additionalProperties:false, required:['items'], properties:{ items:{ type:'array', items:{ type:'object',
  additionalProperties:false, required:['i', 'short', 'cat'], properties:{ i:{ type:'integer' }, short:{ type:'string' }, cat:{ type:'string', enum:GROCERY_CATS } } } } } };
export const ORDER_SCHEMA = { type:'object', additionalProperties:false, required:['store', 'date', 'number', 'total', 'items'], properties:{
  store:{ type:'string' }, date:{ type:'string', description:'YYYY-MM-DD or empty' }, number:{ type:'string' }, total:{ type:'number' },
  items:{ type:'array', items:{ type:'object', additionalProperties:false, required:['name', 'qty', 'price'], properties:{
    name:{ type:'string' }, qty:{ type:'number' }, price:{ type:'number', description:'line total in dollars' } } } } } };

// quoted-printable -> bytes -> UTF-8 text
function decodeQP(s){
  const t = s.replace(/=\r?\n/g, ''), out = [], enc = new TextEncoder();
  for (let i = 0; i < t.length; i++){
    const c = t[i];
    if (c === '=' && /^[0-9A-Fa-f]{2}$/.test(t.substr(i + 1, 2))){ out.push(parseInt(t.substr(i + 1, 2), 16)); i += 2; }
    else if (t.charCodeAt(i) < 128) out.push(t.charCodeAt(i));
    else out.push(...enc.encode(c));
  }
  return new TextDecoder('utf-8').decode(new Uint8Array(out));
}

// The HTML page inside a web archive (.mht/.mhtml is a MIME multipart message); a plain .html file is returned as is.
export function htmlFromArchive(text){
  const b = text.slice(0, 4000).match(/boundary="?([^"\r\n;]+)"?/i);
  if (!b) return /<html|<body/i.test(text) ? text : '';
  for (const part of text.split('--' + b[1])){
    const cut = part.search(/\r?\n\r?\n/); if (cut < 0) continue;
    const head = part.slice(0, cut), body = part.slice(cut).replace(/^\s+/, '');
    if (!/content-type:\s*text\/html/i.test(head)) continue;
    if (/content-transfer-encoding:\s*quoted-printable/i.test(head)) return decodeQP(body);
    if (/content-transfer-encoding:\s*base64/i.test(head)) return new TextDecoder('utf-8').decode(Uint8Array.from(atob(body.replace(/\s+/g, '')), ch => ch.charCodeAt(0)));
    return body;
  }
  return '';
}

export function parseWalmart(doc){
  const tiles = [...doc.querySelectorAll('[data-testid="itemtile-stack"]')];
  if (!tiles.length) return null;
  const items = tiles.map(t => {
    const name = txt(t.querySelector('[data-testid="productName"]')), desc = txt(t.querySelector('[data-testid="productDescription"]'));
    const price = money(txt(t.querySelector('[data-testid="line-price"]'))), all = txt(t);
    const qty = Math.max(1, +(all.match(/Qty\s*(\d+)/i)?.[1] || 1));
    const w = desc.match(/([\d.]+)\s*(kg|lb|g)\s*x\s*\$([\d.]+)\s*\/\s*(kg|lb|g)/i); // "1.160kg x $1.50/kg"
    const status = ['Weight-adjusted', 'Substituted', 'Out of stock', 'Unavailable', 'Refunded', 'Shopped'].find(s => all.includes(s)) || '';
    return { name, desc, qty, price, each: w ? +w[3] : Math.round(price / qty * 100) / 100, unit: w ? '/' + w[4].toLowerCase() : 'each', weight: w ? +w[1] : null, status };
  }).filter(i => i.name);
  const body = txt(doc.body);
  const aria = re => { for (const el of doc.querySelectorAll('[aria-label]')){ const m = el.getAttribute('aria-label').match(re); if (m) return money(m[1]); } return 0; };
  const d = body.match(/([A-Z][a-z]{2}) (\d{1,2}), (\d{4})\s*\|\s*Order#/);
  const totalEl = [...doc.querySelectorAll('span')].find(s => s.textContent.trim() === 'Total');
  return { store:'Walmart', number: body.match(/Order#\s*([\d-]+)/)?.[1] || '',
    date: d ? `${d[3]}-${String(MONTHS[d[1].toLowerCase()] || 1).padStart(2, '0')}-${d[2].padStart(2, '0')}` : '',
    subtotal: aria(/^Subtotal was \$([\d,.]+)/), savings: aria(/^Savings, \$([\d,.]+)/), taxes: money(body.match(/Taxes\s*\$([\d,.]+)/)?.[1]),
    total: money(totalEl?.nextElementSibling?.textContent) || items.reduce((a, i) => a + i.price, 0), items };
}

export async function readOrderFile(file){
  const html = htmlFromArchive(await file.text());
  if (!html) throw new Error('That file has no web page inside. Save the order page as .mht or .html and try again.');
  const doc = new DOMParser().parseFromString(html, 'text/html');
  return parseWalmart(doc) || { store:'', number:'', date:'', total:0, items:[], text: txt(doc.body).slice(0, 14000) };
}

// One product per store + name; its price history comes from every order it appears in.
export const productKey = (store, name) => (String(store) + '-' + String(name)).toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 140);

export function mergeProduct(p, it, order){
  const prev = p || { name: it.name, store: order.store, history: [] };
  const hist = (prev.history || []).filter(h => h.o !== order.id);
  hist.push({ d: order.date, p: it.each, u: it.unit, q: it.qty, t: it.price, o: order.id });
  hist.sort((a, b) => String(a.d).localeCompare(String(b.d)));
  const days = [...new Set(hist.map(h => h.d))];
  const gaps = days.slice(1).map((d, i) => (Date.parse(d) - Date.parse(days[i])) / 864e5).filter(x => x > 0);
  const { id, ...rest } = prev;
  return { ...rest, name: it.name, store: order.store, history: hist.slice(-30), count: days.length, lastPrice: hist.at(-1).p, unit: it.unit,
    lastDate: hist.at(-1).d, every: gaps.length ? Math.round(gaps.reduce((a, b) => a + b, 0) / gaps.length) : null };
}

// last vs previous price paid
export function priceMove(p){
  const h = p.history || []; if (h.length < 2) return null;
  const a = h.at(-2).p, b = h.at(-1).p;
  return a && b && a !== b ? { from: a, to: b, pct: (b - a) / a } : null;
}

// bought at least twice, and the usual gap since the last purchase is (nearly) up
export function restockDue(products, today){
  return products.filter(p => p.every && p.count >= 2 && p.lastDate).map(p => ({ p, due: addDays(p.lastDate, p.every) }))
    .filter(x => x.due <= addDays(today, 2)).sort((a, b) => a.due.localeCompare(b.due));
}

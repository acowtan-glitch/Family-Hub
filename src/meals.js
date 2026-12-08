// Weekly meal planning math. Pure functions: no UI, no network, no Firestore.
// - which In-the-house items to use first (how soon they spoil),
// - pantry allocation across the week (an item used by an earlier meal is not there for a later one),
// - ingredient prices: price book -> flyer deal -> our average for that kind of food -> unknown,
// - the Canada's Food Guide plate badge,
// - the shopping list per store (cheapest store, coverage, 2-store split).
import { classify, parsePackage, sameKind } from './grocery.js';

const DAY = 864e5;
const r2 = n => Math.round(n * 100) / 100, r3 = n => Math.round(n * 1000) / 1000;
const dd = (a, b) => Math.round((Date.parse(b + 'T12:00:00') - Date.parse(a + 'T12:00:00')) / DAY);
export const plusDays = (ymd, n) => new Date(Date.parse(ymd + 'T12:00:00') + n * DAY).toISOString().slice(0, 10);

// ---------- matching an ingredient to a product name ----------
// words that don't change what the food is ("2 large red bell peppers" = "Green peppers")
const STOP = new Set(['fresh','large','small','medium','organic','boneless','skinless','lean','extra','chopped','diced','sliced','minced',
  'shredded','grated','cooked','raw','can','canned','cans','jar','bag','bags','pack','package','pkg','pc','pcs','of','the','and','with',
  'kg','lb','lbs','ml','each','count','ct','red','green','yellow','white','bell','great','value','selection','compliments','no','name',
  'president','choice','store','brand','family','size','club','tray','bunch','piece','pieces','box','bottle','value']);
const sing = w => w.replace(/ies$/, 'y').replace(/oes$/, 'o').replace(/(ch|sh|x)es$/, '$1').replace(/([^s])s$/, '$1');
export const keyWords = s => String(s || '').toLowerCase().normalize('NFKD').replace(/[^a-z ]+/g, ' ').split(/\s+/)
  .filter(w => w.length > 1 && !STOP.has(w)).map(sing);
export const foodKey = s => keyWords(s).join(' ');
// processed foods that share a word with a fresh one: "chicken" is not "chicken noodle soup"
const PROCESSED = /\b(soup|sauce|chips?|bars?|juice|bites?|cereal|cookies?|crackers?|flavou?r\w*|snacks?|candy|gumm\w*|dressing|dip|seasoning|mix|broth|stock|bouillon|pie|cake|muffins?|puree|jam|jelly|spread|drink|smoothie|nuggets?|strips|pops?|kit|salad|sandwich\w*|pizza|bowls?|platter|crunch|wraps?|burritos?|lasagna|dinner|meal|turnovers?|tarts?|pastr(?:y|ies)|danish|donuts?|doughnuts?|brownies?|cupcakes?|pudding|ice cream|waffles?|pancakes?|granola|yogh?urt tubes)\b/g;
export function sameFood(ing, name){
  const a = keyWords(ing), b = keyWords(name); if (!a.length || !b.length) return false;
  const [s, l] = a.length <= b.length ? [a, b] : [b, a];
  if (!s.every(w => l.includes(w))) return false;
  const ia = String(ing).toLowerCase();
  return (String(name).toLowerCase().match(PROCESSED) || []).every(w => ia.includes(w.replace(/s$/, '')));
}

// ---------- amounts: { a, d } with d = 'kg' | 'L' | 'each' ----------
export function ingAmount(i){
  const q = Math.max(0, +i.qty || 0) || 1, u = String(i.unit || 'each').toLowerCase();
  return u === 'g' ? { a:q / 1000, d:'kg' } : u === 'kg' ? { a:q, d:'kg' } : u === 'ml' ? { a:q / 1000, d:'L' } : u === 'l' ? { a:q, d:'L' } : { a:q, d:'each' };
}
// typical weight of one piece, to turn "2 onions" into kg and back
const EACH_KG = [[/egg/, 0.05], [/sweet potato|yam/, 0.25], [/onion|shallot/, 0.15], [/potato/, 0.2], [/carrot/, 0.07], [/tomato/, 0.12],
  [/pepper/, 0.16], [/apple|pear|peach|orange/, 0.18], [/banana/, 0.12], [/lemon|lime/, 0.09], [/garlic/, 0.05], [/cucumber/, 0.3],
  [/zucchini/, 0.2], [/broccoli/, 0.4], [/cauliflower/, 0.7], [/avocado/, 0.17], [/chicken breast/, 0.25], [/chicken thigh|drumstick/, 0.12],
  [/lettuce|romaine/, 0.5], [/cabbage/, 1], [/celery/, 0.5], [/squash/, 1], [/mushroom/, 0.02], [/tortilla|wrap/, 0.06], [/bun|roll|pita|naan/, 0.07],
  [/sausage/, 0.1], [/pork chop/, 0.2], [/fillet/, 0.15]];
export const eachKg = n => (EACH_KG.find(([re]) => re.test(String(n).toLowerCase())) || [])[1] || null;
// pieces in one package when the name doesn't say (a carton of eggs, a bag of tortillas)
const PACK_N = [[/eggs?/, 12], [/tortilla|wrap/, 10], [/hot dog bun|hamburger bun|buns?/, 8], [/bagel|pita|english muffin/, 6]];
const packN = n => (PACK_N.find(([re]) => re.test(String(n).toLowerCase())) || [])[1] || null;
// counted in pieces ("2 eggs", "3 onions"); anything else counted "each" is a package of unknown size
const pieces = n => !!(eachKg(n) || packN(n));
// amount x of food `name` in dimension d (kg and L count as equal for cooking); null when it can't be converted
export function convert(x, d, name){
  if (x.d === d) return x.a;
  if (x.d !== 'each' && d !== 'each') return x.a; // kg <-> L
  const k = eachKg(name); if (!k) return null;
  return x.d === 'each' ? x.a * k : x.a / k;
}
const MASS = /^(kg|g|lbs?|l|ml)$/i;
// how much of an In-the-house item there is; loose = pieces or packages of unknown size
export function pantryAmount(item){
  const q = Math.max(0, +item.qty || 0); if (!q) return null;
  const u = String(item.unit || '').trim().toLowerCase();
  if (MASS.test(u)){ const p = parsePackage(`${q} ${u}`); if (p.qty) return { a:p.qty, d:p.unit }; }
  const p = parsePackage(`${item.name} ${u}`);
  if (p.qty) return { a:p.qty * q, d:p.unit, pk:p.qty };
  const n = p.packs > 1 ? p.packs : q <= 4 ? packN(item.name) : null; // "12 pk" eggs, or a few cartons of eggs
  if (n) return { a:q * n, d:'each', pk:n };
  return { a:q, d:'each', loose:true };
}
export const amountText = x => !x ? '' : x.d === 'each' ? `${r2(x.a)}` : x.d === 'kg' ? (x.a < 1 ? `${Math.round(x.a * 1000)} g` : `${r2(x.a)} kg`)
  : x.d === 'L' ? (x.a < 1 ? `${Math.round(x.a * 1000)} ml` : `${r2(x.a)} L`) : x.d === 'pkg' ? `${x.a} pkg` : '';

// ---------- how soon things spoil ----------
const LIFE = [ // days in the fridge or cupboard, unopened
  [/raspberr|strawberr|blackberr|blueberr|berries|cilantro|parsley|basil|\bherbs?\b|sprouts/, 4],
  [/lettuce|romaine|spinach|greens|kale|arugula|salad|mushroom|banana|avocado|peach|pear|plum|tomato|zucchini|cucumber|broccoli|cauliflower|asparagus|green bean|corn/, 6],
  [/potato|onion|garlic|squash|pumpkin|yam/, 30], [/carrot|cabbage|celery|apple|orange|lemon|lime|beet|turnip|grapefruit/, 21],
  [/ground|mince|fish|salmon|shrimp|seafood|tilapia|cod|haddock/, 2], [/chicken|turkey|pork|beef|steak|lamb|sausage|wings|ribs/, 3],
  [/bacon|\bham\b|deli|hot dog|wiener/, 7], [/milk|cream(?! cheese)/, 7], [/yogh?urt|sour cream|cottage|tofu/, 14], [/cheese/, 28],
  [/\beggs?\b/, 28], [/butter/, 60], [/bread|bun|bagel|tortilla|wrap|pita|naan|roll\b/, 6]];
const CAT_LIFE = { 'Produce':7, 'Meat & fish':3, 'Dairy & eggs':14, 'Bakery':6, 'Frozen':120, 'Pantry':365, 'Snacks':120, 'Drinks':180 };
const OPENED = [[/milk|cream/, 5], [/yogh?urt|sour cream|cottage|tofu/, 5], [/cheese/, 14], [/sauce|salsa|pesto|broth|stock|coconut milk|tomato paste/, 7], [/bread|tortilla|wrap/, 5]];
export const NOT_FOOD = new Set(['Household', 'Personal care', 'Baby']);
// days left before it should be used (lower = sooner); opened items go first among equals
export function daysLeft(item, { today, boughtOn, cat }){
  if (item.expires && /^\d{4}-\d\d-\d\d$/.test(item.expires)) return dd(today, item.expires) - (item.openedOn ? 0.5 : 0);
  const n = String(item.name).toLowerCase(), frozen = item.location === 'Freezer' || /frozen/.test(n);
  const life = frozen ? 120 : (LIFE.find(([re]) => re.test(n)) || [])[1] ?? CAT_LIFE[cat] ?? 60;
  let left = life - Math.max(0, dd(boughtOn || today, today));
  if (item.openedOn && !frozen){ const o = (OPENED.find(([re]) => re.test(n)) || [])[1] ?? (cat === 'Pantry' ? 30 : 5); left = Math.min(left, o - Math.max(0, dd(item.openedOn, today))) - 0.5; }
  return left;
}

// ---------- pantry allocation ----------
// meals in date order; pantry [{ id, name, qty, unit, days }]. Each ingredient takes what it needs from matching items,
// soonest-to-spoil first; what an earlier meal took is gone for later ones. Per meal, per ingredient:
// { staple, from:[{ id, name, amt, d }], need:{ a, d } | null }.
export function allocate(meals, pantry){
  const left = new Map(); for (const p of pantry){ const a = pantryAmount(p); if (a) left.set(p.id, a); }
  const order = pantry.filter(p => left.has(p.id)).sort((a, b) => (a.days ?? 999) - (b.days ?? 999));
  return meals.map(m => (m.ingredients || []).map(ing => {
    if (ing.staple) return { staple:true, from:[], need:null };
    let need = ingAmount(ing); const from = [];
    for (const p of order){
      if (need.a <= 1e-9) break;
      const L = left.get(p.id); if (L.a <= 1e-9 || !sameFood(ing.name, p.name)) continue;
      // counted one by one: whole pieces (eggs, onions; not canned "pear halves"), or a few packages ("2 packs of noodles")
      const countable = need.d === 'each' && ((pieces(ing.name) && !['Pantry', 'Frozen'].includes(p.cat)) || need.a <= 3);
      const want = L.loose && !countable ? null : convert(need, L.d, ing.name);
      if (want == null){ // a package or piece of unknown size covers this ingredient
        const unit = L.loose ? 1 : L.pk; if (!unit) continue;
        L.a = Math.max(0, L.a - unit); from.push({ id:p.id, name:p.name, amt:1, d:'pkg' }); need = { ...need, a:0 }; break;
      }
      const take = Math.min(want, L.a); L.a -= take;
      from.push({ id:p.id, name:p.name, amt:r3(take), d:L.d });
      need = { ...need, a:need.a * (1 - take / want) };
    }
    return { from, need:need.a > 1e-6 ? { a:r3(need.a), d:need.d } : null };
  }));
}
// what each pantry item has left after the given meals (for the AI prompt of the next meals)
export function leftover(meals, pantry){
  const al = allocate(meals, pantry), used = new Map();
  al.flat().forEach(x => x.from.forEach(f => used.set(f.id, [...(used.get(f.id) || []), f])));
  return pantry.map(p => { const a = pantryAmount(p); if (!a) return null; let rest = a.a;
    for (const f of used.get(p.id) || []) rest -= f.d === 'pkg' ? (a.loose ? 1 : a.pk || a.a) : f.amt;
    return rest > 1e-6 ? { ...p, rest:{ a:r3(rest), d:a.d, loose:a.loose } } : null; }).filter(Boolean);
}

// ---------- prices ----------
// one product or flyer deal -> price per kg / L / each, plus the package price when known
export function priceOf(price, unit, name){
  const u = String(unit || '').toLowerCase().replace(/^\//, '');
  if (/^kg/.test(u)) return { per:price, d:'kg' };
  if (/^lb/.test(u)) return { per:price * 2.20462, d:'kg' };
  if (/^100 ?g/.test(u)) return { per:price * 10, d:'kg' };
  const pk = parsePackage(name); if (pk.qty) return { per:price / pk.qty, d:pk.unit, pkg:price };
  const n = pk.packs > 1 ? pk.packs : packN(name); if (n) return { per:price / n, d:'each', pkg:price };
  return { per:price, d:'each', pkg:price, loose:true };
}
// what amount x of food `name` costs at price pr; null when the units can't be lined up
export function costAt(x, pr, name){
  if (x.d === 'each' && pr.d !== 'each'){ const a = convert(x, pr.d, name); return a != null ? a * pr.per : pr.pkg != null ? x.a * pr.pkg : null; }
  if (pr.loose && x.d === 'each' && !pieces(name)) return x.a <= 3 ? x.a * pr.pkg : pr.pkg; // "8 perogies" = one bag; "2 packs" = 2
  if (x.d !== 'each' && pr.loose){ const a = convert(x, 'each', name); return a != null ? Math.max(1, Math.ceil(a - 0.2)) * pr.per : pr.pkg; } // one piece or package
  const a = convert(x, pr.d, name); return a != null ? a * pr.per : pr.pkg ?? null;
}
const catOf = (name, learned) => classify(name, learned)?.cat || 'Other';
// a rough price when we have nothing for that food (only for the budget check; shown as unknown)
const GUESS = { 'Meat & fish':13, 'Produce':4.5, 'Dairy & eggs':9, 'Bakery':6, 'Pantry':5, 'Frozen':7 };
export function guessCost(x, name, learned){
  const n = String(name).toLowerCase();
  if (x.d === 'each') return x.a * (/egg/.test(n) ? 0.4 : catOf(name, learned) === 'Produce' ? 1.1 : 2.5);
  return x.a * (GUESS[catOf(name, learned)] ?? 6);
}
// price context: price book products, flat flyer deals, our average per kind of food
export function priceContext({ products = [], flyers = [], learned = {}, stores = [] }){
  let deals = flyers.flatMap(r => (r.deals || []).map(d => ({ ...d, q:r.q }))).filter(d => +d.price > 0);
  const ours = deals.filter(d => stores.some(s => storeMatch(s, d.store))); if (ours.length) deals = ours; // deals at the stores we shop at
  const book = products.filter(p => +p.lastPrice > 0).map(p => ({ p, name:p.short || String(p.name).split(',')[0], full:p.name, cat:p.cat || catOf(p.short || p.name, learned),
    pr:priceOf(+p.lastPrice, p.unit && p.unit !== 'each' ? p.unit : '', p.name) })).sort((a, b) => String(b.p.lastDate).localeCompare(String(a.p.lastDate)));
  const avg = {};
  for (const b of book){ if (b.pr.loose) continue; const k = `${b.cat}|${b.pr.d}`; (avg[k] ||= []).push(b.pr.per); }
  for (const k in avg) avg[k] = avg[k].reduce((s, v) => s + v, 0) / avg[k].length;
  return { deals, book, avg, learned };
}
// match on the everyday short name ("Perogies"); the long store name ("Cheddar & Onion Perogies 907 g") only when there is no short one
const bookHit = (name, ctx, store) => ctx.book.find(b => (!store || storeMatch(b.p.store, store)) && sameFood(name, b.p.short ? b.name : b.full));
// a flyer item is this food (not "Broccoli cashew crunch salad" for broccoli), and its price isn't absurd for the amount
const dealFits = (name, d) => sameFood(name, d.name) && sameKind(name, d.name);
const sane = (c, x, name, ctx) => c <= Math.max(15, 4 * guessCost(x, name, ctx.learned));
// Cost of amount x of an ingredient: price book -> flyer deal -> our average for that kind of food -> unknown.
export function priceIng(name, x, ctx){
  const b = bookHit(name, ctx);
  if (b){ const c = costAt(x, b.pr, name); if (c != null) return { cost:r2(c), src:'book', store:b.p.store, label:b.name }; }
  let best = null;
  for (const d of ctx.deals){ if (!dealFits(name, d)) continue; const c = costAt(x, priceOf(d.price, d.unit, d.name), name);
    if (c != null && sane(c, x, name, ctx) && (!best || c < best.cost)) best = { cost:r2(c), src:'deal', store:d.store, label:d.name, until:d.until, price:d.price, unit:d.unit }; }
  if (best) return best;
  const cat = catOf(name, ctx.learned), d = x.d === 'each' && eachKg(name) ? 'kg' : x.d, per = ctx.avg[`${cat}|${d}`];
  if (per){ const a = convert(x, d, name); if (a != null) return { cost:r2(a * per), src:'avg', label:`our usual ${cat.toLowerCase()} price` }; }
  return { cost:null, src:'unknown', guess:r2(guessCost(x, name, ctx.learned)) };
}
// a meal's cost: every non-staple ingredient at its full recipe amount (what's in the house counts at its price too)
export function mealCost(meal, ctx){
  const lines = (meal.ingredients || []).filter(i => !i.staple).map(i => ({ name:i.name, ...priceIng(i.name, ingAmount(i), ctx) }));
  const known = lines.reduce((s, l) => s + (l.cost || 0), 0), est = lines.reduce((s, l) => s + (l.cost ?? l.guess ?? 0), 0);
  const srcs = new Set(lines.map(l => l.src)), unknown = lines.filter(l => l.src === 'unknown').length, sv = Math.max(1, +meal.servings || 1);
  return { lines, total:r2(est), known:r2(known), plate:r2(est / sv), unknown, src:unknown === lines.length ? 'unknown' : srcs.has('deal') ? 'deal' : srcs.has('book') ? 'book' : srcs.has('avg') ? 'avg' : 'unknown' };
}
export const PER_PLATE = { low:3, medium:5, high:8 };
export function weekBudget(prefs = {}, servings = 4){
  const b = prefs.budget ?? 'medium';
  return +b > 0 ? +b : PER_PLATE[b] * servings * 7;
}

// ---------- Canada's Food Guide plate: about half vegetables and fruit, a quarter protein, a quarter whole grains ----------
const VEG_FIRST = /green bean|snap pea|snow pea|bean sprout|edamame/;
const PROTEIN = /chicken|beef|pork|turkey|fish|salmon|tuna|shrimp|cod|tilapia|\beggs?\b|tofu|tempeh|lentil|chickpea|\bbeans?\b|lamb|sausage|\bham\b|bacon|cheese|yogh?urt|cottage|peanut butter|\bnuts?\b|steak|ground/;
const GRAIN = /rice|pasta|spaghetti|penne|macaroni|noodle|bread|tortilla|wrap|pita|\bbuns?\b|quinoa|barley|\boats?\b|couscous|bulgur|farro|naan|bagel|crust|dough/;
const WHOLE = /whole|brown rice|wild rice|quinoa|barley|\boats?\b|bulgur|farro|multigrain/;
export function plate(meal, learned){
  let v = 0, p = 0, g = 0, whole = false;
  for (const i of (meal.ingredients || []).filter(i => !i.staple)){
    const n = String(i.name).toLowerCase(), x = ingAmount(i), kg = convert(x, 'kg', n) ?? x.a * 0.1, cat = catOf(n, learned);
    if (VEG_FIRST.test(n)) v += kg;
    else if (GRAIN.test(n)){ g += kg; if (WHOLE.test(n)) whole = true; } // "beef noodles" are noodles
    else if (PROTEIN.test(n) || cat === 'Meat & fish') p += kg;
    else if (cat === 'Produce' || /frozen (veg|peas|corn|mixed)|vegetable/.test(n)) v += kg;
  }
  const veg = v > 0 && v >= 0.8 * (p + g) ? 'half' : v > 0 ? 'some' : 'none';
  return { veg, protein:p > 0, grain:g > 0, whole, score:(veg === 'half' ? 1 : 0) + (p > 0 ? 1 : 0) + (whole ? 1 : 0) };
}

// ---------- shopping needs after allocation ----------
// merged by food (no duplicates): [{ name, key, need:{a,d}, meals:[...] }]
export function needsOf(meals, alloc){
  const out = new Map();
  meals.forEach((m, mi) => (m.ingredients || []).forEach((ing, ii) => {
    const n = alloc[mi]?.[ii]?.need; if (!n) return;
    const key = foodKey(ing.name) || String(ing.name).toLowerCase(), hit = [...out.values()].find(o => o.key === key || sameFood(o.name, ing.name));
    if (hit){ const a = convert(n, hit.need.d, ing.name); if (a != null) hit.need.a = r3(hit.need.a + a); else hit.extra = (hit.extra || 0) + 1;
      if (!hit.meals.includes(m.name)) hit.meals.push(m.name); }
    else out.set(key, { name:String(ing.name).trim().replace(/^./, c => c.toUpperCase()), key, need:{ ...n }, meals:[m.name] });
  }));
  return [...out.values()];
}

// ---------- cheapest store for the shopping list ----------
const sk = s => String(s || '').toLowerCase().replace(/[^a-z]+/g, '');
export const storeMatch = (a, b) => { const x = sk(a), y = sk(b); return !!x && !!y && (x.includes(y) || y.includes(x)); };
export const DEFAULT_STORES = ['Walmart', 'FreshCo', 'No Frills', 'Food Basics', 'Zehrs', 'Superstore'];
// one store's price for a list item: flyer deal at that store -> our price book at that store -> unknown
export function priceAtStore(item, store, ctx){
  const x = item.need || { a:Math.max(1, +item.count || 1), d:'each' };
  let best = null;
  for (const d of ctx.deals){ if (!storeMatch(d.store, store) || !dealFits(item.name, d)) continue;
    const c = costAt(x, priceOf(d.price, d.unit, d.name), item.name); if (c != null && sane(c, x, item.name, ctx) && (!best || c < best.cost)) best = { cost:r2(c), src:'deal', label:d.name, until:d.until }; }
  if (best) return best;
  const b = bookHit(item.name, ctx, store);
  if (b){ const c = costAt(x, b.pr, item.name); if (c != null) return { cost:r2(c), src:'book', label:b.name }; }
  return null;
}
// list: [{ name, need?, count? }]. Per store: subtotal of the priced items, coverage, unknown items; ranked by subtotal.
// split: the best pair of stores (each item where it's cheaper) if it saves more than `min` over the best single store
// on the items both price.
export function compareStores(list, stores, ctx, min = 10){
  const rows = stores.map(store => { const lines = list.map(it => ({ name:it.name, ...(priceAtStore(it, store, ctx) || { cost:null }) }));
    const priced = lines.filter(l => l.cost != null);
    return { store, lines, subtotal:r2(priced.reduce((s, l) => s + l.cost, 0)), priced:priced.length, total:list.length,
      unknown:lines.filter(l => l.cost == null).map(l => l.name), low:list.length > 0 && priced.length / list.length < 0.6 }; })
    .sort((a, b) => (b.priced > 0) - (a.priced > 0) || a.subtotal - b.subtotal);
  // the best single store: the most items priced, then the lowest subtotal
  const best = [...rows].filter(r => r.priced).sort((a, b) => b.priced - a.priced || a.subtotal - b.subtotal)[0] || null;
  let split = null;
  if (best) for (let i = 0; i < rows.length; i++) for (let j = i + 1; j < rows.length; j++){
    const A = rows[i], B = rows[j]; let saves = 0; const plan = [];
    list.forEach((it, k) => { const a = A.lines[k].cost, b = B.lines[k].cost, s = best.lines[k].cost;
      const pick = a == null ? (b == null ? null : [B.store, b]) : b == null || a <= b ? [A.store, a] : [B.store, b];
      if (pick) plan.push({ name:it.name, store:pick[0], cost:pick[1] });
      if (pick && s != null) saves += s - pick[1]; });
    if (saves > min + 0.005 && (!split || saves > split.saves)) split = { stores:[A.store, B.store], saves:r2(saves), plan,
      subtotal:{ [A.store]:r2(plan.filter(p => p.store === A.store).reduce((s, p) => s + p.cost, 0)), [B.store]:r2(plan.filter(p => p.store === B.store).reduce((s, p) => s + p.cost, 0)) } };
  }
  return { rows, best, split };
}

// ---------- the AI's answer ----------
export const MEAL_SCHEMA = { type:'object', additionalProperties:false, required:['meals'], properties:{ meals:{ type:'array', items:{ type:'object',
  additionalProperties:false, required:['n', 'name', 'mins', 'ingredients', 'steps'], properties:{ n:{ type:'integer' }, name:{ type:'string' }, mins:{ type:'integer' },
    ingredients:{ type:'array', items:{ type:'object', additionalProperties:false, required:['name', 'qty', 'unit', 'staple'],
      properties:{ name:{ type:'string' }, qty:{ type:'number' }, unit:{ type:'string', enum:['g', 'ml', 'each'] }, staple:{ type:'boolean' } } } },
    steps:{ type:'array', items:{ type:'string' } } } } } } };
// keep only well-formed meals; slot numbers 1..n
export function cleanMeals(j, n){
  return (Array.isArray(j?.meals) ? j.meals : []).map(m => ({ n:+m.n, name:String(m.name || '').trim().slice(0, 80), mins:Math.max(5, Math.min(240, Math.round(+m.mins || 30))),
    ingredients:(Array.isArray(m.ingredients) ? m.ingredients : []).slice(0, 20).map(i => ({ name:String(i?.name || '').replace(/\s*\((packaged|fruit|frozen)\)/gi, '').trim().slice(0, 50),
      qty:Math.max(0, Math.min(5000, +i?.qty || 0)) || 1, unit:['g', 'ml', 'each'].includes(i?.unit) ? i.unit : 'each', staple:!!i?.staple })).filter(i => i.name),
    steps:(Array.isArray(m.steps) ? m.steps : []).slice(0, 8).map(s => String(s).trim().slice(0, 240)).filter(Boolean) }))
    .filter(m => m.n >= 1 && m.n <= n && m.name && m.ingredients.length);
}

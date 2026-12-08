// Grocery toolbox, packaged in the app: product classification (kitchen_manager's rules + the family's own
// corrections), package-size parsing and unit prices. Gemma calls these as tools; nothing here needs the network.
import KM from './grocery-rules.json';
import { GROCERY_CATS } from './orders.js';

// Broad aisle categories by keyword (first match wins; order matters).
const BROAD = [
  ['Baby', /diaper|wipes|formula|baby|infant|toddler|pampers|huggies/],
  ['Frozen', /frozen|ice cream|popsicle|pizza pop|fries\b/],
  ['Meat & fish', /chicken|beef|pork|turkey|bacon|ham\b|sausage|salmon|tuna|shrimp|fish|steak|ground|wings|ribs|lamb/],
  ['Dairy & eggs', /milk|cheese|yogu?rt|butter|cream|egg|havarti|cheddar|mozzarella|kefir/],
  ['Produce', /banana|apple|orange|grape|berr|lettuce|spinach|tomato|potato|onion|garlic|carrot|pepper|cucumber|avocado|lemon|lime|pear|peach|melon|broccoli|celery|mushroom|kale|fruit|veg/],
  ['Bakery', /bread|bagel|bun|tortilla|wrap|muffin|croissant|pita|roll\b/],
  ['Drinks', /juice|water|soda|pop\b|coffee|tea\b|cola|sparkling|drink|gatorade/],
  ['Snacks', /chip|cracker|cookie|bar\b|bars\b|candy|chocolate|popcorn|pretzel|gummies|snack/],
  ['Household', /towel|tissue|toilet|detergent|soap|cleaner|bag|foil|wrap|dish|fork|plate|cup|napkin|batter|garbage|bleach/],
  ['Personal care', /shampoo|toothpaste|deodorant|lotion|razor|vitamin|tylenol|advil|floss|conditioner/],
  ['Pantry', /rice|pasta|noodle|flour|sugar|oil|sauce|soup|cereal|oats|bean|spice|salt|vinegar|peanut|jam|honey|perog/],
];

const norm = s => String(s || '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
// the words that identify a product across brands and sizes ("Maple Leaf Chicken Breasts 3 pc" -> "chicken breasts")
export const learnKey = name => norm(name).split(' ').filter(w => w.length > 2 && !/^\d/.test(w) && !/^(kg|lb|pack|pcs?|each|size|count)$/.test(w)).slice(-3).join(' ');

// kitchen_manager's fine categories (raw chicken breast vs deli slices...) for precise price matching
export function fineCategory(name){
  const n = String(name || '').toLowerCase();
  for (const [cat, r] of Object.entries(KM.rules)){
    if (r.keywords_any?.length && !r.keywords_any.some(k => n.includes(k))) continue;
    if ((r.keywords_none || []).some(k => n.includes(k))) continue;
    return cat;
  }
  return 'other';
}
// a flyer item is the same kind of thing as what was searched (no deli slices for "chicken breasts")
const DERIVED = /\b(bites?|chips?|bars?|juice|dried|frozen|iqf|bread|muffins?|cakes?|yogu?rt|candy|flavou?r(?:ed)?|smoothies?|puree|sauce|jam|pies?|snacks?|cookies?|cereal|syrup)\b/g;
export function sameKind(query, item){
  const a = fineCategory(query);
  if (a === 'other'){ // fresh produce: no Banana Bites for bananas, no frozen case for strawberries
    if (classify(query)?.cat !== 'Produce') return true;
    const q = norm(query); return !(norm(item).match(DERIVED) || []).some(w => !q.includes(w.replace(/s$/, '')));
  }
  const b = fineCategory(item), groups = Object.values(KM.groups || {});
  return a === b || groups.some(g => Array.isArray(g) && g.includes(a) && g.includes(b));
}

// learned corrections first, then rules; null when unsure (Gemma decides those)
export function classify(name, learned = {}){
  const L = learned[learnKey(name)]; if (L?.cat && GROCERY_CATS.includes(L.cat)) return { cat:L.cat, short:L.short || '', how:'learned' };
  const n = norm(name);
  for (const [cat, re] of BROAD) if (re.test(n)) return { cat, short:'', how:'rules' };
  return null;
}

// package size from a product name: "2 x 1.89 L", "500 g", "12 pack", "1.160kg"
export function parsePackage(name){
  const n = String(name || '').toLowerCase().replace(/,/g, '.');
  const packs = +(n.match(/(\d+)\s*(?:x|×)\s*\d/)?.[1] || n.match(/\b(?:pack|pkg|package|box|case|carton|bag|tray|bunch) of (\d+)/)?.[1] || n.match(/(\d+)\s*[- ]?(?:pack|pk|ct|count|pcs?|pieces?|rolls?)\b/)?.[1] || 1);
  const m = n.match(/(\d+(?:\.\d+)?)\s*(kg|g|lb|lbs|ml|l)\b/);
  if (!m) return { qty:null, unit:null, packs };
  const v = +m[1], u = m[2];
  const [qty, unit] = u === 'kg' ? [v, 'kg'] : u === 'g' ? [v / 1000, 'kg'] : /lb/.test(u) ? [v * 0.453592, 'kg'] : u === 'l' ? [v, 'L'] : [v / 1000, 'L'];
  return { qty:Math.round(qty * packs * 10000) / 10000, unit, packs };
}
// $/kg or $/L when the size is known
export function unitPrice(price, name){
  const p = parsePackage(name); if (!p.qty || !price) return null;
  return { per:Math.round(price / p.qty * 100) / 100, unit:p.unit };
}

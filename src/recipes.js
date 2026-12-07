// Recipe library: one ingredient parser for every source (links, TheMealDB, family-typed, old imports), scaling,
// and the main protein / cooking style / dessert labels the planner uses for variety. Pure functions, no app state.
import { keyWords } from './meals.js';

const FRAC = { '½':0.5, '⅓':1/3, '⅔':2/3, '¼':0.25, '¾':0.75, '⅕':0.2, '⅛':0.125, '⅜':0.375, '⅝':0.625, '⅞':0.875, '⅙':1/6 };
const NUM = String.raw`(?:\d+\s+\d+\/\d+|\d+\/\d+|\d+(?:[.,]\d+)?\s*[½⅓⅔¼¾⅕⅛⅜⅝⅞⅙]?|[½⅓⅔¼¾⅕⅛⅜⅝⅞⅙])`;
const num = s => {
  s = String(s).trim().replace(',', '.');
  const u = s.match(/[½⅓⅔¼¾⅕⅛⅜⅝⅞⅙]/); const base = u ? s.replace(u[0], '').trim() : s;
  let v = 0;
  if (/^\d+\s+\d+\/\d+$/.test(base)){ const [w, f] = base.split(/\s+/); const [a, b] = f.split('/'); v = +w + a / b; }
  else if (/^\d+\/\d+$/.test(base)){ const [a, b] = base.split('/'); v = a / b; }
  else v = +base || 0;
  return v + (u ? FRAC[u[0]] : 0);
};
// unit words -> [kind, factor to g / ml / each]
const UNITS = [
  [/^(kg|kgs|kilograms?)$/, 'g', 1000], [/^(g|gr|grams?|grammes?)$/, 'g', 1], [/^(mg)$/, 'g', 0.001],
  [/^(lb|lbs|pounds?)$/, 'g', 453.6], [/^(oz|ounces?)$/, 'g', 28.35],
  [/^(l|litres?|liters?)$/, 'ml', 1000], [/^(ml|millilitres?|milliliters?|cc)$/, 'ml', 1], [/^(dl)$/, 'ml', 100],
  [/^(cups?|c)$/, 'ml', 240], [/^(tbsps?|tbs|tbls?|tablespoons?|tbsp\.)$/, 'ml', 15], [/^(tsps?|teaspoons?|tsp\.)$/, 'ml', 5],
  [/^(fl\.? ?oz|fluid ounces?)$/, 'ml', 29.6], [/^(pints?)$/, 'ml', 473], [/^(quarts?|qt)$/, 'ml', 946],
  [/^(pinch(es)?|dash(es)?|sprinkle|handful)$/, 'ml', 1],
  [/^(cloves?)$/, 'clove', 1], [/^(cans?|tins?|jars?|packages?|pkgs?|packets?|boxes?|bags?|bunch(es)?|heads?|stalks?|sticks?|slices?|pieces?|fillets?|breasts?|thighs?|sprigs?|leaves|large|medium|small|whole)$/, 'each', 1],
];
// things a kitchen always has (left off the shopping list unless typed with an amount worth buying)
const STAPLE = /^(salt|sea salt|kosher salt|(black |ground |white )?pepper(corns)?|salt and pepper|water|ice|cooking spray|(olive|vegetable|canola|sunflower|cooking|sesame) oil|oil|sugar|brown sugar|caster sugar|flour|(all[- ]purpose|plain|self[- ]raising) flour|baking (soda|powder)|vanilla( extract)?|(dried |ground )?(cumin|paprika|smoked paprika|oregano|thyme|basil|rosemary|cinnamon|nutmeg|turmeric|coriander|chili powder|chilli powder|cayenne( pepper)?|garlic powder|onion powder|italian seasoning|bay leaf|bay leaves|red pepper flakes|chili flakes|curry powder|garam masala|mixed herbs|allspice|cloves|ginger powder|mustard powder)|vinegar|(white|apple cider|red wine|rice) vinegar|soy sauce|ketchup|(dijon |yellow |grainy |prepared )?mustard|hot sauce|worcestershire sauce|cornstarch|corn starch|stock cube|bouillon cube|honey)$/;
const DROP = /\b(to taste|as needed|for serving|for garnish|to serve|optional|divided|plus more|or more|if desired|at room temperature)\b/gi;

// "1 1/2 cups (360 ml) chicken stock, divided" -> { name:'chicken stock', qty:360, unit:'ml', staple:false, text }
export function parseIngredient(line){
  const text = String(line ?? '').replace(/\s+/g, ' ').trim();
  let s = text.replace(DROP, ' ').replace(/\*/g, ' ');
  let qty = null, unit = null, size = null;
  // a package size in brackets wins for cans and packs: "1 (400 g) can tomatoes", "2 x 400g tins"
  const br = s.match(new RegExp(String.raw`\(\s*(${NUM})\s*-?\s*(g|kg|ml|l|oz|lb|lbs|fl\.? ?oz)\b[^)]*\)`, 'i'));
  if (br){ const u = UNITS.find(([re]) => re.test(br[2].toLowerCase())); if (u) size = [num(br[1]) * u[2], u[1]]; s = s.replace(br[0], ' '); }
  for (let n = 0; n < 4 && /\([^()]*\)/.test(s); n++) s = s.replace(/\([^()]*\)/g, ' '); // nested brackets, innermost first
  s = s.replace(/[()]/g, ' ').replace(/\$\s?\d+(?:\.\d+)?\**/g, ' ');                  // stray brackets, prices ("$4.59*")
  // amount at the start: "2-3", "2 to 3", "1 ½", "400g"
  const lead = s.match(new RegExp(String.raw`^\s*(${NUM})(?:\s*(?:-|–|to|or)\s*(${NUM}))?\s*(?:x\s+)?`, 'i'));
  if (lead){
    let v = num(lead[1]); if (lead[2]) v = (v + num(lead[2])) / 2;
    s = s.slice(lead[0].length);
    const w = s.match(/^(fl\.? ?oz|[a-zA-Z]+)\.?(?=\s|$)\s*(?:of\s+)?/i), u = w && UNITS.find(([re]) => re.test(w[1].toLowerCase()));
    if (u){ qty = v * u[2]; unit = u[1]; s = s.slice(w[0].length); } else { qty = v; unit = 'each'; } // "2 onions"
  } else {
    // amount at the end (old family lists, some sites): "chicken thighs 1.5 lb", "eggs x4"
    const tail = s.match(new RegExp(String.raw`[\s,–-]+(?:x\s*)?(${NUM})\s*([a-zA-Z.]+)?\s*$`, 'i'));
    if (tail){ const w = (tail[2] || '').toLowerCase(), u = UNITS.find(([re]) => re.test(w));
      if (u || !tail[2]){ qty = num(tail[1]) * (u ? u[2] : 1); unit = u ? u[1] : 'each'; s = s.slice(0, tail.index); } }
  }
  // "1 can" with a bracketed size -> that many cans' worth in g/ml
  if (size && (unit === 'each' || unit === null)){ qty = (qty || 1) * size[0]; unit = size[1]; }
  let name = s.split(/,| – | - |;/)[0].replace(/^\s*(of|x)\s+/i, '').replace(/\b(fresh(ly)?|finely|roughly|thinly|coarsely)\b/gi, ' ')
    .replace(/\b(ontario|canadian|local|organic|foodland)\s+/gi, ' ').replace(/\s+/g, ' ').trim().replace(/^[^a-zA-Z]+/, '').replace(/[\s*.]+$/, '')
    .replace(/^(cans?|tins?|jars?|packages?|pkgs?|bags?|boxes?|cartons?)\s+(of\s+)?/i, '');
  if (!name) name = text.replace(/\([^)]*\)/g, '').trim();
  const lower = name.toLowerCase().replace(/\s+/g, ' ');
  if (unit === 'clove' || (unit === 'each' && /^(garlic cloves?|cloves? (of )?garlic)$/.test(lower))){ qty = (qty || 1) * 5; unit = 'g'; name = 'garlic'; }
  if ((unit === 'g' || unit === 'ml') && qty !== null && qty >= 10) qty = Math.round(qty);
  if (unit === 'ml' && qty !== null && qty < 0.5) qty = 0.5;
  const plain = lower.replace(/^((extra[- ]virgin|extra[- ]light|light|good|good quality|ground|dried|kosher|fine|coarse|granulated|white|freshly ground|fresh ground)\s+)+/, '');
  const staple = STAPLE.test(plain) || /\b(olive|vegetable|canola|sunflower|rapeseed|cooking|avocado|sesame|neutral) oil$/.test(plain) || (/\b(salt|black pepper)\b/.test(lower) && !/bell/.test(lower));
  return { name:name.slice(0, 80), qty:qty === null ? null : Math.round(qty * 100) / 100, unit, staple:!!staple, text:text.slice(0, 200) };
}

// typical amount per serving when a recipe gives none (old family recipes): [pattern, qty, unit]
const PER_SERVING = [
  [/chicken|beef|steak|sirloin|pork|turkey|lamb|veal|sausage|salmon|cod|tilapia|haddock|fish|shrimp|prawn|tofu|ham\b/, 150, 'g'],
  [/\brice\b|quinoa|couscous|bulgur|barley|orzo/, 75, 'g'], [/pasta|spaghetti|penne|macaroni|noodle|linguine|fettuccine|rigatoni|lasagna/, 90, 'g'],
  [/potato/, 200, 'g'], [/\beggs?\b/, 1.5, 'each'], [/tortilla|wrap|taco shell|pita|naan|bun|roll/, 1.5, 'each'],
  [/onion|shallot/, 0.25, 'each'], [/bell pepper|\bpeppers?\b/, 0.25, 'each'], [/carrot/, 0.5, 'each'], [/zucchini|cucumber|tomato\b/, 0.25, 'each'],
  [/broccoli|cauliflower|green beans|spinach|kale|cabbage|mushroom|corn|peas|lettuce|salad/, 90, 'g'],
  [/garlic/, 3, 'g'], [/lemon|lime/, 0.25, 'each'], [/cheese|cheddar|mozzarella|parmesan|feta/, 30, 'g'],
  [/beans|lentils|chickpeas/, 100, 'g'], [/milk|cream|stock|broth/, 60, 'ml'], [/yogh?urt|sour cream/, 40, 'g'],
  [/mustard|sugar|honey|syrup|vinegar|spice|seasoning|powder|extract|zest|herbs?\b|flakes/, 5, 'g'],
  [/sauce|salsa|paste|ketchup|mayo|dressing/, 20, 'ml'], [/bread|crumbs/, 20, 'g'],
];
export const perServing = name => { const n = String(name).toLowerCase(); const hit = PER_SERVING.find(([re]) => re.test(n)); return hit ? { qty:hit[1], unit:hit[2] } : { qty:40, unit:'g' }; };

// one ingredient from any source: a line of text, TheMealDB's { name, measure }, or an already parsed object
export function toIng(x){
  if (typeof x === 'string') return parseIngredient(x);
  if (x && x.measure !== undefined && x.qty === undefined){ const p = parseIngredient(`${x.measure} ${x.name}`.trim()), own = parseIngredient(x.name);
    return { ...p, name:own.name || x.name, staple:own.staple, text:x.text || `${x.measure} ${x.name}`.trim() }; }
  return { ...x, unit:x.unit || (x.qty ? 'each' : null) };
}
// every stored ingredient as a parsed object (old imports kept plain text)
export const ingsOf = r => (r?.ingredients || []).map(toIng);

// scaled for our servings; missing amounts get a typical per-serving amount (marked est)
export function scaleRecipe(r, servings){
  const base = +r.servings > 0 ? +r.servings : 4, f = servings / base;
  return ingsOf(r).map(i => {
    if (i.qty === null || i.qty === undefined || !i.unit){ const p = perServing(i.name); return { name:i.name, qty:Math.round(p.qty * servings * 100) / 100, unit:p.unit, staple:i.staple, est:true }; }
    let q = i.qty * f; if (i.unit === 'each') q = Math.max(0.25, Math.round(q * 4) / 4); else q = Math.round(q);
    return { name:i.name, qty:q, unit:i.unit, staple:i.staple };
  });
}

// ---------- labels for variety ----------
const PROTEINS = [['chicken', /chicken/], ['beef', /\bbeef\b|steak|sirloin|brisket|ground chuck|meatball|hamburger/], ['pork', /\bpork\b|\bham\b|bacon|prosciutto|chorizo|pancetta|sausage/],
  ['turkey', /turkey/], ['lamb', /\blamb\b|mutton/], ['fish', /salmon|\bcod\b|tilapia|haddock|halibut|trout|tuna|\bfish\b|mackerel|sardine|pollock/],
  ['seafood', /shrimp|prawn|scallop|crab|lobster|mussel|clam|squid/], ['eggs', /\beggs?\b|omelet|frittata|quiche/],
  ['plant', /tofu|tempeh|lentil|chickpea|\bbeans?\b|edamame|seitan/]];
const NOT_MAIN = /stock|broth|bouillon|powder|sauce|fat|lard|gravy/;
export function proteinOf(r){
  const n = String(r.name || '').toLowerCase();
  for (const [p, re] of PROTEINS) if (p !== 'eggs' && re.test(n)) return p;
  const ings = ingsOf(r).filter(i => !i.staple && !NOT_MAIN.test(String(i.name).toLowerCase()));
  for (const [p, re] of PROTEINS) if (p !== 'eggs' && ings.some(i => re.test(String(i.name).toLowerCase()))) return p;
  if (PROTEINS[7][1].test(n) || ings.filter(i => /\beggs?\b/.test(String(i.name).toLowerCase())).some(i => i.unit === 'each' && +i.qty >= 4)) return 'eggs';
  return 'none';
}
const STYLES = [['stir-fry', /stir[\s-]?fr|\bwok\b|lo mein|chow mein|fried rice|teriyaki/], ['soup/stew', /soup|stew|chili\b|chilli\b|chowder|goulash|ramen|pho\b|bisque/],
  ['pasta', /pasta|spaghetti|penne|macaroni|\bmac\b|lasagn|linguine|fettuccine|rigatoni|ravioli|tortellini|gnocchi|carbonara|bolognese|alfredo/],
  ['curry', /curry|masala|korma|vindaloo|dal\b|dhal|tagine/], ['tacos/wraps', /taco|burrito|fajita|quesadilla|enchilada|wrap\b|wraps\b|gyro|shawarma|pita/],
  ['burgers/sandwiches', /burger|sandwich|sub\b|panini|sloppy|melt\b|slider/], ['salad', /salad/], ['pizza', /pizza|flatbread|calzone/],
  ['casserole/bake', /casserole|bake\b|baked|gratin|shepherd|cottage pie|pot pie|lasagn|moussaka|enchilada/], ['roast', /roast|sheet[\s-]?pan|tray bake/],
  ['grill', /grill|bbq|barbecue|skewer|kebab|kabob|souvlaki/], ['rice bowl', /bowl|risotto|paella|biryani|pilaf|jambalaya/], ['pan-fried', /pan[\s-]?(fried|seared)|schnitzel|cutlet|fried chicken|nuggets|tenders/]];
export function styleOf(r){
  const n = String(r.name || '').toLowerCase(); for (const [s, re] of STYLES) if (re.test(n)) return s;
  const st = (r.steps || []).join(' ').toLowerCase().slice(0, 3000);
  if (/\bwok\b|stir[\s-]?fry/.test(st)) return 'stir-fry';
  if (/simmer.{0,40}(\d+\s*(hours?|minutes))/.test(st) && /pot|dutch oven/.test(st)) return 'soup/stew';
  return 'other';
}
const SWEET = /\b(cake|cookies?|brownies?|muffins?|cupcakes?|pudding|tart|tarts|crumble|cobbler|cheesecake|ice cream|sorbet|fudge|dessert|pavlova|meringue|trifle|mousse|donuts?|doughnuts?|pancakes?|waffles?|crepes?|scones?|turnovers?|pastr(y|ies)|smoothie|jam|frosting|icing|parfait|granola|banana bread|cinnamon rolls?)\b/;
const NOT_DINNER = /dessert|breakfast|brunch|side dish|^side|starter|appetizer|snack|drink|beverage|cocktail|sauce|condiment|baking|bread/i;
// dinner-worthy: not a dessert, side, starter, drink or breakfast (pies with meat are dinners)
export function isDinner(r){
  if (NOT_DINNER.test(String(r.category || ''))) return false;
  const n = String(r.name || '').toLowerCase();
  if (SWEET.test(n) || (/\bpie\b/.test(n) && proteinOf(r) === 'none')) return false;
  return ingsOf(r).filter(i => !i.staple).length >= 3;
}
// a pantry or ingredient name that is a dessert/sweet bake: never used to cover a dinner ingredient
export const isSweet = name => SWEET.test(String(name || '').toLowerCase());

// short id for a recipe doc
export const recipeId = (src, key) => `${src}-${keyWords(key).join('-').slice(0, 60) || Date.now().toString(36)}`;

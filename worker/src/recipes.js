// Recipes for the family library: one page at a time (a link the family pastes or shares), and TheMealDB.
// Personal use only: every recipe keeps its source link and site name, nothing is crawled in bulk.

class RecipeFail extends Error { constructor(msg, status = 400, extra = {}){ super(msg); this.status = status; this.extra = extra; } }
export { RecipeFail };

const ENT = { amp:'&', lt:'<', gt:'>', quot:'"', apos:"'", nbsp:' ', frac12:'½', frac14:'¼', frac34:'¾', deg:'°', ndash:'–', mdash:'—', hellip:'…', rsquo:'’', lsquo:'‘', rdquo:'”', ldquo:'“', eacute:'é', egrave:'è', ccedil:'ç' };
const decode = s => String(s ?? '').replace(/&(#x[0-9a-f]+|#\d+|[a-z]+\d*);/gi, (m, e) => e[0] === '#'
  ? String.fromCodePoint(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : +e.slice(1)) : (ENT[e.toLowerCase()] ?? m));
const clean = (s, max = 400) => decode(decode(String(s ?? ''))).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const first = v => Array.isArray(v) ? v[0] : v;

// "PT1H30M" -> 90
const isoMins = s => { const m = String(s || '').match(/P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?/i); return m ? (+m[1] || 0) * 1440 + (+m[2] || 0) * 60 + (+m[3] || 0) : 0; };
const yieldOf = v => { for (const x of [].concat(v ?? [])){ const n = String(x).match(/\d+/); if (n && +n[0] > 0 && +n[0] <= 50) return +n[0]; } return 0; };
const imageOf = v => { const x = first(v); return clean(typeof x === 'object' && x ? (x.url || x.contentUrl || '') : x || '', 500); };

// recipeInstructions: a string, a list of strings, HowToStep objects or HowToSection groups of them
function stepsOf(v, out = []){
  if (!v) return out;
  if (typeof v === 'string'){ // some sites encode their HTML twice; glued sentences ("bowl.Meanwhile") are split too
    for (const s of decode(decode(v)).replace(/<\/(p|li|h\d|div)>|<br\s*\/?>/gi, '\n').replace(/([a-z)]\.)(?=[A-Z])/g, '$1\n').split(/\r?\n+/)){ const t = clean(s, 1500); if (t) out.push(t); }
    return out; }
  if (Array.isArray(v)){ for (const x of v) stepsOf(x, out); return out; }
  if (typeof v === 'object'){
    if (v.itemListElement) return stepsOf(v.itemListElement, out);
    const t = clean(v.text || v.name || '', 1500); if (t) out.push(t);
  }
  return out;
}
const isRecipe = n => n && typeof n === 'object' && [].concat(n['@type'] || []).some(t => /(^|\/)Recipe$/i.test(String(t)));
function findRecipe(node, depth = 0){
  if (!node || depth > 6) return null;
  if (Array.isArray(node)){ for (const x of node){ const r = findRecipe(x, depth + 1); if (r) return r; } return null; }
  if (typeof node !== 'object') return null;
  if (isRecipe(node)) return node;
  for (const k of ['@graph', 'mainEntity', 'mainEntityOfPage', 'itemListElement', 'item']){ const r = findRecipe(node[k], depth + 1); if (r) return r; }
  return null;
}
const siteOf = (html, url) => clean(html.match(/<meta[^>]+property=["']og:site_name["'][^>]+content=["']([^"']+)/i)?.[1] || '', 80) || url.hostname.replace(/^www\./, '');
const titleOf = html => clean(html.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)/i)?.[1] || html.match(/<title[^>]*>([^<]*)/i)?.[1] || '', 140).replace(/\s+[|\u2013\u2014-]\s+[^|\u2013\u2014-]{2,40}$/, ''); // drop " - Wikipedia" 

// One page, read like a browser would; only the page the family chose.
export async function importRecipe(link){
  let url; try { url = new URL(String(link || '').trim().match(/https?:\/\/\S+/)?.[0] || ''); } catch { throw new RecipeFail('That doesn’t look like a web link.'); }
  if (!/^https?:$/.test(url.protocol) || /^(localhost|\d+\.\d+\.\d+\.\d+|\[.*\])$/i.test(url.hostname) || !url.hostname.includes('.')) throw new RecipeFail('That doesn’t look like a recipe page link.');
  const r = await fetch(url.toString(), { redirect:'follow', headers:{ 'user-agent':'Mozilla/5.0 (Linux; Android 15) FamilyHub/1.0 (personal recipe box)', accept:'text/html,application/xhtml+xml' } }).catch(() => null);
  if (!r) throw new RecipeFail('Couldn’t reach that page. Check the link and try again.', 502);
  if (!r.ok) return { ok:false, noRecipe:true, blocked:r.status, title:'', url:url.toString(), site:url.hostname.replace(/^www\./, '') };
  const html = (await r.text()).slice(0, 3e6), finalUrl = new URL(r.url || url.toString());
  let rec = null;
  for (const m of html.matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)){
    const txt = m[1].replace(/^\s*<!\[CDATA\[|\]\]>\s*$/g, '').replace(/^\s*<!--|-->\s*$/g, '').trim();
    let j; try { j = JSON.parse(txt); } catch { try { j = JSON.parse(txt.replace(/[\u0000-\u001f]+/g, ' ')); } catch { continue; } }
    rec = findRecipe(j); if (rec) break;
  }
  const site = siteOf(html, finalUrl), title = titleOf(html);
  if (!rec) return { ok:false, noRecipe:true, title, url:finalUrl.toString(), site };
  const ingredients = [].concat(rec.recipeIngredient || rec.ingredients || []).map(x => clean(x, 200)).filter(Boolean).slice(0, 60);
  const steps = stepsOf(rec.recipeInstructions).map(s => s.slice(0, 1500)).slice(0, 40);
  if (!ingredients.length) return { ok:false, noRecipe:true, title:clean(rec.name, 140) || title, url:finalUrl.toString(), site };
  const author = first(rec.author);
  return { ok:true, recipe:{
    name:clean(rec.name, 140) || title, ingredients, steps,
    servings:yieldOf(rec.recipeYield), mins:isoMins(rec.totalTime) || (isoMins(rec.prepTime) + isoMins(rec.cookTime)) || 0,
    image:imageOf(rec.image), url:finalUrl.toString(), site, author:clean(typeof author === 'object' ? author?.name : author, 80),
    category:clean([].concat(rec.recipeCategory || []).join(', '), 80), cuisine:clean([].concat(rec.recipeCuisine || []).join(', '), 60),
  } };
}

// ---------- TheMealDB (free test key "1" unless a supporter key is set as the MEALDB_KEY secret) ----------
const mdbBase = env => `https://www.themealdb.com/api/json/v1/${encodeURIComponent(env.MEALDB_KEY || '1')}`;
async function mdb(env, ctx, q){
  const u = `${mdbBase(env)}/${q}`;
  let r = await caches.default.match(u);
  if (!r){
    const f = await fetch(u, { headers:{ 'user-agent':'FamilyHub/1.0' } }).catch(() => null);
    if (!f?.ok) throw new RecipeFail('TheMealDB isn’t answering right now. Try again later.', 502);
    r = new Response(f.body, f); r.headers.set('cache-control', 'max-age=86400'); ctx.waitUntil(caches.default.put(u, r.clone()));
  }
  return (await r.json().catch(() => ({}))).meals || [];
}
const mdbMeal = m => {
  const ingredients = [];
  // amount and ingredient come separately: keep both, so "600g stewing cut into strips" + "Beef" stays named Beef
  for (let i = 1; i <= 20; i++){ const n = clean(m[`strIngredient${i}`], 80), q = clean(m[`strMeasure${i}`], 40); if (n) ingredients.push({ name:n, measure:q, text:`${q} ${n}`.trim() }); }
  const steps = String(m.strInstructions || '').split(/\r?\n+/).map(s => clean(s, 1500)).filter(s => s && !/^(step\s*)?\d+[.:)]?$/i.test(s));
  return { name:clean(m.strMeal, 140), ingredients, steps, servings:0, mins:0, image:clean(m.strMealThumb, 300), url:`https://www.themealdb.com/meal/${m.idMeal}`, site:'TheMealDB',
    original:/^https?:\/\//.test(m.strSource || '') ? clean(m.strSource, 400) : '', category:clean(m.strCategory, 40), cuisine:clean(m.strArea, 40), mealdbId:String(m.idMeal) };
};
// { i:'chicken breast', have:[ids], n } -> up to n full recipes with that main ingredient that we don't have yet
// { c:'Vegetarian'|'Vegan'|'Seafood', have, n } -> the same, from a whole TheMealDB category
// { s:'lasagne' } -> recipes by name; { id } -> one recipe
export async function mealdb(env, ctx, body){
  if (body.id){ if (!/^\d{1,8}$/.test(String(body.id))) throw new RecipeFail('Bad recipe id.'); return (await mdb(env, ctx, `lookup.php?i=${body.id}`)).map(mdbMeal); }
  if (body.s){ const s = String(body.s).trim().slice(0, 60); if (!s) return []; return (await mdb(env, ctx, `search.php?s=${encodeURIComponent(s)}`)).slice(0, 12).map(mdbMeal); }
  const i = String(body.i || '').trim().toLowerCase().replace(/\s+/g, '_').replace(/[^a-z_]/g, '').slice(0, 40);
  const c = ['Vegetarian', 'Vegan', 'Seafood'].find(x => x.toLowerCase() === String(body.c || '').toLowerCase()); // { c } = a whole category (diets)
  if (!i && !c) throw new RecipeFail('Say which ingredient.');
  const have = new Set([].concat(body.have || []).map(String)), n = Math.min(4, Math.max(1, +body.n || 3));
  const ids = (await mdb(env, ctx, c ? `filter.php?c=${c}` : `filter.php?i=${i}`)).map(m => String(m.idMeal)).filter(id => !have.has(id));
  for (let k = ids.length - 1; k > 0; k--){ const j = Math.floor(Math.random() * (k + 1)); [ids[k], ids[j]] = [ids[j], ids[k]]; } // a different few each time
  const out = [];
  for (const id of ids.slice(0, n)) out.push(...(await mdb(env, ctx, `lookup.php?i=${id}`)).map(mdbMeal));
  return out;
}

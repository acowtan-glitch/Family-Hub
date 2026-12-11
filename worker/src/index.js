// Family Hub bank sync: connects bank accounts through Plaid and writes new transactions into the household's hub.
// Plaid keys and bank access tokens live only here and in a Firestore collection the app can't read.
import * as AI from './ai.js';
import * as Push from './push.js';
import { importRecipe, mealdb, RecipeFail } from './recipes.js';
import { paydayPlan, debtNow } from '../../src/plan.js';
import { BENEFIT_RE } from '../../src/money.js';
import { ALL_CATS, ruleCategory, canonName, titleCase, payeeKey, PAY_RE, nextDue, dayDiff, ymd } from '../../src/shared.js';

const J = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json', 'access-control-allow-origin': '*', 'access-control-allow-headers': 'content-type, authorization' } });
const CLAUDE_CORS = { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET, POST, OPTIONS',
  'access-control-allow-headers': 'authorization, *', 'access-control-max-age': '86400' };
class Fail extends Error { constructor(msg, status = 400){ super(msg); this.status = status; } }

// ---------- Google service account → Firestore ----------
const b64u = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
const b64uStr = s => b64u(new TextEncoder().encode(s));
let tokenCache = null;
async function googleToken(env){
  if (env.FIRESTORE_EMULATOR) return 'owner';
  if (tokenCache && tokenCache.exp > Date.now() + 60e3) return tokenCache.token;
  const sa = JSON.parse(env.FIREBASE_SERVICE_ACCOUNT);
  const pem = sa.private_key.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '');
  const key = await crypto.subtle.importKey('pkcs8', Uint8Array.from(atob(pem), c => c.charCodeAt(0)), { name:'RSASSA-PKCS1-v1_5', hash:'SHA-256' }, false, ['sign']);
  const now = Math.floor(Date.now()/1000);
  const unsigned = b64uStr(JSON.stringify({ alg:'RS256', typ:'JWT' })) + '.' + b64uStr(JSON.stringify({ iss:sa.client_email, scope:'https://www.googleapis.com/auth/datastore https://www.googleapis.com/auth/firebase.messaging', aud:'https://oauth2.googleapis.com/token', iat:now, exp:now+3600 }));
  const jwt = unsigned + '.' + b64u(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(unsigned)));
  const r = await fetch('https://oauth2.googleapis.com/token', { method:'POST', headers:{ 'content-type':'application/x-www-form-urlencoded' }, body:`grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer&assertion=${jwt}` });
  const j = await r.json(); if (!j.access_token) throw new Fail('Server could not sign in to Firebase', 500);
  tokenCache = { token:j.access_token, exp:Date.now() + (j.expires_in||3600)*1000 }; return tokenCache.token;
}
const fsBase = env => `${env.FIRESTORE_EMULATOR || 'https://firestore.googleapis.com'}/v1/projects/${env.FIREBASE_PROJECT}/databases/(default)/documents`;
const docName = (env, path) => `projects/${env.FIREBASE_PROJECT}/databases/(default)/documents/${path}`;
async function fsFetch(env, url, init = {}){
  const r = await fetch(url, { ...init, headers:{ 'content-type':'application/json', authorization:`Bearer ${await googleToken(env)}`, ...(init.headers||{}) } });
  if (r.status === 404) return null;
  // the free Firestore plan has a daily limit; it resets at midnight Pacific time (3 am Eastern)
  if (r.status === 429) throw new Fail('The family database has used today’s free limit. It resets at 3 am; your phones still show and save everything, and it syncs then.', 503);
  if (!r.ok) throw new Fail(`Firestore ${r.status}: ${(await r.text()).slice(0,200)}`, 500);
  return r.json();
}
const toV = v => v === null || v === undefined ? { nullValue:null } : typeof v === 'boolean' ? { booleanValue:v } : typeof v === 'number' ? (Number.isInteger(v) ? { integerValue:String(v) } : { doubleValue:v })
  : typeof v === 'string' ? { stringValue:v } : Array.isArray(v) ? { arrayValue:{ values:v.map(toV) } } : { mapValue:{ fields:toF(v) } };
const toF = o => Object.fromEntries(Object.entries(o).filter(([,v]) => v !== undefined).map(([k,v]) => [k, toV(v)]));
const fromV = v => 'stringValue' in v ? v.stringValue : 'integerValue' in v ? Number(v.integerValue) : 'doubleValue' in v ? v.doubleValue : 'booleanValue' in v ? v.booleanValue
  : 'nullValue' in v ? null : 'arrayValue' in v ? (v.arrayValue.values||[]).map(fromV) : 'mapValue' in v ? fromF(v.mapValue.fields||{}) : 'timestampValue' in v ? v.timestampValue : null;
const fromF = f => Object.fromEntries(Object.entries(f||{}).map(([k,v]) => [k, fromV(v)]));
// ---------- Firestore use counter (the free plan allows 50,000 reads and 20,000 writes a day, Pacific time) ----------
// Counted per Worker instance in memory and added to fsUsage/{day} at most once a minute (one write).
const FSC = { day:'', reads:{}, writes:{}, at:0, dirty:0 };
const pacDay = () => new Date().toLocaleDateString('en-CA', { timeZone:'America/Los_Angeles' });
function fsCount(kind, path, n = 1){
  const d = pacDay(); if (FSC.day !== d){ Object.assign(FSC, { day:d, reads:{}, writes:{}, dirty:0 }); }
  const k = (String(path).replace(/^households\/[^/]+\/?/, '').split('/')[0] || 'household').replace(/[^A-Za-z0-9_]/g, '').slice(0, 30) || 'other';
  FSC[kind][k] = (FSC[kind][k] || 0) + n; FSC.dirty += n;
}
async function flushFs(env, force){
  if (!FSC.dirty || (!force && Date.now() - FSC.at < 60000)) return;
  const { day, reads, writes } = FSC; Object.assign(FSC, { reads:{}, writes:{}, dirty:0, at:Date.now() });
  const t = [...Object.entries(reads).map(([k, n]) => ({ fieldPath:`r_${k}`, increment:{ integerValue:String(n) } })),
    ...Object.entries(writes).map(([k, n]) => ({ fieldPath:`w_${k}`, increment:{ integerValue:String(n) } }))];
  if (t.length) await fsFetch(env, `${fsBase(env)}:commit`, { method:'POST', body:JSON.stringify({ writes:[{ transform:{ document:docName(env, `fsUsage/${day}`), fieldTransforms:t } }] }) }).catch(() => {});
}
const fsPending = () => ({ day:FSC.day, reads:{ ...FSC.reads }, writes:{ ...FSC.writes } });
const getDoc = async (env, path) => { fsCount('reads', path); const d = await fsFetch(env, `${fsBase(env)}/${path}`); return d ? { id:d.name.split('/').pop(), ...fromF(d.fields) } : null; };
async function runQuery(env, parent, structuredQuery){
  const rows = await fsFetch(env, `${fsBase(env)}${parent ? '/'+parent : ''}:runQuery`, { method:'POST', body:JSON.stringify({ structuredQuery }) }) || [];
  const out = rows.filter(r => r.document).map(r => ({ id:r.document.name.split('/').pop(), ...fromF(r.document.fields) }));
  fsCount('reads', `${parent ? parent + '/' : ''}${structuredQuery.from?.[0]?.collectionId || ''}`, Math.max(1, out.length)); // an empty result still costs one read
  return out;
}
async function commit(env, writes){
  for (const w of writes) fsCount('writes', String(w.update?.name || w.delete || w.transform?.document || '').replace(/^.*\/documents\//, ''));
  for (let i = 0; i < writes.length; i += 400)
    await fsFetch(env, `${fsBase(env)}:commit`, { method:'POST', body:JSON.stringify({ writes:writes.slice(i, i+400) }) });
}
const setW = (env, path, data) => ({ update:{ name:docName(env, path), fields:toF(data) } });
const mergeW = (env, path, data) => ({ update:{ name:docName(env, path), fields:toF(data) }, updateMask:{ fieldPaths:Object.keys(data).map(k => /^[A-Za-z_][A-Za-z_0-9]*$/.test(k) ? k : '`'+k+'`') } });
const delW = (env, path) => ({ delete:docName(env, path) });

const FS = { getDoc, runQuery, commit, mergeW, delW, docName, token:googleToken };

// ---------- who is calling ----------
const TOKENS = new Map(), MEMBERS = new Map(), MEMO_MS = 10 * 60e3;
async function member(env, req, hid){
  const idToken = (req.headers.get('authorization')||'').replace(/^Bearer\s+/i, '');
  if (!idToken || !hid || !/^[A-Za-z0-9_-]{6,64}$/.test(hid)) throw new Fail('Sign in again and retry.', 401);
  const authHost = env.AUTH_EMULATOR ? `${env.AUTH_EMULATOR}/identitytoolkit.googleapis.com` : 'https://identitytoolkit.googleapis.com';
  // Remembered for up to 10 minutes per Worker instance (never past the token's own expiry), so every request doesn't
  // cost a Firestore read. Only confirmed members are remembered; a removed member keeps access for at most 10 minutes.
  const now = Date.now(), seen = TOKENS.get(idToken);
  let uid = seen && seen.exp > now ? seen.uid : null;
  if (!uid){
    const r = await fetch(`${authHost}/v1/accounts:lookup?key=${env.FIREBASE_API_KEY}`, { method:'POST', headers:{ 'content-type':'application/json' }, body:JSON.stringify({ idToken }) });
    uid = r.ok ? (await r.json()).users?.[0]?.localId : null;
    if (!uid) throw new Fail('Sign in again and retry.', 401);
    let exp = now + MEMO_MS; try { exp = Math.min(exp, JSON.parse(atob(idToken.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).exp * 1000); } catch {}
    if (TOKENS.size > 200) TOKENS.clear(); TOKENS.set(idToken, { uid, exp });
  }
  const mk = `${uid}|${hid}`; if ((MEMBERS.get(mk) || 0) > now) return uid;
  const home = await getDoc(env, `households/${hid}`);
  if (!home || !(home.members||[]).includes(uid)) throw new Fail('You are not a member of this hub.', 403);
  if (MEMBERS.size > 200) MEMBERS.clear(); MEMBERS.set(mk, now + MEMO_MS);
  return uid;
}

// ---------- Plaid ----------
async function plaid(env, path, body){
  const r = await fetch(`https://${env.PLAID_ENV||'production'}.plaid.com${path}`, { method:'POST', headers:{ 'content-type':'application/json' }, body:JSON.stringify({ client_id:env.PLAID_CLIENT_ID, secret:env.PLAID_SECRET, ...body }) });
  const j = await r.json();
  if (!r.ok){ const e = new Fail(j.display_message || j.error_message || 'Bank connection error', 502); e.code = j.error_code; throw e; }
  return j;
}

// Plaid's own category, used when our rules don't recognise the payee.
function plaidCategory(t, kind){
  const p = t.personal_finance_category?.primary || '', d = t.personal_finance_category?.detailed || '';
  if (kind === 'income') return d === 'INCOME_WAGES' ? 'Paycheque' : d === 'INCOME_INTEREST_EARNED' ? 'Interest' : /REFUND|RETURN/.test(d) ? 'Refunds' : 'Gifts & other income';
  if (d === 'FOOD_AND_DRINK_GROCERIES') return 'Groceries';
  if (d === 'RENT_AND_UTILITIES_RENT') return 'Housing';
  if (d === 'GENERAL_SERVICES_INSURANCE') return 'Insurance';
  return ({ FOOD_AND_DRINK:'Dining', TRANSPORTATION:'Transport', TRAVEL:'Transport', RENT_AND_UTILITIES:'Utilities', LOAN_PAYMENTS:'Debt & loans', MEDICAL:'Health', PERSONAL_CARE:'Health',
    ENTERTAINMENT:'Entertainment', GENERAL_MERCHANDISE:'Shopping', HOME_IMPROVEMENT:'Shopping' })[p] || 'Other';
}
const OWN_TRANSFER = /^TRANSFER_(IN|OUT)_(ACCOUNT_TRANSFER|SAVINGS|INVESTMENT_AND_RETIREMENT_FUNDS)$/;
// Card purchases sometimes come through with only a generic label; then the store name is in the original description.
const GENERIC = /^(prepaid card|prepaid card purchase|visa debit|debit card|card purchase|purchase|pos purchase|point of sale|interac purchase|mastercard|wealthsimple card)$/i;
const cleanOrig = s => String(s||'').replace(/^(prepaid card|card purchase|pos|purchase)\s*[-:*]?\s*/i, '').replace(/\s+#?\d{3,}.*$/, '').replace(/\s+(ON|QC|BC|AB|MB|SK|NS|NB|NL|PE)(\s+CA[N]?)?$/i, '').replace(/\s{2,}/g, ' ').trim();
function payeeOf(t){
  const cp = (t.counterparties||[]).find(c => c.name && c.type !== 'financial_institution' && !GENERIC.test(c.name.trim()));
  for (const c of [t.merchant_name, cp?.name, cleanOrig(t.original_description), t.name]) if (c && !GENERIC.test(String(c).trim())) return String(c).trim();
  return '';
}
// Everything Plaid sent that could name the store, shown under "From your bank" when you tap a transaction.
function bankDetails(t){
  const s = v => v == null ? '' : String(v).slice(0, 120), d = {};
  const add = (k, v) => { v = s(v); if (v) d[k] = v; };
  add('Description', t.name); add('Merchant', t.merchant_name); add('Original description', t.original_description); add('Website', t.website);
  (t.counterparties||[]).forEach((c, i) => add(`Counterparty ${i+1}`, [c.name, c.type].filter(Boolean).join(' · ')));
  for (const [k, v] of Object.entries(t.payment_meta||{})) add(`Payment ${k.replace(/_/g,' ')}`, v);
  const loc = t.location || {}; add('Location', [loc.address, loc.city, loc.region, loc.postal_code, loc.store_number && `store ${loc.store_number}`].filter(Boolean).join(', '));
  add('Channel', t.payment_channel); add('Plaid category', t.personal_finance_category && `${t.personal_finance_category.detailed} (${t.personal_finance_category.confidence_level||'?'})`);
  add('Transaction code', t.transaction_code); if (t.merchant_entity_id) d['Merchant ID'] = 'yes';
  return d;
}
function toTxn(t, accounts){
  const kind = t.amount > 0 ? 'expense' : 'income';
  const payee = payeeOf(t), generic = !payee, raw = payee || 'Card purchase';
  const low = `${payee} ${t.original_description||''}`.toLowerCase();
  let category = kind === 'expense' ? ruleCategory(low).category : null;
  // Plaid's guess is unreliable when it only saw a generic label, so leave those as Other for you (or a statement import) to fix.
  if ((!category || category === 'Other') && !generic) category = plaidCategory(t, kind);
  if (kind === 'income' && PAY_RE.test(low)) category = 'Paycheque';
  else if (kind === 'income' && BENEFIT_RE.test(String(t.original_description || t.name || '').replace(/\s*-\s*direct deposit$/i, ''))) category = 'Government benefits';
  if (!category) category = kind === 'income' ? 'Gifts & other income' : 'Other';
  if (!ALL_CATS.includes(category)) category = kind === 'income' ? 'Gifts & other income' : 'Other';
  return { date:t.authorized_date || t.date, amount:Math.round(Math.abs(t.amount)*100)/100, kind, category,
    note:String(canonName(low) || (/[a-z]/.test(raw) ? raw : titleCase(String(raw).toLowerCase()))).slice(0,80), source:'bank', bank:t.transaction_id, ...(generic ? { generic:true } : {}), desc:String(t.original_description || t.name || '').slice(0,80), plaid:bankDetails(t),
    pending:!!t.pending, account:accounts[t.account_id] || '', by:'bank', updated:Date.now() };
}

// Pull everything new for one connected bank and write it into the hub.
async function syncItem(env, item){
  const { hid } = item, start = item.v === 5 ? (item.cursor || '') : ''; let cursor = start, added = [], modified = [], removed = [], accounts = {}, balances = {};
  for (let n = 0; n < 50; n++){
    let j;
    try { j = await plaid(env, '/transactions/sync', { access_token:item.access_token, cursor:cursor || undefined, count:500, options:{ include_personal_finance_category:true, include_original_description:true } }); }
    catch (e){
      if (e.code === 'TRANSACTIONS_SYNC_MUTATION_DURING_PAGINATION'){ cursor = start; added = []; modified = []; removed = []; continue; }
      if (/ITEM_LOGIN_REQUIRED|PENDING_EXPIRATION|ACCESS_NOT_GRANTED|ITEM_NOT_FOUND/.test(e.code||'')) await commit(env, [mergeW(env, `households/${hid}/banks/${item.id}`, { status:'relink', error:e.message })]);
      throw e;
    }
    (j.accounts||[]).forEach(a => { accounts[a.account_id] = a.name + (a.mask ? ` ••${a.mask}` : '');
      balances[a.account_id] = { name:accounts[a.account_id], type:a.type||'', subtype:a.subtype||'', current:a.balances?.current ?? null, available:a.balances?.available ?? null, at:Date.now() }; });
    added.push(...j.added); modified.push(...j.modified); removed.push(...j.removed); cursor = j.next_cursor;
    if (!j.has_more) break;
  }
  const writes = [], tpath = id => `households/${hid}/txns/bank_${id}`;
  // Leave out money moving between your own accounts: Plaid's transfer label, Wealthsimple's own wording,
  // or a matching out/in pair (same amount, within 2 days) across two connected accounts.
  const all = [...added, ...modified], wsOwn = /^(transfer (in|out)( from| to)?\b|transfer\b(?!.*e-?transfer))/i, pair = new Set();
  for (const t of all) if (t.amount > 0 && !pair.has(t.transaction_id)){
    const o = all.find(u => u.amount === -t.amount && u.account_id !== t.account_id && !pair.has(u.transaction_id) && Math.abs(dayDiff(u.date, t.date)) <= 2 && /transfer/i.test(`${u.name} ${t.name} ${u.personal_finance_category?.primary} ${t.personal_finance_category?.primary}`));
    if (o){ pair.add(t.transaction_id); pair.add(o.transaction_id); }
  }
  const fresh = all.filter(t => t.amount < 0 && PAY_RE.test(`${t.name||''} ${t.merchant_name||''} ${t.original_description||''}`) || !OWN_TRANSFER.test(t.personal_finance_category?.detailed || '') && !wsOwn.test(String(t.name||'').trim()) && !pair.has(t.transaction_id));
  // Transfers saved before this check was added get cleaned up too.
  for (const t of all) if (!fresh.includes(t)) writes.push(delW(env, tpath(t.transaction_id)));
  // Skip anything already in the hub from a statement import or typed in by hand (same amount within 3 days).
  let existing = [];
  if (fresh.length){
    const since = fresh.reduce((m, t) => (t.authorized_date||t.date) < m ? (t.authorized_date||t.date) : m, '9999');
    existing = (await runQuery(env, `households/${hid}`, { from:[{ collectionId:'txns' }], where:{ fieldFilter:{ field:{ fieldPath:'date' }, op:'GREATER_THAN_OR_EQUAL', value:{ stringValue:ymd(new Date(new Date(since).getTime() - 4*864e5)) } } } }))
  }
  const mine = new Map(existing.filter(x => x.source === 'bank').map(x => [x.id, x]));
  existing = existing.filter(x => x.source !== 'bank');
  const used = new Set(), bills = fresh.length ? await runQuery(env, `households/${hid}`, { from:[{ collectionId:'bills' }] }) : [], billWrites = new Map();
  let count = 0; const news = [];
  for (const t of fresh){
    const x = toTxn(t, accounts);
    if (t.pending_transaction_id) writes.push(delW(env, tpath(t.pending_transaction_id)));
    const m = existing.find(e => !used.has(e.id) && e.kind === x.kind && Math.abs((+e.amount||0) - x.amount) < 0.01 && Math.abs(dayDiff(e.date, x.date)) <= 3);
    if (m){ used.add(m.id); writes.push(delW(env, tpath(t.transaction_id))); continue; }
    const prev = mine.get(`bank_${t.transaction_id}`);
    if (prev?.edited){ x.note = prev.note; x.category = prev.category; x.edited = true; }
    writes.push(setW(env, tpath(t.transaction_id), x)); if (!prev){ count++; if (dayDiff(x.date, ymd(new Date())) <= 3) news.push(x); }
    // A posted payment that matches a bill moves the bill to its next due date.
    if (x.kind === 'expense' && !x.pending){
      const b = bills.find(b => !b.paidOn && Math.abs((+b.amount||0) - x.amount) <= Math.max(1, x.amount*0.03) && Math.abs(dayDiff(x.date, b.due)) <= 12 && (payeeKey(b.name) === payeeKey(x.note) || String(b.name).toLowerCase().split(/\s+/).some(w => w.length > 2 && x.note.toLowerCase().includes(w))));
      if (b && !billWrites.has(b.id) && (!b.lastPaid || b.lastPaid < x.date)){
        const upd = b.repeat && b.repeat !== 'none' ? { due:nextDue(b.due, b.repeat), lastPaid:x.date } : { paidOn:x.date };
        billWrites.set(b.id, mergeW(env, `households/${hid}/bills/${b.id}`, { ...upd, updated:Date.now() }));
      }
    }
  }
  for (const r of removed) writes.push(delW(env, tpath(r.transaction_id)));
  writes.push(...billWrites.values());
  writes.push(mergeW(env, `plaidItems/${item.id}`, { cursor, v:5 }));
  writes.push(mergeW(env, `households/${hid}/banks/${item.id}`, { status:'ok', error:'', lastSync:Date.now(), ...(Object.keys(accounts).length ? { accounts:Object.values(accounts), balances:Object.values(balances) } : {}) }));
  await commit(env, writes);
  // Tell the family about new money moving (each person picks what they hear about in Settings).
  // Skipped on the first sync of a new bank, which brings months of history.
  if (news.length && start){
    const pay = news.filter(t => t.kind === 'income' && (t.category === 'Paycheque' || PAY_RE.test(t.note || '')));
    for (const m of Push.bankMessage(news.filter(t => !pay.includes(t)))) await Push.send(env, FS, hid, { ...m, except:item.quiet }).catch(() => {});
    for (const t of pay) await paydayPush(env, hid, t).catch(() => {});
  }
  return { added:count, removed:removed.length, billsPaid:billWrites.size };
}
const itemsOf = (env, hid) => runQuery(env, '', { from:[{ collectionId:'plaidItems' }], where:{ fieldFilter:{ field:{ fieldPath:'hid' }, op:'EQUAL', value:{ stringValue:hid } } } });
async function syncAll(env, items, quiet){
  if (quiet) items = items.map(i => ({ ...i, quiet }));
  const out = { added:0, removed:0, billsPaid:0, errors:[] };
  for (const it of items){ try { const r = await syncItem(env, it); out.added += r.added; out.removed += r.removed; out.billsPaid += r.billsPaid; } catch (e){ out.errors.push(`${it.institution||'Bank'}: ${e.message}`); } }
  return out;
}

// A paycheque landed: work out where it goes and tell the family.
const REPS = { weekly:1, biweekly:1, monthly:1 };
async function paydayPush(env, hid, t){
  const home = await getDoc(env, `households/${hid}`); if (!home) return;
  const today = ymd(new Date()), ps = home.pays || [{ name:'Egar Tool & Die', repeat:'weekly' }];
  const p = ps.find(x => payeeKey(x.name) === payeeKey(t.note)) || ps[0] || { repeat:'weekly' }, repeat = REPS[p.repeat] ? p.repeat : 'weekly';
  const q = c => runQuery(env, `households/${hid}`, { from:[{ collectionId:c }] }).catch(() => []);
  const [bills, debts, goals, gifts] = await Promise.all([q('bills'), q('debts'), q('goals'), q('gifts')]);
  const since = debts.reduce((m, d) => d.asOf && d.asOf < m ? d.asOf : m, today);
  const txns = debts.length ? await runQuery(env, `households/${hid}`, { from:[{ collectionId:'txns' }], where:{ fieldFilter:{ field:{ fieldPath:'date' }, op:'GREATER_THAN', value:{ stringValue:since } } } }).catch(() => []) : [];
  const caps = debts.map(d => ({ keys:[payeeKey(d.name), d.billName ? payeeKey(d.billName) : ''].filter(Boolean), left:debtNow(d, txns, today) }));
  const plan = paydayPlan({ amount:+t.amount, paid:t.date, next:nextDue(t.date, repeat), repeat, bills, caps, goals:goals.filter(g => +g.per > 0 && (+g.saved || 0) < (+g.target || 0)), extras:giftExtras(home, gifts, today), today });
  const $ = n => '$' + Math.round(n).toLocaleString('en-CA');
  const body = plan.left >= 0 ? `Bills before next payday ${$(plan.due)} · set aside ${$(plan.save + plan.goals)} · safe to spend ${$(plan.left)} (about ${$(plan.perDay)} a day)`
    : `Bills and set-asides need ${$(plan.total)}, ${$(-plan.left)} more than this cheque. Open the plan to see what can wait.`;
  await Push.send(env, FS, hid, { kind:'payday', tab:'today', tag:'payday', title:`Payday: $${(+t.amount).toFixed(2)} from ${t.note}`, body });
}
// Gifts still to buy, as planned spending before each occasion.
function giftExtras(home, gifts, today){
  const by = {};
  for (const g of gifts){ const o = g.occasion || 'Christmas'; (by[o] ||= []).push(g); }
  return Object.entries(by).map(([o, gs]) => {
    const due = occasionDate(o, gs, today), bought = gs.filter(g => g.bought).reduce((a, g) => a + (+g.price || 0), 0);
    const todo = gs.filter(g => !g.bought).reduce((a, g) => a + (+g.price || 0), 0), budget = +(home.giftBudget || {})[o] || 0;
    return { label:`${o} gifts`, amount:Math.max(todo, budget - bought, 0), due };
  }).filter(e => e.due && e.due >= today && e.amount > 0);
}
function occasionDate(o, gs, today){
  const d = gs.map(g => g.when).filter(Boolean).sort()[0]; if (d) return d;
  if (/christmas/i.test(o)){ const y = (o.match(/20\d\d/) || [])[0] || today.slice(0, 4); return `${y}-12-25`; }
  return '';
}
// The daily review, then a push for anything new: alerts first (they can cost money), then the ideas.
async function reviewAndTell(env, hid, only){
  const r = await AI.reviewHousehold(env, FS, hid); if (!r) return r;
  if (r.newAlerts?.length) await Push.send(env, FS, hid, { kind:'alerts', tab:'today', tag:'alerts', title:r.newAlerts.length > 1 ? `${r.newAlerts.length} things to check` : 'Something to check', body:r.newAlerts.join(' '), only }).catch(() => {});
  if (r.ideas) await Push.send(env, FS, hid, { kind:'ideas', tab:'today', tag:'ideas', title:`${r.ideas} money idea${r.ideas > 1 ? 's' : ''} from your assistant`, body:r.topIdea || 'Open Family Hub to see them.', only }).catch(() => {});
  return r;
}
// ---------- routes ----------
async function handle(req, env, ctx){
  const url = new URL(req.url), path = url.pathname;
  // Claude through this Worker: the household's key stays in Firestore (read here with the service account) and is
  // added on the way out, so it never reaches a phone. The app's Anthropic SDK points its baseURL at /claude.
  if (path === '/claude-status' || path.startsWith('/claude/')){
    if (req.method === 'OPTIONS') return new Response(null, { headers: CLAUDE_CORS });
    const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...CLAUDE_CORS, 'content-type': 'application/json' } });
    // Only message calls, and not huge ones: a signed-in member cannot use the key for anything else.
    if (path !== '/claude-status' && (path !== '/claude/v1/messages' || req.method !== 'POST')) return json({ error:'Not allowed.' }, 404);
    const size = +(req.headers.get('content-length') || 0);
    if (path !== '/claude-status' && (!size || size > 20 * 2**20)) return json({ error:'Request too large (20 MB at most).' }, 413);
    const hid = req.headers.get('x-hub-household') || '';
    await member(env, req, hid);
    const key = String((await getDoc(env, `households/${hid}/private/ai`))?.key || '');
    if (path === '/claude-status') return json({ ok:true, on:!!key });
    if (!key) return json({ error:'No Claude key is saved for this hub.' }, 400);
    const up = new Headers({ 'x-api-key': key });
    for (const h of ['content-type', 'accept', 'anthropic-version', 'anthropic-beta']){ const v = req.headers.get(h); if (v) up.set(h, v); }
    const r = await fetch('https://api.anthropic.com' + path.slice('/claude'.length) + url.search,
      { method: req.method, headers: up, body: req.method === 'GET' ? undefined : req.body });
    const out = new Headers(r.headers);
    for (const [k, v] of Object.entries(CLAUDE_CORS)) out.set(k, v);
    return new Response(r.body, { status: r.status, headers: out });
  }
  if (req.method === 'OPTIONS') return J({});
  if (req.method === 'GET' && path === '/') return J({ ok:true, service:'family-hub-bank' });
  if (req.method !== 'POST') throw new Fail('Not found', 404);
  // Memories videos arrive in raw 20 MB pieces (R2 multipart), so the size isn't limited by one request.
  if (path === '/media-part'){
    const hid = url.searchParams.get('hid') || ''; await member(env, req, hid);
    if (!env.PHOTOS) throw new Fail('Photo storage is not set up yet.', 503);
    const id = url.searchParams.get('id') || '', n = +url.searchParams.get('n'), up = url.searchParams.get('up') || '';
    if (!/^[A-Za-z0-9_-]{6,40}$/.test(id) || !(n >= 1 && n <= 100) || !up) throw new Fail('Bad upload');
    const part = await env.PHOTOS.resumeMultipartUpload(`${hid}/${id}_v`, up).uploadPart(n, await req.arrayBuffer());
    return J({ ok:true, n, etag:part.etag });
  }
  const body = await req.json().catch(() => ({}));

  // Plaid tells us when there's something new: just sync that item (the webhook carries no data we trust).
  if (path === '/webhook'){
    if (body.item_id && /^[A-Za-z0-9_-]{10,100}$/.test(body.item_id)){
      const it = await getDoc(env, `plaidItems/${body.item_id}`);
      if (it){
        if (body.webhook_type === 'ITEM' && /ERROR|PENDING_EXPIRATION|PENDING_DISCONNECT/.test(body.webhook_code||'')) await commit(env, [mergeW(env, `households/${it.hid}/banks/${it.id}`, { status:'relink', error:body.error?.display_message || 'Reconnect this bank' })]);
        else ctx.waitUntil(syncItem(env, it).catch(() => {}));
      }
    }
    return J({ ok:true });
  }

  const hid = String(body.hid||''), uid = await member(env, req, hid);
  // The test copy (ai/** branches) shares the live Plaid and Firestore: it must never point a bank's webhook at itself.
  if (env.TEST_WORKER && ['/link-token', '/exchange', '/relinked', '/remove'].includes(path)) throw new Fail('Bank linking is off in test builds. Use the released app.', 403);
  // Memories: photos in R2 under the household id; only members get here (checked above). JPEG only, base64 in JSON.
  if (['/photo-put', '/photo-get', '/photo-del', '/media-start', '/media-done'].includes(path)){
    if (!env.PHOTOS) throw new Fail('Photo storage is not set up yet.', 503);
    const id = String(body.id || ''); if (!/^[A-Za-z0-9_-]{6,40}$/.test(id)) throw new Fail('Bad photo id');
    const key = k => `${hid}/${id}${k}.jpg`;
    if (path === '/photo-put'){
      const put = async (k, b64) => { if (!b64) return; const bin = Uint8Array.from(atob(String(b64)), c => c.charCodeAt(0));
        if (bin.length > 8e6) throw new Fail('Photo too large'); if (bin[0] !== 0xFF || bin[1] !== 0xD8) throw new Fail('Not a JPEG');
        await env.PHOTOS.put(key(k), bin, { httpMetadata:{ contentType:'image/jpeg' } }); };
      await put('', body.full); await put('_t', body.thumb); return J({ ok:true });
    }
    const vkey = `${hid}/${id}_v`;
    if (path === '/media-start'){ const type = String(body.type || 'video/mp4'); if (!/^video\/[a-z0-9.+-]{2,30}$/i.test(type)) throw new Fail('Not a video');
      const mp = await env.PHOTOS.createMultipartUpload(vkey, { httpMetadata:{ contentType:type } }); return J({ ok:true, up:mp.uploadId }); }
    if (path === '/media-done'){ const parts = (Array.isArray(body.parts) ? body.parts : []).slice(0, 100).map(p => ({ partNumber:+p.n, etag:String(p.etag) }));
      const mp = env.PHOTOS.resumeMultipartUpload(vkey, String(body.up || ''));
      if (body.abort){ await mp.abort().catch(() => {}); return J({ ok:true }); }
      const o = await mp.complete(parts); return J({ ok:true, size:o.size }); }
    if (path === '/photo-del'){ await env.PHOTOS.delete([key(''), key('_t'), vkey]); return J({ ok:true }); }
    const o = await env.PHOTOS.get(body.v ? vkey : key(body.t ? '_t' : '')); if (!o) throw new Fail('Photo not found', 404);
    return new Response(o.body, { headers:{ 'content-type':o.httpMetadata?.contentType || 'image/jpeg', 'cache-control':'private, max-age=31536000', 'access-control-allow-origin':'*' } });
  }
  // Place name for a photo: only the rounded coordinates go to OpenStreetMap (never the photo); cached a month.
  if (path === '/geo'){
    const lat = Math.round(+body.lat * 1000) / 1000, lon = Math.round(+body.lon * 1000) / 1000;
    if (!(Math.abs(lat) <= 90 && Math.abs(lon) <= 180) || (!lat && !lon)) throw new Fail('Bad position');
    const q = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=16&accept-language=en&lat=${lat}&lon=${lon}`, cache = caches.default;
    let r = await cache.match(q);
    if (!r){ const f = await fetch(q, { headers:{ 'user-agent':'FamilyHub/1.0 (private family photo app)' } }); if (!f.ok) throw new Fail('Place lookup unavailable', 502);
      r = new Response(await f.text(), { headers:{ 'content-type':'application/json', 'cache-control':'public, max-age=2592000' } }); ctx.waitUntil(cache.put(q, r.clone())); }
    const j = await r.json().catch(() => ({})), a = j.address || {};
    const spot = j.name || a.park || a.leisure || a.amenity || a.tourism || a.shop || a.attraction || '';
    const town = a.city || a.town || a.village || a.municipality || a.county || '';
    return J({ ok:true, place:[spot, town].filter(Boolean).join(', ') || a.state || '', town });
  }
  if (path === '/link-token'){
    let access_token;
    if (body.item){ const it = await getDoc(env, `plaidItems/${body.item}`); if (!it || it.hid !== hid) throw new Fail('Bank not found', 404); access_token = it.access_token; }
    const j = await plaid(env, '/link/token/create', { client_name:'Family Hub', language:'en', country_codes:['CA'], user:{ client_user_id:uid },
      webhook:`${url.origin}/webhook`, ...(access_token ? { access_token } : { products:['transactions'], transactions:{ days_requested:180 } }) });
    return J({ link_token:j.link_token });
  }
  if (path === '/exchange'){
    if (!/^public-/.test(body.public_token||'')) throw new Fail('Missing bank token');
    const j = await plaid(env, '/item/public_token/exchange', { public_token:body.public_token });
    const institution = String(body.institution||'Bank').slice(0,60);
    await commit(env, [setW(env, `plaidItems/${j.item_id}`, { hid, uid, access_token:j.access_token, cursor:'', institution, at:Date.now() }),
      setW(env, `households/${hid}/banks/${j.item_id}`, { institution, by:uid, at:Date.now(), status:'syncing', lastSync:0, accounts:[] })]);
    const r = await syncAll(env, [{ id:j.item_id, hid, access_token:j.access_token, cursor:'', institution }]);
    return J({ ok:true, ...r });
  }
  // Family Hub AI: the app runs the conversation and makes the changes itself; this relays model calls
  // (so the model and allowance stay on your Cloudflare account) and reads web pages for it.
  if (path === '/ai'){
    // force / fail: testing switches (answer with one provider only / treat some as rate-limited to check failover)
    const ids = new Set(AI.PROVIDERS.map(p => p.id));
    try {
      const r = await AI.run(env, FS, { messages:AI.cleanMessages(body.messages), tools:Array.isArray(body.tools) ? body.tools.slice(0, 30) : undefined,
        json:body.json && typeof body.json === 'object' ? body.json : undefined, think:!!body.think, max:Math.min(4000, Math.max(200, +body.max || 1500)),
        force:ids.has(body.force) ? body.force : undefined, fail:Array.isArray(body.fail) ? body.fail.filter(x => ids.has(x)) : [] });
      return J({ ok:true, ...r });
    } catch (e){ if (e.code === 'AI_RESTING' || e.code === 'AI_DOWN') return J({ error:e.message, code:e.code, until:e.until, tried:e.tried }, e.status); throw e; }
  }
  // recipes: one page the family chose, or TheMealDB (key in the MEALDB_KEY secret; free test key otherwise)
  if (path === '/recipe-import'){
    try { return J(await importRecipe(body.url)); }
    catch (e){ if (e instanceof RecipeFail) return J({ ok:false, error:e.message, ...e.extra }, e.status); throw e; }
  }
  if (path === '/mealdb'){
    try { return J({ ok:true, recipes:await mealdb(env, ctx, body) }); }
    catch (e){ if (e instanceof RecipeFail) return J({ ok:false, error:e.message }, e.status); throw e; }
  }
  if (path === '/fs-usage'){ const p = fsPending(), d = await getDoc(env, `fsUsage/${pacDay()}`).catch(() => null) || {};
    const sum = pre => { const o = {}; for (const [k, v] of Object.entries(d)) if (k.startsWith(pre)) o[k.slice(2)] = +v || 0; for (const [k, v] of Object.entries(pre==='r_' ? p.reads : p.writes)) if (p.day===pacDay()) o[k] = (o[k] || 0) + v; return o; };
    return J({ ok:true, day:pacDay(), reads:sum('r_'), writes:sum('w_') }); }
  if (path === '/ai-usage') return J({ ok:true, used:Math.round(await AI.usedToday(env, getDoc)), daily:AI.DAILY, ...(await AI.usage(env, FS)) });
  // This week's flyer prices (Flipp's public search) for the household's postal code; cached 6 h per search.
  if (path === '/flyers'){
    const postal = String(body.postal||'').toUpperCase().replace(/\s+/g, '');
    if (!/^[A-Z]\d[A-Z]\d[A-Z]\d$/.test(postal)) throw new Fail('Add a valid postal code first.', 400);
    const terms = [...new Set((Array.isArray(body.terms) ? body.terms : []).map(t => String(t).trim().toLowerCase().slice(0, 40)).filter(Boolean))].slice(0, 15);
    const results = await Promise.all(terms.map(async q => {
      const u = `https://backflipp.wishabi.com/flipp/items/search?locale=en-ca&postal_code=${postal}&q=${encodeURIComponent(q)}`;
      let r = await caches.default.match(u);
      if (!r){
        const f = await fetch(u, { headers:{ 'user-agent':'Mozilla/5.0 (FamilyHub)' } }).catch(() => null);
        if (!f?.ok) return { q, deals:[] };
        r = new Response(f.body, f); r.headers.set('cache-control', 'max-age=21600'); ctx.waitUntil(caches.default.put(u, r.clone()));
      }
      const words = q.split(/\s+/).map(w => w.replace(/s$/, '')).filter(w => w.length > 2);
      const all = ((await r.json().catch(() => ({}))).items || []).filter(x => +x.current_price > 0).map(x => ({ name:String(x.name||'').slice(0, 90),
        store:String(x.merchant_name||'').slice(0, 40), price:+x.current_price, unit:String(x.post_price_text||'').replace(/^\//, '').slice(0, 12),
        story:String(x.sale_story||'').slice(0, 40), until:String(x.valid_to||'').slice(0, 10) }));
      const hit = all.filter(x => words.every(w => x.name.toLowerCase().includes(w)));
      // the 4 cheapest, plus the cheapest at every other store (for "which store is cheapest for our list")
      const pool = (hit.length ? hit : all).sort((a, b) => a.price - b.price), seen = new Set(), deals = [];
      for (const d of pool){ const st = d.store.toLowerCase(); if (deals.length < 4 || !seen.has(st)){ deals.push(d); seen.add(st); } if (deals.length >= 12) break; }
      return { q, deals };
    }));
    return J({ ok:true, at:Date.now(), results });
  }
  if (path === '/web') return J({ ok:true, ...(await AI.readPage(body.url)) });
  if (path === '/review'){ const h = await getDoc(env, `households/${hid}`); if (h?.review?.date) await commit(env, [mergeW(env, `households/${hid}`, { review:{ ...h.review, date:'' } })]); const r = await reviewAndTell(env, hid, uid) || {}; return J({ ok:true, ideas:r.ideas, alerts:r.alerts }); }
  if (path === '/sync') return J({ ok:true, ...(await syncAll(env, await itemsOf(env, hid), uid)) });
  if (path === '/notify-chat'){
    const text = String(body.text||'').slice(0, 240); if (!text) throw new Fail('Nothing to send');
    const h = await getDoc(env, `households/${hid}`), name = String(h?.names?.[uid] || 'Your partner').split(' ')[0];
    return J({ ok:true, ...(await Push.send(env, FS, hid, { kind:'chat', tab:'ask', tag:'chat', title:`${name} in Ask AI`, body:text, except:uid })) });
  }
  // Free receipt reading: Gemma 4 on Workers AI can read photos.
  if (path === '/receipt'){
    const img = String(body.image || ''); if (!/^[A-Za-z0-9+/=]{100,}$/.test(img) || img.length > 2_500_000) throw new Fail('That photo is too big or not an image.');
    const r = await AI.run(env, FS, { messages:[{ role:'user', content:[{ type:'text', text:String(body.prompt || 'Read this store receipt.').slice(0, 2000) }, { type:'image_url', image_url:{ url:`data:image/jpeg;base64,${img}` } }] }], json:body.kind === 'paystub' ? AI.PAYSTUB_SCHEMA : AI.RECEIPT_SCHEMA, max:2000 });
    let out = {}; try { out = JSON.parse(r.message.content || '{}'); } catch { throw new Fail('Couldn’t read that receipt. Try a clearer photo.'); }
    return J({ ok:true, receipt:out, left:r.left });
  }
  // Loan statement (photo, screenshot of the lender's app, or PDF) -> the numbers the debt plan needs. A PDF becomes
  // text with Workers AI toMarkdown (free), then any provider reads it; photos go to the vision model.
  if (path === '/loan-doc'){
    const td = /^\d{4}-\d\d-\d\d$/.test(body.today) ? body.today : ymd(new Date());
    const prompt = `Read this Canadian loan, line of credit or credit card statement (or a screenshot of the lender's app). Today is ${td}. Give only these facts about the loan: lender (company name, short), balance (amount owing now), apr (yearly interest rate in %, 0 if not shown), payment (the regular payment; for a credit card the minimum payment), frequency (weekly, biweekly, semimonthly or monthly; empty if not shown), nextDue (next payment date YYYY-MM-DD, empty if not shown), lastPayment (final payment or maturity date YYYY-MM-DD, empty if not shown), asOf (date of the statement or balance, YYYY-MM-DD, empty if not shown), original (original loan amount, 0 if not shown). Numbers without $ or commas. Never include account numbers, names or addresses.`;
    let content;
    if (body.pdf){
      const pdf = String(body.pdf); if (!/^[A-Za-z0-9+/=]{100,}$/.test(pdf) || pdf.length > 6_000_000) throw new Fail('That PDF is too big (4 MB at most).');
      const bin = atob(pdf), bytes = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      const [md] = await env.AI.toMarkdown([{ name:'statement.pdf', blob:new Blob([bytes], { type:'application/pdf' }) }]);
      const text = String(md?.data || '').replace(/\n{3,}/g, '\n\n').trim();
      if (text.replace(/[^a-z0-9]/gi, '').length < 80) throw new Fail('That PDF has no text in it (a scan). Take a screenshot or photo of the page instead.');
      content = `${prompt}\n\nStatement text:\n${text.slice(0, 14000)}`;
    } else {
      const img = String(body.image || ''); if (!/^[A-Za-z0-9+/=]{100,}$/.test(img) || img.length > 2_500_000) throw new Fail('That photo is too big or not an image.');
      content = [{ type:'text', text:prompt }, { type:'image_url', image_url:{ url:`data:image/jpeg;base64,${img}` } }];
    }
    const r = await AI.run(env, FS, { messages:[{ role:'user', content }], json:AI.LOAN_SCHEMA, max:1500 });
    let out; try { out = JSON.parse(r.message.content || '{}'); } catch { throw new Fail('Couldn’t read that statement. Try a clearer photo, or the PDF.'); }
    return J({ ok:true, loan:out, by:r.label || '' });
  }
  if (path === '/push-test') return J({ ok:true, ...(await Push.send(env, FS, hid, { kind:'test', title:'Family Hub', body:'Notifications are working on this phone.', only:uid })) });
  if (path === '/relinked'){ const it = await getDoc(env, `plaidItems/${body.item}`); if (!it || it.hid !== hid) throw new Fail('Bank not found', 404); return J({ ok:true, ...(await syncAll(env, [it])) }); }
  if (path === '/remove'){
    const it = await getDoc(env, `plaidItems/${body.item}`); if (!it || it.hid !== hid) throw new Fail('Bank not found', 404);
    await plaid(env, '/item/remove', { access_token:it.access_token }).catch(() => {});
    await commit(env, [delW(env, `plaidItems/${it.id}`), delW(env, `households/${hid}/banks/${it.id}`)]);
    return J({ ok:true });
  }
  throw new Fail('Not found', 404);
}

export default {
  async fetch(req, env, ctx){
    try { return await handle(req, env, ctx); }
    catch (e){ return J({ error:e.message || 'Something went wrong' }, e.status || 500); }
    finally { ctx.waitUntil(flushFs(env).catch(() => {})); }
  },
  async scheduled(event, env, ctx){
    const items = await runQuery(env, '', { from:[{ collectionId:'plaidItems' }] });
    // Sync banks first, then the once-a-day review for each household (skips if already done today).
    ctx.waitUntil(syncAll(env, items).then(async () => { for (const hid of [...new Set(items.map(i => i.hid))]) await reviewAndTell(env, hid).catch(() => {}); }).finally(() => flushFs(env, true).catch(() => {})));
  },
};

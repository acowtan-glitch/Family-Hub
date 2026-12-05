// Family Hub AI on Cloudflare Workers AI (free daily allowance), plus the daily money review.
import { leaks, PER_MONTH } from '../../src/plan.js';
import { payeeKey, addDays, dayDiff, ymd, BILL_CATS } from '../../src/shared.js';

export const MODEL = '@cf/google/gemma-4-26b-a4b-it';
// Neurons per token for this model (Cloudflare pricing page): 9,091 per M input, 27,273 per M output.
const NEURONS_IN = 9091 / 1e6, NEURONS_OUT = 27273 / 1e6;
export const DAILY = 10000;            // free allowance, resets 00:00 UTC
const CHAT_CAP = 9000;                 // keep the last 1,000 for the background review

const dayKey = () => new Date().toISOString().slice(0, 10);
const torontoDay = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Toronto' });

// ---------- allowance ----------
export async function usedToday(env, getDoc){
  const d = await getDoc(env, `aiUsage/${dayKey()}`);
  return +(d?.neurons || 0);
}
async function addUsage(env, fs, n){
  await fs.commit(env, [{ transform:{ document:fs.docName(env, `aiUsage/${dayKey()}`), fieldTransforms:[{ fieldPath:'neurons', increment:{ doubleValue:n } }, { fieldPath:'calls', increment:{ integerValue:'1' } }] } }]);
}
const neuronsOf = u => (u?.prompt_tokens || 0) * NEURONS_IN + (u?.completion_tokens || 0) * NEURONS_OUT;

// One model call. messages/tools are OpenAI chat format. Throws a friendly error when the day's allowance is spent.
export const PAYSTUB_SCHEMA = { type:'object', additionalProperties:false, required:['employer','payDate','regHours','regRate','otHours','otRate','gross','net','cpp','ei','tax','union','rrsp','other','ytdGross'], properties:{ employer:{ type:'string' }, payDate:{ type:'string' }, regHours:{ type:'number' }, regRate:{ type:'number' }, otHours:{ type:'number' }, otRate:{ type:'number' }, gross:{ type:'number' }, net:{ type:'number' }, cpp:{ type:'number' }, ei:{ type:'number' }, tax:{ type:'number' }, union:{ type:'number' }, rrsp:{ type:'number' }, other:{ type:'number' }, ytdGross:{ type:'number' } } };
export const RECEIPT_SCHEMA = { type:'object', additionalProperties:false, required:['store','date','total','category','items'], properties:{
  store:{ type:'string' }, date:{ type:'string', description:'YYYY-MM-DD or empty' }, total:{ type:'number' }, category:{ type:'string' },
  items:{ type:'array', items:{ type:'object', additionalProperties:false, required:['name','qty'], properties:{ name:{ type:'string' }, qty:{ type:'number' } } } } } };
export async function run(env, fs, { messages, tools, json, think = false, max = 1500, cap = CHAT_CAP }){
  const used = await usedToday(env, fs.getDoc);
  if (used >= cap){ const e = new Error('The free AI allowance for today is used up. It resets at 7pm (8pm in summer). The built-in reader still works for quick-adds.'); e.status = 429; e.code = 'AI_DAILY_LIMIT'; throw e; }
  const input = { messages, max_completion_tokens: max, temperature: 0.3, chat_template_kwargs: { enable_thinking: !!think } };
  if (tools?.length) input.tools = tools;
  if (json) input.response_format = { type:'json_schema', json_schema:{ name:'out', schema:json, strict:true } };
  let r;
  try { r = await env.AI.run(MODEL, input); }
  catch (e){ const err = new Error(/limit|quota|neuron|4006/i.test(String(e.message)) ? 'The free AI allowance for today is used up. It resets at 7pm.' : 'The AI is not responding right now. Try again in a minute. (' + String(e?.message || e).replace(/\s+/g, ' ').slice(0, 120) + ')'); err.status = 502; console.log('ai.run failed', String(e?.message || e).slice(0, 300)); throw err; }
  const n = neuronsOf(r.usage) || (JSON.stringify(messages).length / 4 * NEURONS_IN + 300 * NEURONS_OUT);
  await addUsage(env, fs, Math.round(n * 100) / 100).catch(() => {});
  const msg = r.choices?.[0]?.message || { role:'assistant', content: r.response || '' };
  return { message:{ role:'assistant', content: msg.content || '', ...(msg.tool_calls?.length ? { tool_calls: msg.tool_calls } : {}) }, finish: r.choices?.[0]?.finish_reason, neurons:n, left: Math.max(0, Math.round(DAILY - used - n)) };
}

// Sanitise what the app sends: chat messages only, bounded size.
export function cleanMessages(ms){
  if (!Array.isArray(ms) || !ms.length || ms.length > 60) throw Object.assign(new Error('Bad request'), { status:400 });
  const out = ms.map(m => {
    const role = ['system','user','assistant','tool'].includes(m?.role) ? m.role : null; if (!role) throw Object.assign(new Error('Bad request'), { status:400 });
    const o = { role, content: typeof m.content === 'string' ? m.content : '' };
    if (role === 'assistant' && Array.isArray(m.tool_calls)) o.tool_calls = m.tool_calls.slice(0, 10).map(t => ({ id:String(t.id||'').slice(0,80), type:'function', function:{ name:String(t.function?.name||'').slice(0,60), arguments:String(t.function?.arguments||'{}').slice(0,8000) } }));
    if (role === 'tool') o.tool_call_id = String(m.tool_call_id||'').slice(0,80);
    return o;
  });
  if (JSON.stringify(out).length > 120000) throw Object.assign(new Error('That conversation is too long. Start a new chat.'), { status:400 });
  return out;
}

// ---------- reading a web page (free) ----------
export async function readPage(raw){
  let u; try { u = new URL(String(raw)); } catch { throw Object.assign(new Error('That is not a web address.'), { status:400 }); }
  if (!/^https?:$/.test(u.protocol) || /^(localhost|127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|\[|0\.)/i.test(u.hostname) || !u.hostname.includes('.'))
    throw Object.assign(new Error('That address can’t be opened.'), { status:400 });
  const r = await fetch(u.toString(), { headers:{ 'user-agent':'Mozilla/5.0 (Linux; Android 14) FamilyHub/1.0', accept:'text/html,text/plain,application/json' }, redirect:'follow', cf:{ cacheTtl:600 } });
  if (!r.ok) throw Object.assign(new Error(`The page answered ${r.status}.`), { status:502 });
  const type = r.headers.get('content-type') || '';
  if (!/text|json|xml/.test(type)) throw Object.assign(new Error('That page isn’t text.'), { status:415 });
  let t = (await r.text()).slice(0, 600000);
  const title = (t.match(/<title[^>]*>([^<]{0,200})/i) || [])[1] || '';
  if (/html/.test(type)) t = t.replace(/<(script|style|noscript|svg|head)[\s\S]*?<\/\1>/gi, ' ').replace(/<br\s*\/?>|<\/(p|div|li|tr|h\d)>/gi, '\n').replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#39;|&apos;/g, "'").replace(/&quot;/g, '"');
  t = t.replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n').trim();
  return { url:u.toString(), title:title.trim(), text:t.slice(0, 7000), truncated:t.length > 7000 };
}

// ---------- daily review (runs on the server's schedule) ----------
const REVIEW_SCHEMA = { type:'object', additionalProperties:false, required:['ideas'], properties:{ ideas:{ type:'array', items:{ type:'object', additionalProperties:false, required:['title','detail','yearly_saving','ask'], properties:{
  title:{ type:'string' }, detail:{ type:'string' }, yearly_saving:{ type:'number' }, ask:{ type:'string' } } } } } };
const r2 = n => Math.round(n * 100) / 100;

// Free checks that need no AI: bills that went up, and the same charge twice.
function alertsFor(txns, bills, today){
  const out = [], since = addDays(today, -21), bank = txns.filter(t => t.source === 'bank' && t.kind !== 'income' && !t.pending && t.date >= since);
  for (const b of bills.filter(b => !b.paidOn && +b.amount > 0)){
    const k = payeeKey(b.name); if (!k) continue;
    const last = bank.filter(t => payeeKey(t.note) === k).sort((a, c) => c.date.localeCompare(a.date))[0];
    if (last && +last.amount > +b.amount * 1.03 && +last.amount - +b.amount >= 2) out.push({ kind:'increase', id:`inc:${b.id}:${last.date}`, text:`${b.name} charged ${'$'+(+last.amount).toFixed(2)} on ${last.date}, up from ${'$'+(+b.amount).toFixed(2)}.`, bill:b.id, amount:+last.amount });
  }
  const seen = {};
  for (const t of bank.sort((a, c) => a.date.localeCompare(c.date))){
    if (t.generic || BILL_CATS.includes(t.category)) continue;
    const k = `${payeeKey(t.note)}|${(+t.amount).toFixed(2)}`, prev = seen[k];
    if (prev && dayDiff(prev.date, t.date) <= 2 && +t.amount >= 10) out.push({ kind:'duplicate', id:`dup:${prev.id}:${t.id}`, text:`${t.note} charged ${'$'+(+t.amount).toFixed(2)} twice (${prev.date} and ${t.date}). Check it isn’t a double charge.`, txn:t.id });
    seen[k] = t;
  }
  return out.slice(0, 6);
}

export async function reviewHousehold(env, fs, hid){
  const today = torontoDay(), home = await fs.getDoc(env, `households/${hid}`);
  if (!home || home.review?.date === today) return null;
  const since = addDays(today, -90);
  const txns = (await fs.runQuery(env, `households/${hid}`, { from:[{ collectionId:'txns' }], where:{ fieldFilter:{ field:{ fieldPath:'date' }, op:'GREATER_THAN_OR_EQUAL', value:{ stringValue:since } } } }))
    .filter(t => t.date && !t.pending);
  const bills = await fs.runQuery(env, `households/${hid}`, { from:[{ collectionId:'bills' }] });
  const debts = await fs.runQuery(env, `households/${hid}`, { from:[{ collectionId:'debts' }] }).catch(() => []);
  const goals = await fs.runQuery(env, `households/${hid}`, { from:[{ collectionId:'goals' }] }).catch(() => []);
  const alerts = alertsFor(txns, bills, today);
  let ideas = [];
  if (txns.length >= 15){
    const L = leaks({ txns, bills, today }), cats = {}, payees = {};
    for (const t of txns) if (t.kind !== 'income'){ const m = t.date.slice(0, 7); (cats[m] ||= {})[t.category || 'Other'] = r2((cats[m][t.category || 'Other'] || 0) + (+t.amount || 0));
      if (!t.generic){ const k = payeeKey(t.note); if (k){ const p = payees[k] ||= { name:t.note, n:0, total:0 }; p.n++; p.total = r2(p.total + (+t.amount || 0)); } } }
    const summary = { today, spendingByMonth:cats, topPlaces90d:Object.values(payees).sort((a, b) => b.total - a.total).slice(0, 15),
      bills:bills.filter(b => !b.paidOn).map(b => ({ name:b.name, amount:b.amount, repeat:b.repeat, category:b.category, perMonth:r2((+b.amount || 0) * (PER_MONTH[b.repeat] ?? 1)) })),
      debts:debts.map(d => ({ name:d.name, balance:d.balance, apr:d.apr, payment:d.payment, repeat:d.repeat })), goals:goals.map(g => ({ name:g.name, target:g.target })),
      overlaps:L.overlaps, habits:L.habits, fees:L.fees, rising:L.rising, cardPurchasesWithoutStoreName:L.unnamed, pay:home.pays || [], memory:(home.memory || []).slice(0, 30) };
    const sys = `You review a couple's household finances (Ontario, Canada; CAD) once a day for their Family Hub app and suggest the most valuable ways to save money or reduce stress. Be specific to their numbers, practical and kind. No generic advice like "make a budget". Prefer: cancelling overlapping subscriptions, paying down the most expensive debt first, calling providers to lower bills (phone, internet, insurance), cutting a frequent habit in half, avoiding payday loans, building a small emergency fund, government benefits they may be missing. Each idea: a short title, 1-2 sentence detail with their real numbers, an honest yearly_saving estimate in dollars (0 if not a saving), and "ask": a first-person request the user could send to their assistant to act on it (e.g. "Help me compare cheaper phone plans than our $85 Bell bill"). Give 3 to 5 ideas, best first.`;
    try {
      const r = await run(env, fs, { messages:[{ role:'system', content:sys }, { role:'user', content:`Household summary (JSON):\n${JSON.stringify(summary)}` }], json:REVIEW_SCHEMA, think:true, max:2500, cap:DAILY - 200 });
      ideas = (JSON.parse(r.message.content || '{}').ideas || []).slice(0, 5).map((x, i) => ({ id:`${today}-${i}`, title:String(x.title).slice(0, 120), detail:String(x.detail).slice(0, 400), yearly:Math.max(0, Math.round(+x.yearly_saving || 0)), ask:String(x.ask).slice(0, 300) }));
    } catch (e){ /* allowance spent or model busy: alerts still go out */ }
  }
  await fs.commit(env, [fs.mergeW(env, `households/${hid}`, { review:{ date:today, at:Date.now(), ideas, alerts } })]);
  const seen = new Set([...(home.review?.alerts || []).map(a => a.id), ...(home.reviewHide || [])]);
  return { ideas:ideas.length, alerts:alerts.length, newAlerts:alerts.filter(a => !seen.has(a.id)).map(a => a.text), topIdea:ideas[0] ? `${ideas[0].title}${ideas[0].yearly ? ` (about $${ideas[0].yearly}/yr)` : ''}` : '' };
}

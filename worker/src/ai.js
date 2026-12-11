// Family Hub AI: a chain of free model providers (strongest first). On a rate limit, used-up quota, slow start, outage or a
// malformed tool call the same request goes to the next provider, so answers keep coming. Keys are Worker secrets
// (GROQ_API_KEY, OPENROUTER_API_KEY), deployed from GitHub Actions secrets; a provider without a key is skipped.
// None of these providers train on the prompts (Gemini's free tier does, so it is not used). Plus the daily money review.
import { leaks, PER_MONTH } from '../../src/plan.js';
import { payeeKey, addDays, dayDiff, ymd, BILL_CATS } from '../../src/shared.js';

export const MODEL = '@cf/google/gemma-4-26b-a4b-it';
// Neurons per token for this model (Cloudflare pricing page): 9,091 per M input, 27,273 per M output.
const NEURONS_IN = 9091 / 1e6, NEURONS_OUT = 27273 / 1e6;
export const DAILY = 10000;            // Cloudflare free allowance, resets 00:00 UTC
const CHAT_CAP = 9000;                 // keep the last 1,000 for the background review
const FIRST_TOKEN_MS = 8000, TOTAL_MS = 45000;

// Free limits from each provider's docs (Dec 2026). OpenRouter's 50 requests/day are shared by all its free models.
// (Nemotron 3 Ultra was dropped: OpenRouter only serves it free to accounts that allow training on prompts.)
export const PROVIDERS = [
  { id:'groq_qwen', label:'Groq · Qwen 3.8 27B', kind:'openai', url:'https://api.groq.com/openai/v1/chat/completions', model:'qwen/qwen3.8-27b', key:'GROQ_API_KEY', rpd:1000, tpd:200000, tpm:8000 },
  { id:'groq_oss', label:'Groq · GPT-OSS 120B', kind:'openai', url:'https://api.groq.com/openai/v1/chat/completions', model:'openai/gpt-oss-120b', key:'GROQ_API_KEY', rpd:1000, tpd:200000, tpm:8000, extra:think => ({ reasoning_effort: think ? 'medium' : 'low' }), json:true },
  { id:'cf_gemma', label:'Cloudflare · Gemma 4 26B', kind:'cf', json:true, vision:true },
  { id:'or_gemma', label:'OpenRouter · Gemma 4 31B', kind:'openai', url:'https://openrouter.ai/api/v1/chat/completions', model:'google/gemma-4-31b-it:free', key:'OPENROUTER_API_KEY', pool:'openrouter', rpd:50, extra:() => ({ provider:{ data_collection:'deny' } }) },
];
const P = Object.fromEntries(PROVIDERS.map(p => [p.id, p]));
const poolOf = p => p.pool || p.id;
const has = (env, p) => p.kind === 'cf' ? !!env.AI : !!env[p.key];

const dayKey = () => new Date().toISOString().slice(0, 10);
const nextUtcMidnight = () => { const d = new Date(); d.setUTCHours(24, 0, 0, 0); return d.getTime(); };
const torontoDay = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Toronto' });

// ---------- usage and provider state (Firestore: aiUsage/{UTC day}, aiChain/state) ----------
// short in-memory caches per Worker instance, so an AI call doesn't re-read Firestore each time
let usedMemo = { day:'', v:0, at:0 }, stateMemo = null, stateAt = 0;
export async function usedToday(env, getDoc){
  if (usedMemo.day === dayKey() && Date.now() - usedMemo.at < 30000) return usedMemo.v;
  const d = await getDoc(env, `aiUsage/${dayKey()}`);
  usedMemo = { day:dayKey(), v:+(d?.neurons || 0), at:Date.now() }; return usedMemo.v;
}
async function addUsage(env, fs, pid, tokens, neurons){
  const t = [{ fieldPath:`calls_${pid}`, increment:{ integerValue:'1' } }, { fieldPath:`tokens_${pid}`, increment:{ integerValue:String(Math.round(tokens)) } }];
  if (neurons && usedMemo.day === dayKey()) usedMemo.v += neurons;
  if (neurons) t.push({ fieldPath:'neurons', increment:{ doubleValue:Math.round(neurons * 100) / 100 } }, { fieldPath:'calls', increment:{ integerValue:'1' } });
  await fs.commit(env, [{ transform:{ document:fs.docName(env, `aiUsage/${dayKey()}`), fieldTransforms:t } }]);
}
const neuronsOf = u => (u?.prompt_tokens || 0) * NEURONS_IN + (u?.completion_tokens || 0) * NEURONS_OUT;
async function getState(env, fs){
  if (stateMemo && Date.now() - stateAt < 20000) return stateMemo;
  stateMemo = (await fs.getDoc(env, 'aiChain/state').catch(() => null)) || {}; stateAt = Date.now(); return stateMemo;
}
async function saveState(env, fs, patch){ if (stateMemo) stateMemo = { ...stateMemo, ...patch }; await fs.commit(env, [fs.mergeW(env, 'aiChain/state', patch)]).catch(() => {}); }

class ProviderError extends Error {
  // kind: limit (rate limit / quota: skip until `until`), down (outage, timeout), bad (malformed reply: just try the next one)
  // local: the stop only applies to this call (a caller's own cap, a test switch), so it is not saved for everyone
  constructor(kind, msg, until, local = false){ super(msg); this.kind = kind; this.until = until; this.local = local; }
}
const secs = v => { if (v == null || v === '') return null; const m = String(v).match(/^(?:(\d+)h)?(?:(\d+)m)?(?:([\d.]+)s)?$/); if (m && (m[1]||m[2]||m[3])) return (+(m[1]||0))*3600 + (+(m[2]||0))*60 + (+(m[3]||0)); return isFinite(+v) ? +v : null; };

// ---------- OpenAI-compatible providers (Groq, OpenRouter), streamed so a slow start can be cut at 8 s ----------
async function callOpenAI(env, p, { messages, tools, json, think, max }){
  const stream = !json; // Groq's structured outputs don't support streaming
  const body = { model:p.model, messages, max_tokens:max, temperature:0.3, stream, ...(p.extra ? p.extra(think) : {}) };
  if (tools?.length){ body.tools = tools; body.tool_choice = 'auto'; }
  if (json) body.response_format = { type:'json_schema', json_schema:{ name:'out', schema:json, strict:true } };
  const ctl = new AbortController(); let first = !stream; // not streamed (JSON): only the total time limit applies
  const t1 = setTimeout(() => { if (!first) ctl.abort('first'); }, FIRST_TOKEN_MS), t2 = setTimeout(() => ctl.abort('total'), TOTAL_MS);
  try {
    let r;
    try { r = await fetch(p.url, { method:'POST', signal:ctl.signal, headers:{ 'content-type':'application/json', authorization:`Bearer ${env[p.key]}`, ...(p.pool === 'openrouter' ? { 'X-Title':'Family Hub' } : {}) }, body:JSON.stringify(body) }); }
    catch (e){ throw new ProviderError('down', ctl.signal.aborted ? `no answer within ${FIRST_TOKEN_MS/1000} s` : String(e?.message || e).slice(0, 120), Date.now() + 60000); }
    if (!r.ok){
      const txt = (await r.text().catch(() => '')).slice(0, 400);
      if (r.status === 429){
        const ra = secs(r.headers.get('retry-after')), rs = +r.headers.get('x-ratelimit-reset');
        const until = ra != null ? Date.now() + Math.max(5, ra) * 1000 : rs > 1e12 ? rs : rs > 1e9 ? rs * 1000 : /per day|daily|per-day|\(RPD\)|\(TPD\)|requests per day|tokens per day/i.test(txt) ? nextUtcMidnight() : Date.now() + 60000;
        let msg = txt; try { msg = JSON.parse(txt).error?.message || txt; } catch {}
        throw new ProviderError('limit', `rate limit (retry after ${ra ?? '?'} s): ${String(msg).replace(/organization `[^`]*`/, 'org').slice(0, 300)}`, until);
      }
      if (r.status === 402 || r.status === 401 || r.status === 403) throw new ProviderError('limit', `${r.status}: ${txt.slice(0, 160)}`, Date.now() + 3600e3);
      if (r.status === 404) throw new ProviderError('limit', `not available: ${txt.slice(0, 160)}`, Date.now() + 6 * 3600e3); // e.g. no free endpoint meets "no data collection"
      if (r.status === 413) throw new ProviderError('bad', 'request too large for this provider'); // this request only
      if (r.status >= 500) throw new ProviderError('down', `${r.status}: ${txt.slice(0, 160)}`, Date.now() + 120000);
      throw new ProviderError('bad', `${r.status}: ${txt.slice(0, 200)}`); // e.g. Groq "tool_use_failed"
    }
    if (!stream){
      const j = await r.json().catch(() => null); first = true;
      const m = j?.choices?.[0]?.message; if (!m) throw new ProviderError('bad', 'no message in the reply');
      return { message:{ role:'assistant', content:m.content || '', ...(m.tool_calls?.length ? { tool_calls:m.tool_calls } : {}) }, finish:j.choices[0].finish_reason, usage:j.usage };
    }
    // read the stream: text deltas and tool_call deltas (by index), usage at the end
    const reader = r.body.getReader(), dec = new TextDecoder(); let buf = '', content = '', finish = null, usage = null; const calls = [];
    for (;;){
      let chunk; try { chunk = await reader.read(); } catch (e){ throw new ProviderError('down', ctl.signal.reason === 'first' ? `no answer within ${FIRST_TOKEN_MS/1000} s` : 'stream cut off', Date.now() + 60000); }
      if (chunk.done) break;
      buf += dec.decode(chunk.value, { stream:true });
      let i; while ((i = buf.indexOf('\n')) >= 0){
        const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
        if (!line.startsWith('data:')) continue;           // ":" lines are keep-alive comments
        const data = line.slice(5).trim(); if (data === '[DONE]') continue;
        let j; try { j = JSON.parse(data); } catch { continue; }
        if (j.error) throw new ProviderError(/rate|limit|quota/i.test(JSON.stringify(j.error)) ? 'limit' : 'bad', String(j.error.message || JSON.stringify(j.error)).slice(0, 200), Date.now() + 60000);
        first = true;
        const c = j.choices?.[0], d = c?.delta || {};
        if (d.content) content += d.content;
        for (const tc of d.tool_calls || []){ const k = tc.index ?? calls.length; const o = calls[k] ||= { id:'', type:'function', function:{ name:'', arguments:'' } };
          if (tc.id) o.id = tc.id; if (tc.function?.name) o.function.name += tc.function.name; if (tc.function?.arguments) o.function.arguments += tc.function.arguments; }
        if (c?.finish_reason) finish = c.finish_reason;
        usage = j.usage || j.x_groq?.usage || usage;
      }
    }
    const tool_calls = calls.filter(Boolean).map((t, i) => ({ ...t, id:t.id || `call_${Date.now().toString(36)}_${i}` }));
    return { message:{ role:'assistant', content, ...(tool_calls.length ? { tool_calls } : {}) }, finish, usage };
  } finally { clearTimeout(t1); clearTimeout(t2); }
}

// ---------- Cloudflare Workers AI ----------
async function callCF(env, fs, { messages, tools, json, think, max, cap }){
  const used = await usedToday(env, fs.getDoc);
  if (used >= cap) throw new ProviderError('limit', 'daily allowance used', nextUtcMidnight(), cap < DAILY); // the review keeps the last 1,000
  const input = { messages, max_completion_tokens: max, temperature: 0.3, chat_template_kwargs: { enable_thinking: !!think } };
  if (tools?.length) input.tools = tools;
  if (json) input.response_format = { type:'json_schema', json_schema:{ name:'out', schema:json, strict:true } };
  let r, timer;
  try { r = await Promise.race([env.AI.run(MODEL, input), new Promise((_, no) => { timer = setTimeout(() => no(new Error('timeout')), TOTAL_MS); })]); }
  catch (e){ const m = String(e?.message || e);
    if (/limit|quota|neuron|4006/i.test(m)) throw new ProviderError('limit', m.slice(0, 160), nextUtcMidnight());
    if (/8007|valid JSON/i.test(m)) throw new ProviderError('bad', m.slice(0, 160));
    throw new ProviderError('down', m.slice(0, 160), Date.now() + 120000); }
  finally { clearTimeout(timer); }
  const msg = r.choices?.[0]?.message || { role:'assistant', content: r.response || '' };
  const usage = r.usage || { prompt_tokens:JSON.stringify(messages).length / 4, completion_tokens:300 };
  return { message:{ role:'assistant', content: msg.content || '', ...(msg.tool_calls?.length ? { tool_calls: msg.tool_calls } : {}) }, finish: r.choices?.[0]?.finish_reason, usage, neurons:neuronsOf(usage) };
}

// A reply is malformed when a tool call names an unknown tool or its arguments are not JSON objects (one, or several
// glued together, which the app splits). Then the next provider gets the same request.
function malformed(message, tools){
  const names = new Set((tools || []).map(t => t.function?.name));
  for (const tc of message.tool_calls || []){
    if (!names.has(tc.function?.name)) return `unknown tool ${String(tc.function?.name).slice(0, 40)}`;
    const a = String(tc.function?.arguments || '{}').trim();
    try { const v = JSON.parse(a || '{}'); if (!v || typeof v !== 'object' || Array.isArray(v)) return 'arguments not an object'; }
    catch { if (!/^\{[\s\S]*\}$/.test(a)) return 'arguments not JSON'; }
  }
  return '';
}

export const PAYSTUB_SCHEMA = { type:'object', additionalProperties:false, required:['employer','payDate','regHours','regRate','otHours','otRate','gross','net','cpp','ei','tax','union','rrsp','other','ytdGross'], properties:{ employer:{ type:'string' }, payDate:{ type:'string' }, regHours:{ type:'number' }, regRate:{ type:'number' }, otHours:{ type:'number' }, otRate:{ type:'number' }, gross:{ type:'number' }, net:{ type:'number' }, cpp:{ type:'number' }, ei:{ type:'number' }, tax:{ type:'number' }, union:{ type:'number' }, rrsp:{ type:'number' }, other:{ type:'number' }, ytdGross:{ type:'number' } } };
export const LOAN_SCHEMA = { type:'object', additionalProperties:false, required:['lender','balance','apr','payment','frequency','nextDue','lastPayment','asOf','original'], properties:{
  lender:{ type:'string' }, balance:{ type:'number' }, apr:{ type:'number' }, payment:{ type:'number' }, frequency:{ type:'string', enum:['weekly','biweekly','semimonthly','monthly',''] },
  nextDue:{ type:'string' }, lastPayment:{ type:'string' }, asOf:{ type:'string' }, original:{ type:'number' } } };
export const RECEIPT_SCHEMA = { type:'object', additionalProperties:false, required:['store','date','total','category','items'], properties:{
  store:{ type:'string' }, date:{ type:'string', description:'YYYY-MM-DD or empty' }, total:{ type:'number' }, category:{ type:'string' },
  items:{ type:'array', items:{ type:'object', additionalProperties:false, required:['name','qty'], properties:{ name:{ type:'string' }, qty:{ type:'number' } } } } } };

// One model call through the chain. messages/tools are OpenAI chat format. `force` (testing) = only that provider;
// `fail` (testing) = provider ids to treat as rate-limited for this call, to check failover.
export async function run(env, fs, { messages, tools, json, think = false, max = 1500, cap = CHAT_CAP, force, fail = [] }){
  const state = await getState(env, fs), until = state.until || {}, now = Date.now(), tried = [];
  const image = messages.some(m => Array.isArray(m.content) && m.content.some(c => c?.type === 'image_url'));
  let chain = PROVIDERS.filter(p => has(env, p) && (!json || p.json) && (!image || p.vision));
  if (force) chain = chain.filter(p => p.id === force);
  if (!chain.length) chain = PROVIDERS.filter(p => p.kind === 'cf');
  const patch = {}; let rest = Infinity, lastBad = null;
  for (const p of chain){
    const u = +until[poolOf(p)] || 0;
    if (u > now && !force){ rest = Math.min(rest, u); tried.push(`${p.id}: resting`); continue; }
    const t0 = Date.now();
    try {
      if (fail.includes(p.id)) throw new ProviderError('limit', 'simulated quota error (test)', Date.now() + 60000, true);
      const r = p.kind === 'cf' ? await callCF(env, fs, { messages, tools, json, think, max, cap }) : await callOpenAI(env, p, { messages, tools, json, think, max });
      // a malformed reply goes to the next provider, but is kept: if none does better, the app repairs it as before
      const bad = malformed(r.message, tools) || (!r.message.content && !r.message.tool_calls?.length ? 'empty reply' : '');
      if (bad){ lastBad ||= { r, p, ms:Date.now() - t0 }; throw new ProviderError('bad', bad); }
      const ms = Date.now() - t0, tokens = (r.usage?.prompt_tokens || 0) + (r.usage?.completion_tokens || 0) || JSON.stringify(messages).length / 4;
      await addUsage(env, fs, p.id, tokens, r.neurons).catch(() => {});
      const recent = [{ at:Date.now(), p:p.id, ms, tokens:Math.round(tokens), skipped:tried.length }, ...(state.recent || [])].slice(0, 15);
      await saveState(env, fs, { ...patch, until:{ ...until, ...(patch.until || {}) }, recent });
      if (tried.length) console.log('ai failover', JSON.stringify(tried));
      const used = p.kind === 'cf' ? await usedToday(env, fs.getDoc).catch(() => 0) : 0;
      return { message:r.message, finish:r.finish, provider:p.id, label:p.label, ms, failover:tried, left: Math.max(0, Math.round(DAILY - used)) };
    } catch (e){
      if (!(e instanceof ProviderError)) e = new ProviderError('down', String(e?.message || e).slice(0, 160), Date.now() + 120000);
      tried.push(`${p.id}: ${e.kind} ${e.message}`.slice(0, 400));
      if (e.until){ rest = Math.min(rest, e.until);
        if (!e.local){ (patch.until ||= {})[poolOf(p)] = e.until; (patch.why ||= { ...(state.why || {}) })[poolOf(p)] = `${e.kind}: ${e.message}`.slice(0, 160); } }
    }
  }
  await saveState(env, fs, { until:{ ...until, ...(patch.until || {}) }, ...(patch.why ? { why:patch.why } : {}) });
  if (lastBad){ // nobody did better: hand back the imperfect reply (the app splits glued calls and answers bad ones)
    const { r, p, ms } = lastBad, tokens = (r.usage?.prompt_tokens || 0) + (r.usage?.completion_tokens || 0) || JSON.stringify(messages).length / 4;
    await addUsage(env, fs, p.id, tokens, r.neurons).catch(() => {});
    return { message:r.message, finish:r.finish, provider:p.id, label:p.label, ms, failover:tried, left:0 };
  }
  console.log('ai all failed', JSON.stringify(tried));
  const allLimited = tried.every(t => /resting|: limit/.test(t));
  // readable for every caller (receipts, order import...); Ask AI shows the time in the phone's own time zone from `until`
  const at = isFinite(rest) ? new Date(rest).toLocaleTimeString('en-CA', { timeZone:'America/Toronto', hour:'numeric', minute:'2-digit' }) : '';
  const e = new Error(!allLimited || !isFinite(rest) ? 'The AI is not responding right now. Try again in a minute.'
    : rest - Date.now() < 15 * 60e3 ? `The free AI allowance is busy for a moment. Try again at ${at}.` : `The free AI allowance for today is used up on every service. It comes back at ${at}.`);
  e.status = allLimited ? 429 : 502; e.code = allLimited ? 'AI_RESTING' : 'AI_DOWN'; e.until = isFinite(rest) ? rest : null; e.tried = tried;
  throw e;
}

// Settings: usage per provider today, which ones are resting and until when, and who answered recently.
export async function usage(env, fs){
  const [d, st] = await Promise.all([fs.getDoc(env, `aiUsage/${dayKey()}`).catch(() => null), getState(env, fs)]);
  const now = Date.now();
  return { day:dayKey(), resetUtc:nextUtcMidnight(), recent:(st.recent || []).slice(0, 10).map(r => ({ ...r, label:P[r.p]?.label || r.p })),
    providers:PROVIDERS.map(p => ({ id:p.id, label:p.label, configured:has(env, p), calls:+(d?.[`calls_${p.id}`] || 0), tokens:+(d?.[`tokens_${p.id}`] || 0),
      rpd:p.rpd || null, tpd:p.tpd || null, pool:p.pool || null, neurons:p.kind === 'cf' ? Math.round(+(d?.neurons || 0)) : undefined, daily:p.kind === 'cf' ? DAILY : undefined,
      until:(+st.until?.[poolOf(p)] || 0) > now ? +st.until[poolOf(p)] : null, why:(+st.until?.[poolOf(p)] || 0) > now ? st.why?.[poolOf(p)] || '' : '' })) };
}

// Sanitise what the app sends: chat messages only, bounded size.
export function cleanMessages(ms){
  if (!Array.isArray(ms) || !ms.length || ms.length > 60) throw Object.assign(new Error('Bad request'), { status:400 });
  const out = ms.map(m => {
    const role = ['system','user','assistant','tool'].includes(m?.role) ? m.role : null; if (!role) throw Object.assign(new Error('Bad request'), { status:400 });
    const o = { role, content: typeof m.content === 'string' ? m.content : '' };
    if (role === 'assistant' && Array.isArray(m.tool_calls)) o.tool_calls = m.tool_calls.slice(0, 25).map(t => ({ id:String(t.id||'').slice(0,80), type:'function', function:{ name:String(t.function?.name||'').slice(0,60), arguments:String(t.function?.arguments||'{}').slice(0,8000) } }));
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
  let ideas = [], by = '', tried = [], aiError = '';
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
      by = r.label || r.provider || ''; tried = (r.failover || []).map(x => String(x).slice(0, 160));
      ideas = (JSON.parse(r.message.content || '{}').ideas || []).slice(0, 5).map((x, i) => ({ id:`${today}-${i}`, title:String(x.title).slice(0, 120), detail:String(x.detail).slice(0, 400), yearly:Math.max(0, Math.round(+x.yearly_saving || 0)), ask:String(x.ask).slice(0, 300) }));
    } catch (e){ aiError = String(e?.message || e).slice(0, 200); /* allowance spent or model busy: alerts still go out */ }
  }
  await fs.commit(env, [fs.mergeW(env, `households/${hid}`, { review:{ date:today, at:Date.now(), ideas, alerts, by, tried, aiError } })]);
  const seen = new Set([...(home.review?.alerts || []).map(a => a.id), ...(home.reviewHide || [])]);
  return { ideas:ideas.length, alerts:alerts.length, newAlerts:alerts.filter(a => !seen.has(a.id)).map(a => a.text), topIdea:ideas[0] ? `${ideas[0].title}${ideas[0].yearly ? ` (about $${ideas[0].yearly}/yr)` : ''}` : '' };
}

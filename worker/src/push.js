// Push notifications through Firebase Cloud Messaging (free). Each phone registers itself in households/{hid}/devices;
// who gets what is set per person in Settings (households/{hid}.push[uid]).
export const KINDS = { chat:true, bank:true, ideas:true, alerts:true, payday:true };
export const BANK_MIN = 25;
const want = (home, uid, kind) => (home?.push?.[uid]?.[kind] ?? KINDS[kind]) !== false;

// msg: { kind, title, body, tab, except (uid), only (uid), amount }
export async function send(env, fs, hid, msg){
  const home = await fs.getDoc(env, `households/${hid}`); if (!home) return { sent:0, results:[] };
  const devices = await fs.runQuery(env, `households/${hid}`, { from:[{ collectionId:'devices' }] });
  const results = [], gone = [];
  for (const d of devices){
    if (!d.token || !d.uid || !(home.members || []).includes(d.uid)) continue;
    if (msg.except && d.uid === msg.except) continue;
    if (msg.only && d.uid !== msg.only) continue;
    if (msg.kind !== 'test' && !want(home, d.uid, msg.kind)) continue;
    if (msg.kind === 'bank' && (+msg.amount || 0) < +(home.push?.[d.uid]?.bankMin ?? BANK_MIN)) continue;
    const body = { message:{ token:d.token,
      notification:{ title:String(msg.title).slice(0, 80), body:String(msg.body).slice(0, 240) },
      data:{ kind:msg.kind, tab:msg.tab || 'today' },
      android:{ priority:'high', notification:{ channel_id:'hub', icon:'ic_stat_hub', color:'#ff6b4a', tag:msg.tag || msg.kind } } } };
    if (env.PUSH_LOG){ env.PUSH_LOG.push({ uid:d.uid, ...body.message.notification, kind:msg.kind }); results.push({ uid:d.uid, ok:true }); continue; }
    const r = await fetch(`https://fcm.googleapis.com/v1/projects/${env.FIREBASE_PROJECT}/messages:send`, { method:'POST',
      headers:{ 'content-type':'application/json', authorization:`Bearer ${await fs.token(env)}` }, body:JSON.stringify(body) });
    if (r.ok){ results.push({ uid:d.uid, ok:true }); continue; }
    const t = await r.text(); results.push({ uid:d.uid, ok:false, status:r.status, error:t.slice(0, 300) });
    // The phone uninstalled the app or the token expired: forget it.
    if (r.status === 404 || /UNREGISTERED/.test(t)) gone.push(fs.delW(env, `households/${hid}/devices/${d.id}`));
  }
  if (gone.length) await fs.commit(env, gone).catch(() => {});
  return { sent:results.filter(r => r.ok).length, results };
}
const money = n => '$' + (+n).toFixed(2);
export function bankMessage(news){
  const spend = news.filter(t => t.kind !== 'income' && !t.pending), inc = news.filter(t => t.kind === 'income');
  const out = [];
  for (const t of inc) out.push({ kind:'bank', amount:Infinity, tab:'money', tag:'bank-in', title:'Money in', body:`${money(t.amount)} from ${t.note}` });
  if (spend.length === 1) out.push({ kind:'bank', amount:spend[0].amount, tab:'money', tag:'bank', title:`${money(spend[0].amount)} at ${spend[0].note}`, body:`${spend[0].category}${spend[0].account ? ' · ' + spend[0].account : ''}` });
  else if (spend.length > 1){ const big = spend.slice().sort((a, b) => b.amount - a.amount);
    out.push({ kind:'bank', amount:big[0].amount, tab:'money', tag:'bank', title:`${spend.length} new purchases`, body:big.slice(0, 4).map(t => `${money(t.amount)} ${t.note}`).join(', ') }); }
  return out;
}

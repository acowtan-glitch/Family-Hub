// Gets the Firebase Android config (google-services.json) for push notifications, using the Firebase service account
// already stored in GitHub secrets. Registers the Android app in Firebase if it isn't yet. Never prints secrets.
// Exit 0 with the file written, or exit 1 with a plain reason (the build then continues without push).
import { createSign } from 'node:crypto';
import { writeFileSync } from 'node:fs';

const PKG = 'com.familyhub.app', OUT = process.argv[2] || 'android/app/google-services.json';
const fail = m => { console.log(`::warning::Push notifications not set up: ${m}`); process.exit(1); };
let sa; try { sa = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT || ''); } catch { fail('FIREBASE_SERVICE_ACCOUNT secret missing or not JSON'); }
const b64u = b => Buffer.from(b).toString('base64url'), now = Math.floor(Date.now() / 1000);
const unsigned = b64u(JSON.stringify({ alg:'RS256', typ:'JWT' })) + '.' + b64u(JSON.stringify({ iss:sa.client_email, scope:'https://www.googleapis.com/auth/firebase https://www.googleapis.com/auth/cloud-platform', aud:'https://oauth2.googleapis.com/token', iat:now, exp:now + 3600 }));
const jwt = unsigned + '.' + createSign('RSA-SHA256').update(unsigned).sign(sa.private_key, 'base64url');
const tr = await fetch('https://oauth2.googleapis.com/token', { method:'POST', headers:{ 'content-type':'application/x-www-form-urlencoded' }, body:`grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer&assertion=${jwt}` });
const tok = (await tr.json()).access_token; if (!tok) fail(`Google sign-in refused (${tr.status})`);
const api = async (path, init = {}) => {
  const r = await fetch(`https://firebase.googleapis.com/v1beta1/${path}`, { ...init, headers:{ authorization:`Bearer ${tok}`, 'content-type':'application/json' } });
  const j = await r.json().catch(() => ({})); if (!r.ok) fail(`${init.method || 'GET'} ${path.split('/').slice(2, 4).join('/') || path} → ${r.status} ${j.error?.status || ''} ${String(j.error?.message || '').slice(0, 200)}`); return j;
};
const proj = `projects/${sa.project_id}`;
let app = ((await api(`${proj}/androidApps`)).apps || []).find(a => a.packageName === PKG);
if (!app){
  console.log('Registering the Android app in Firebase…');
  let op = await api(`${proj}/androidApps`, { method:'POST', body:JSON.stringify({ packageName:PKG, displayName:'Family Hub' }) });
  for (let i = 0; i < 20 && !op.done; i++){ await new Promise(r => setTimeout(r, 3000)); op = await api(op.name); }
  if (op.error) fail(`registering the app → ${op.error.message}`);
  app = op.response || ((await api(`${proj}/androidApps`)).apps || []).find(a => a.packageName === PKG);
  if (!app) fail('the app was registered but could not be found');
}
const cfg = await api(`${proj}/androidApps/${app.appId}/config`);
writeFileSync(OUT, Buffer.from(cfg.configFileContents, 'base64'));
console.log('Firebase Android config ready: push notifications on.');
// Make sure the Cloud Messaging API is switched on (it is by default on new projects). Best effort.
const su = await fetch(`https://serviceusage.googleapis.com/v1/projects/${sa.project_id}/services/fcm.googleapis.com`, { headers:{ authorization:`Bearer ${tok}` } }).then(r => r.json()).catch(() => ({}));
if (su.state === 'ENABLED') console.log('Cloud Messaging API: on');
else {
  const r = await fetch(`https://serviceusage.googleapis.com/v1/projects/${sa.project_id}/services/fcm.googleapis.com:enable`, { method:'POST', headers:{ authorization:`Bearer ${tok}` } });
  console.log(r.ok ? 'Cloud Messaging API: switched on' : `::warning::Cloud Messaging API state is ${su.state || 'unknown'} and couldn't be switched on here (${r.status}); turn on "Firebase Cloud Messaging API" in Google Cloud if test notifications fail.`);
}

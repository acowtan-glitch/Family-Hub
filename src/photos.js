// Memories helpers (pure): read a photo's date and GPS from its EXIF, group new photos into likely albums.

// EXIF from a JPEG ArrayBuffer -> { date:'YYYY-MM-DDTHH:MM', lat, lon } (fields missing when the photo has none).
export function readExif(buf) {
  const v = new DataView(buf), out = {};
  if (v.byteLength < 4 || v.getUint16(0) !== 0xFFD8) return out;
  let p = 2;
  while (p + 4 < v.byteLength) {
    const mk = v.getUint16(p), len = v.getUint16(p + 2);
    if (mk === 0xFFE1 && v.getUint32(p + 4) === 0x45786966) { parseTiff(v, p + 10, out); break; } // "Exif"
    if ((mk & 0xFF00) !== 0xFF00 || mk === 0xFFDA) break;
    p += 2 + len;
  }
  return out;
}
function parseTiff(v, t, out) {
  const le = v.getUint16(t) === 0x4949, u16 = o => v.getUint16(t + o, le), u32 = o => v.getUint32(t + o, le);
  const str = (o, n) => { let s = ''; for (let i = 0; i < n - 1; i++) { const c = v.getUint8(t + o + i); if (!c) break; s += String.fromCharCode(c); } return s; };
  const ifd = (o, want) => { const n = u16(o), r = {}; for (let i = 0; i < n && i < 200; i++) { const e = o + 2 + i * 12, tag = u16(e); if (want.includes(tag)) r[tag] = { type: u16(e + 2), count: u32(e + 4), val: e + 8 }; } return r; };
  const off = ent => (ent.type === 2 && ent.count <= 4) || (ent.type === 5 && false) ? ent.val : u32(ent.val);
  const rat = (o, i) => { const a = u32(o + i * 8), b = u32(o + i * 8 + 4); return b ? a / b : 0; };
  try {
    const ifd0 = ifd(u32(4), [0x8769, 0x8825, 0x0132]);
    let ds = '';
    if (ifd0[0x8769]) { const ex = ifd(u32(ifd0[0x8769].val), [0x9003, 0x9004]); const e = ex[0x9003] || ex[0x9004]; if (e) ds = str(off(e), e.count); }
    if (!ds && ifd0[0x0132]) ds = str(off(ifd0[0x0132]), ifd0[0x0132].count);
    const m = ds.match(/^(\d{4}):(\d\d):(\d\d) (\d\d):(\d\d)/); if (m && m[1] > '1990') out.date = `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}`;
    if (ifd0[0x8825]) {
      const g = ifd(u32(ifd0[0x8825].val), [1, 2, 3, 4]);
      if (g[2] && g[4]) {
        const dms = e => { const o = u32(e.val); return rat(o, 0) + rat(o, 1) / 60 + rat(o, 2) / 3600; };
        let lat = dms(g[2]), lon = dms(g[4]);
        if (g[1] && String.fromCharCode(v.getUint8(t + g[1].val)) === 'S') lat = -lat;
        if (g[3] && String.fromCharCode(v.getUint8(t + g[3].val)) === 'W') lon = -lon;
        if ((lat || lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180) { out.lat = Math.round(lat * 1e5) / 1e5; out.lon = Math.round(lon * 1e5) / 1e5; }
      }
    }
  } catch { /* a damaged EXIF block: keep what was read */ }
}

export const kmBetween = (a, b) => {
  const r = Math.PI / 180, dLat = (b.lat - a.lat) * r, dLon = (b.lon - a.lon) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLon / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
};
const mins = s => new Date(s).getTime() / 60000;
// Photos taken close together (under 4 hours apart, within 3 km when both have a position) form one group.
export function groupPhotos(photos) {
  const ps = photos.filter(p => p.takenAt).slice().sort((a, b) => a.takenAt.localeCompare(b.takenAt)), groups = [];
  for (const p of ps) {
    const g = groups.at(-1), last = g?.at(-1);
    const near = !last || last.lat == null || p.lat == null || kmBetween(last, p) <= 3;
    if (g && mins(p.takenAt) - mins(last.takenAt) <= 240 && near) g.push(p); else groups.push([p]);
  }
  return groups;
}

// MP4/MOV: recording time from 'mvhd' (seconds since 1904, UTC) and position from the '©xyz' tag ("+43.65-079.38/").
// Pass the first and last few MB of the file (the index can sit at either end).
export function readMp4(...bufs) {
  const out = {};
  for (const buf of bufs) {
    const b = new Uint8Array(buf), v = new DataView(buf);
    for (let i = 4; i + 24 < b.length; i++) {
      if (!out.date && b[i] === 0x6D && b[i+1] === 0x76 && b[i+2] === 0x68 && b[i+3] === 0x64) { // mvhd
        const ver = b[i+4], secs = ver === 1 ? v.getUint32(i+8) * 2 ** 32 + v.getUint32(i+12) : v.getUint32(i+8);
        const ms = (secs - 2082844800) * 1000;
        if (ms > Date.UTC(1995, 0, 1) && ms < Date.now() + 864e5) { const d = new Date(ms), p = n => String(n).padStart(2, '0');
          out.date = `${d.getFullYear()}-${p(d.getMonth()+1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`; }
      }
      if (out.lat == null && b[i] === 0xA9 && b[i+1] === 0x78 && b[i+2] === 0x79 && b[i+3] === 0x7A) { // ©xyz
        let s = ''; for (let k = i + 8; k < i + 48 && k < b.length; k++) { const c = b[k]; if (c === 0x2F || !c) break; s += String.fromCharCode(c); }
        const m = s.match(/([+-]\d+(?:\.\d+)?)([+-]\d+(?:\.\d+)?)/);
        if (m && Math.abs(+m[1]) <= 90 && Math.abs(+m[2]) <= 180 && (+m[1] || +m[2])) { out.lat = +(+m[1]).toFixed(5); out.lon = +(+m[2]).toFixed(5); }
      }
      if (out.date && out.lat != null) return out;
    }
  }
  return out;
}

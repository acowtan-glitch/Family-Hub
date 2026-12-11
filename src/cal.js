// Calendar helpers (pure): repeating events, phone-calendar events, month grids.
import { pd, ymd, addDays, dayDiff, pad } from './shared.js';

const dim = d => new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
export const REPEATS = [['none', 'Does not repeat'], ['weekly', 'Every week'], ['biweekly', 'Every 2 weeks'], ['monthly', 'Every month'], ['yearly', 'Every year']];

// Does a hub event happen on day d? (repeat: none | weekly | biweekly | monthly | yearly, optional until date)
export function occurs(e, d) {
  if (!e.date || d < e.date || (e.until && d > e.until)) return false;
  const r = e.repeat || 'none';
  if (r === 'none') return d === e.date;
  const n = dayDiff(e.date, d);
  if (r === 'daily') return true;
  if (r === 'weekly') return n % 7 === 0;
  if (r === 'biweekly') return n % 14 === 0;
  const a = pd(e.date), b = pd(d), want = Math.min(a.getDate(), dim(b));
  if (r === 'monthly') return b.getDate() === want;
  if (r === 'yearly') return a.getMonth() === b.getMonth() && b.getDate() === want;
  return d === e.date;
}

// A phone-calendar instance (from the Android plugin) -> the app's shape. All-day events are stored by Android at
// UTC midnight, so their dates are read in UTC; timed events in local time.
export function fromPhone(x, calName = '') {
  const base = { id: String(x.id), title: String(x.title || '(no title)').slice(0, 120), loc: String(x.loc || '').slice(0, 120), cal: String(x.cal || ''), calName };
  if (x.allDay) {
    const s = new Date(+x.begin).toISOString().slice(0, 10);
    let e = new Date(Math.max(+x.begin, +x.end - 1)).toISOString().slice(0, 10); if (e < s) e = s;
    return { ...base, allDay: true, date: s, endDate: e, time: '', endTime: '' };
  }
  const b = new Date(+x.begin), en = new Date(Math.max(+x.begin, +x.end));
  return { ...base, allDay: false, date: ymd(b), time: `${pad(b.getHours())}:${pad(b.getMinutes())}`,
    endDate: ymd(new Date(Math.max(+x.begin, +x.end - 1))), endTime: `${pad(en.getHours())}:${pad(en.getMinutes())}` };
}
// Days a phone event shows on: all-day events every day they cover (up to a month); timed ones on the day they start.
export function phoneDays(e) {
  const out = [e.date]; if (!e.allDay || !e.endDate) return out;
  for (let d = addDays(e.date, 1), k = 0; d <= e.endDate && k < 31; d = addDays(d, 1), k++) out.push(d);
  return out;
}

// Dates for a month grid (Sunday first), padded to full weeks. ym = 'YYYY-MM'.
export function monthGrid(ym) {
  const first = pd(ym + '-01'), lastDay = ymd(new Date(first.getFullYear(), first.getMonth() + 1, 0));
  const days = []; let d = addDays(ym + '-01', -first.getDay());
  while (d <= lastDay || pd(d).getDay() !== 0) { days.push(d); d = addDays(d, 1); }
  return days;
}
export const ymAdd = (ym, n) => { const d = pd(ym + '-01'); d.setMonth(d.getMonth() + n); return ymd(d).slice(0, 7); };
// Sunday that starts the week of d.
export const weekStart = d => addDays(d, -pd(d).getDay());

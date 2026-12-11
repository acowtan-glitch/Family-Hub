import { test } from 'node:test';
import assert from 'node:assert/strict';
import { forecast, paydayPlan, debtPlan, debtNow, balanceFromEnd, goalPace, taxGuess } from '../src/plan.js';

const TODAY = '2026-12-11'; // a Friday; every function gets it explicitly

test('forecast: today\'s autopays not yet posted come out today, upcoming bills on their due dates', () => {
  // start = the bank balance right now; today's autopay hasn't posted yet, so it is NOT in that balance.
  const bills = [
    { name: 'Phone', amount: 50, due: TODAY, repeat: 'monthly', autopay: true },       // autopay due today, not posted
    { name: 'Streaming', amount: 15, due: TODAY, repeat: 'monthly', autopay: true },   // a second one
    { name: 'Hydro', amount: 100, due: '2026-12-15', repeat: 'none' },
    { name: 'Car insurance', amount: 200, due: '2026-12-20', repeat: 'monthly' },
    { name: 'Gym', amount: 40, due: '2026-12-11', repeat: 'monthly', paidOn: '2026-12-11' }, // already paid: ignored
  ];
  const f = forecast({ start: 1000, bills, txns: [], today: TODAY, days: 30 });
  assert.equal(f.daily, 0); // no spending history -> no everyday spending
  assert.equal(f.series[0].date, TODAY);
  assert.equal(f.series[0].bal, 935, 'both autopays due today come off today\'s balance');
  assert.equal(f.series.find(p => p.date === '2026-12-14').bal, 935);
  assert.equal(f.series.find(p => p.date === '2026-12-15').bal, 835);
  assert.equal(f.series.find(p => p.date === '2026-12-20').bal, 635);
  assert.equal(f.end, 635); // next Phone/Streaming (Jan 11) and insurance (Jan 20) fall after the 30 days
  assert.equal(f.billsTotal, 365);
  assert.deepEqual(f.low, { date: '2026-12-20', bal: 635 });
  assert.equal(f.short, null);
  assert.equal(f.events.filter(e => e.label === 'Phone').length, 1, 'today\'s autopay counted once');
  assert.ok(f.events.every(e => !e.late), 'due today is not late');
});

test('forecast: unpaid overdue bill lands today (late), then repeats from its own schedule', () => {
  const f = forecast({ start: 500, bills: [{ name: 'Water', amount: 60, due: '2026-11-20', repeat: 'monthly' }], txns: [], today: TODAY, days: 30 });
  const water = f.events.filter(e => e.label === 'Water');
  assert.deepEqual(water.map(e => [e.date, e.late]), [[TODAY, true], ['2026-12-20', false]]);
  assert.equal(f.end, 380);
});

test('forecast: pay schedule adds paydays and goes short before payday', () => {
  const f = forecast({ start: 100, txns: [], today: TODAY, days: 30,
    bills: [{ name: 'Rent', amount: 900, due: '2026-12-14', repeat: 'none' }],
    pays: [{ name: 'Acme Payroll', amount: 800, repeat: 'biweekly', next: '2026-12-18' }] });
  assert.deepEqual(f.events.filter(e => e.kind === 'income').map(e => e.date), ['2026-12-18', '2027-01-01']);
  assert.equal(f.incomeTotal, 1600);
  assert.equal(f.short, '2026-12-14');
  assert.deepEqual(f.low, { date: '2026-12-14', bal: -800 });
  assert.equal(f.end, 800);
});

test('forecast: everyday spending is averaged per day (bills/transfers excluded)', () => {
  const txns = [
    { kind: 'expense', amount: 140, date: '2026-12-01', category: 'Groceries' },
    { kind: 'expense', amount: 500, date: '2026-12-02', category: 'Housing' },             // a bill: excluded
    { kind: 'expense', amount: 300, date: '2026-12-03', category: 'Other', note: 'Transfer to savings' }, // excluded
  ];
  const f = forecast({ start: 1000, bills: [], txns, today: TODAY, days: 10 });
  assert.equal(f.everyday.days, 14);
  assert.equal(f.daily, 10); // 140 / 14
  assert.equal(f.series[0].bal, 1000); // no everyday spending taken on day 0
  assert.equal(f.end, 900);
});

test('paydayPlan splits bills across the paydays before they are due', () => {
  const p = paydayPlan({ amount: 1000, paid: TODAY, next: '2026-12-18', repeat: 'weekly', today: TODAY,
    bills: [
      { id: 'b1', name: 'Phone', amount: 50, due: '2026-12-15', repeat: 'monthly', autopay: true },
      { id: 'b2', name: 'Rent', amount: 1200, due: '2027-01-01', repeat: 'monthly' },
      { id: 'b3', name: 'Paid already', amount: 99, due: '2026-12-12', paidOn: '2026-12-10' },
    ],
    goals: [{ name: 'Trip', per: 25 }] });
  assert.deepEqual(p.items.map(i => [i.label, i.kind, i.amount]), [['Phone', 'due', 50], ['Rent', 'save', 300], ['Trip', 'goal', 25]]);
  assert.equal(p.items[1].n, 4); // Dec 11, 18, 25, Jan 1
  assert.equal(p.items[0].autopay, true);
  assert.equal(p.total, 375);
  assert.equal(p.left, 625);
  assert.equal(p.days, 7);
  assert.equal(p.perDay, 89.29);
  assert.deepEqual([p.due, p.save, p.goals], [50, 300, 25]);
});

test('paydayPlan: overdue bill is due now and flagged late', () => {
  const p = paydayPlan({ amount: 500, paid: TODAY, next: '2026-12-25', repeat: 'biweekly', today: TODAY,
    bills: [{ name: 'Water', amount: 80, due: '2026-12-01', repeat: 'monthly' }] });
  assert.equal(p.items.length, 1);
  assert.equal(p.items[0].due, TODAY);
  assert.equal(p.items[0].late, true);
  assert.equal(p.items[0].kind, 'due');
  assert.equal(p.left, 420);
});

test('debtNow adds simple interest since asOf and subtracts payments seen', () => {
  const d = { name: 'Sample Loan', balance: 1000, apr: 10, asOf: '2026-11-11' };
  const txns = [
    { kind: 'expense', note: 'Sample Loan', amount: 100, date: '2026-11-20' },
    { kind: 'expense', note: 'Sample Loan', amount: 100, date: '2026-11-01' }, // before asOf: ignored
    { kind: 'expense', note: 'Other Shop', amount: 100, date: '2026-11-25' },  // different payee: ignored
  ];
  assert.equal(debtNow(d, txns, TODAY), 908.22); // 1000 * (1 + 0.10 * 30/365) - 100
  assert.equal(debtNow({ ...d, balance: 50 }, txns, TODAY), 0); // never below zero
});

test('balanceFromEnd counts the payments left (discounted at the loan rate)', () => {
  const d = { payment: 100, repeat: 'monthly', ends: '2027-03-15', next: '2026-12-15', apr: 0 };
  assert.equal(balanceFromEnd(d, TODAY), 400); // Dec 15, Jan 15, Feb 15, Mar 15
  assert.equal(balanceFromEnd({ ...d, apr: 12 }, TODAY), 390.2);
  assert.equal(balanceFromEnd({ ...d, ends: '2026-12-01' }, TODAY), 0);
  assert.equal(balanceFromEnd({ ...d, payment: 0 }, TODAY), 0);
});

test('debtPlan: single 0% debt pays off on its payment dates', () => {
  const p = debtPlan([{ id: 'a', name: 'Card', now: 300, apr: 0, payment: 100, repeat: 'monthly', next: '2026-12-15' }], 0, 'avalanche', TODAY);
  assert.equal(p.paidOn, '2027-02-15');
  assert.equal(p.days, 66);
  assert.equal(p.months, 2);
  assert.equal(p.interest, 0);
  assert.deepEqual(p.stuck, []);
  assert.deepEqual(debtPlan([], 0, 'avalanche', TODAY), { months: 0, days: 0, interest: 0, order: [], stuck: [], date: null });
});

test('debtPlan: avalanche targets the highest rate, snowball the smallest balance', () => {
  const debts = [
    { id: 'A', name: 'High rate', now: 600, apr: 20, payment: 20, repeat: 'monthly', next: '2026-12-15' },
    { id: 'B', name: 'Small', now: 150, apr: 0, payment: 20, repeat: 'monthly', next: '2026-12-15' },
  ];
  const av = debtPlan(debts, 200, 'avalanche', TODAY), sn = debtPlan(debts, 200, 'snowball', TODAY);
  assert.equal(av.order[0].id, 'A');
  assert.equal(sn.order[0].id, 'B');
  assert.equal(sn.order[0].paidOn, '2027-01-01'); // first extra lands on the 1st
  assert.ok(av.interest <= sn.interest);
  assert.deepEqual(av.stuck, []);
});

test('debtPlan: a debt with no payment is stuck', () => {
  const p = debtPlan([{ id: 'x', name: 'No payment', now: 100, apr: 5, payment: 0, next: '2026-12-15' }], 0, 'avalanche', TODAY);
  assert.deepEqual(p.stuck, ['No payment']);
  assert.equal(p.days, null);
  assert.equal(p.months, null);
});

test('goalPace: per-payday amount to hit a date, or date at a given amount', () => {
  const g = goalPace({ target: 1000, have: 400, by: '2027-01-22', repeat: 'weekly', per: 150, today: TODAY });
  assert.equal(g.left, 600);
  assert.equal(g.done, false);
  assert.equal(g.pays, 6);
  assert.equal(g.perPay, 100);
  assert.equal(g.paysAt, 4);
  assert.equal(g.at, '2027-01-08');
  assert.deepEqual(goalPace({ target: 100, have: 120, today: TODAY }), { left: 0, done: true });
});

test('taxGuess sorts receipts into tax folders', () => {
  assert.equal(taxGuess({ note: 'Sample Dental Clinic' }), 'medical');
  assert.equal(taxGuess({ note: 'CanadaHelps' }), 'donation');
  assert.equal(taxGuess({ note: 'Little Stars Daycare' }), 'childcare');
  assert.equal(taxGuess({ note: 'Union dues' }), 'work');
  assert.equal(taxGuess({ note: 'Mystery shop', category: 'Health' }), 'medical');
  assert.equal(taxGuess({ note: 'Pizza Place', category: 'Dining' }), null);
  assert.equal(taxGuess({ kind: 'income', note: 'Sample Dental Clinic' }), null);
  assert.equal(taxGuess({ note: 'Sample Dental Clinic', tax: 'medical' }), null); // already filed
});

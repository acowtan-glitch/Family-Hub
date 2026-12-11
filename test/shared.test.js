import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nextDue, addMonths, dayDiff, parseQuick, ruleCategory } from '../src/shared.js';

test('addMonths clamps to the end of shorter months', () => {
  assert.equal(addMonths('2026-01-31', 1), '2026-02-28');
  assert.equal(addMonths('2024-01-31', 1), '2024-02-29');
  assert.equal(addMonths('2026-03-31', -1), '2026-02-28');
  assert.equal(addMonths('2026-12-15', 1), '2027-01-15');
  assert.equal(addMonths('2026-05-10', 12), '2027-05-10');
});

test('nextDue steps by each repeat', () => {
  assert.equal(nextDue('2026-12-11', 'daily'), '2026-12-12');
  assert.equal(nextDue('2026-12-11', 'weekly'), '2026-12-18');
  assert.equal(nextDue('2026-12-11', 'biweekly'), '2026-12-25');
  assert.equal(nextDue('2026-01-31', 'monthly'), '2026-02-28');
  assert.equal(nextDue('2024-02-29', 'yearly'), '2025-02-28');
  assert.equal(nextDue('2026-12-11', 'none'), '2026-12-11');
});

test('dayDiff counts calendar days (incl. across DST and backwards)', () => {
  assert.equal(dayDiff('2026-12-01', '2026-12-11'), 10);
  assert.equal(dayDiff('2026-03-01', '2026-04-01'), 31);
  assert.equal(dayDiff('2026-11-01', '2026-11-02'), 1);
  assert.equal(dayDiff('2026-12-11', '2026-12-01'), -10);
  assert.equal(dayDiff('2026-12-31', '2027-01-01'), 1);
});

test('ruleCategory: first matching rule wins, else Other', () => {
  assert.deepEqual(ruleCategory('netflix.com'), { category: 'Subscriptions', recurring: 'subscription' });
  assert.deepEqual(ruleCategory('tim hortons #1234'), { category: 'Dining', recurring: 'none' });
  assert.deepEqual(ruleCategory('hydro bill'), { category: 'Utilities', recurring: 'bill' });
  assert.deepEqual(ruleCategory('landlord payment'), { category: 'Housing', recurring: 'bill' });
  assert.equal(ruleCategory('esso station').category, 'Transport');
  assert.deepEqual(ruleCategory('zzz unknown merchant'), { category: 'Other', recurring: 'none' });
});

// Friday 2026-12-11, noon (local time) — frozen "now" for every quick-add case.
const NOW = new Date(2026, 11, 11, 12, 0, 0);

test('parseQuick: spending', () => {
  const [r] = parseQuick('spent $42 groceries', NOW);
  assert.equal(r.coll, 'txns');
  assert.equal(r.data.kind, 'expense');
  assert.equal(r.data.amount, 42);
  assert.equal(r.data.category, 'Groceries');
  assert.equal(r.data.date, '2026-12-11');
});

test('parseQuick: bill with "due the 1st" rolls to next month', () => {
  const [r] = parseQuick('rent $1800 due the 1st', NOW);
  assert.equal(r.coll, 'bills');
  assert.equal(r.data.name, 'Rent');
  assert.equal(r.data.amount, 1800);
  assert.equal(r.data.due, '2027-01-01');
  assert.equal(r.data.repeat, 'monthly');
  assert.equal(r.data.category, 'Housing');
  assert.equal(r.data.type, 'bill');
});

test('parseQuick: plan with weekday and time', () => {
  const [r] = parseQuick('dentist Thu 3pm', NOW);
  assert.equal(r.coll, 'events');
  assert.equal(r.data.title, 'Dentist');
  assert.equal(r.data.date, '2026-12-17');
  assert.equal(r.data.time, '15:00');
});

test('parseQuick: grocery lists and "out of"', () => {
  const list = parseQuick('milk and eggs', NOW);
  assert.deepEqual(list.map(x => [x.coll, x.data.name, x.data.out]), [['items', 'Milk', false], ['items', 'Eggs', false]]);
  const [out] = parseQuick('out of coffee', NOW);
  assert.equal(out.data.name, 'Coffee');
  assert.equal(out.data.out, true);
});

test('parseQuick: income and to-dos', () => {
  const [pay] = parseQuick('got paid $1500', NOW);
  assert.equal(pay.coll, 'txns');
  assert.equal(pay.data.kind, 'income');
  assert.equal(pay.data.amount, 1500);
  assert.equal(pay.data.category, 'Paycheque');
  const [todo] = parseQuick('todo call the bank tomorrow', NOW);
  assert.equal(todo.coll, 'tasks');
  assert.equal(todo.data.title, 'Call the bank');
  assert.equal(todo.data.due, '2026-12-12');
  assert.deepEqual(parseQuick('', NOW), []);
});

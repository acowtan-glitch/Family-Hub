import { test } from 'node:test';
import assert from 'node:assert/strict';
// meals.js -> grocery.js imports a JSON file without an import attribute: add one before loading.
await import('./helpers/json-hook.js');
const { allocate, daysLeft } = await import('../src/meals.js');

const TODAY = '2026-12-11';

test('daysLeft: printed expiry wins; opened items go first among equals', () => {
  assert.equal(daysLeft({ name: 'Milk', expires: '2026-12-15' }, { today: TODAY }), 4);
  assert.equal(daysLeft({ name: 'Milk', expires: '2026-12-15', openedOn: '2026-12-10' }, { today: TODAY }), 3.5);
});

test('daysLeft: typical shelf life by food, freezer, category, opened', () => {
  assert.equal(daysLeft({ name: 'Milk' }, { today: TODAY, boughtOn: '2026-12-08' }), 4);     // 7 days - 3
  assert.equal(daysLeft({ name: 'Ground beef', location: 'Freezer' }, { today: TODAY, boughtOn: TODAY }), 120);
  assert.equal(daysLeft({ name: 'Mystery jar' }, { today: TODAY, cat: 'Pantry' }), 365);
  assert.equal(daysLeft({ name: 'Mystery jar' }, { today: TODAY }), 60);
  assert.equal(daysLeft({ name: 'Milk', openedOn: '2026-12-10' }, { today: TODAY, boughtOn: TODAY }), 3.5); // 5 days opened - 1, minus 0.5
});

test('allocate: staples are skipped; what an earlier meal used is gone for a later one', () => {
  const pantry = [{ id: 'p1', name: 'Eggs', qty: 12, unit: '', days: 10 }];
  const meals = [
    { ingredients: [{ name: 'eggs', qty: 4, unit: 'each' }, { name: 'salt', staple: true }] },
    { ingredients: [{ name: 'eggs', qty: 10, unit: 'each' }] },
  ];
  const [m1, m2] = allocate(meals, pantry);
  assert.deepEqual(m1[0], { from: [{ id: 'p1', name: 'Eggs', amt: 4, d: 'each' }], need: null });
  assert.deepEqual(m1[1], { staple: true, from: [], need: null });
  assert.deepEqual(m2[0], { from: [{ id: 'p1', name: 'Eggs', amt: 8, d: 'each' }], need: { a: 2, d: 'each' } });
});

test('allocate: uses the item that spoils soonest first', () => {
  const pantry = [
    { id: 'new', name: 'Milk', qty: 1, unit: 'L', days: 9 },
    { id: 'old', name: 'Milk', qty: 1, unit: 'L', days: 2 },
  ];
  const [[milk]] = allocate([{ ingredients: [{ name: 'milk', qty: 500, unit: 'ml' }] }], pantry);
  assert.deepEqual(milk, { from: [{ id: 'old', name: 'Milk', amt: 0.5, d: 'L' }], need: null });
});

test('allocate: nothing matching in the house -> everything still needed', () => {
  const [[x]] = allocate([{ ingredients: [{ name: 'rice', qty: 400, unit: 'g' }] }], [{ id: 'p', name: 'Milk', qty: 1, unit: 'L' }]);
  assert.deepEqual(x, { from: [], need: { a: 0.4, d: 'kg' } });
});

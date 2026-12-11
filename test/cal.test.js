import { test } from 'node:test';
import assert from 'node:assert/strict';
import { occurs, monthGrid } from '../src/cal.js';
import { pd } from '../src/shared.js';

test('occurs: one-off events', () => {
  const e = { date: '2026-12-11' };
  assert.equal(occurs(e, '2026-12-11'), true);
  assert.equal(occurs(e, '2026-12-12'), false);
  assert.equal(occurs({}, '2026-12-11'), false);
});

test('occurs: weekly, biweekly, daily', () => {
  const w = { date: '2026-12-01', repeat: 'weekly' };
  assert.equal(occurs(w, '2026-11-24'), false); // before it starts
  assert.equal(occurs(w, '2026-12-08'), true);
  assert.equal(occurs(w, '2026-12-09'), false);
  const b = { date: '2026-12-01', repeat: 'biweekly' };
  assert.equal(occurs(b, '2026-12-08'), false);
  assert.equal(occurs(b, '2026-12-15'), true);
  assert.equal(occurs({ date: '2026-12-01', repeat: 'daily' }, '2027-03-03'), true);
});

test('occurs: monthly and yearly clamp to short months', () => {
  const m = { date: '2026-01-31', repeat: 'monthly' };
  assert.equal(occurs(m, '2026-02-28'), true);
  assert.equal(occurs(m, '2026-03-31'), true);
  assert.equal(occurs(m, '2026-03-28'), false);
  const y = { date: '2024-02-29', repeat: 'yearly' };
  assert.equal(occurs(y, '2025-02-28'), true);
  assert.equal(occurs(y, '2025-03-01'), false);
  assert.equal(occurs(y, '2028-02-29'), true);
});

test('occurs: until ends a repeating event (inclusive)', () => {
  const e = { date: '2026-12-01', repeat: 'weekly', until: '2026-12-15' };
  assert.equal(occurs(e, '2026-12-15'), true);
  assert.equal(occurs(e, '2026-12-22'), false);
  assert.equal(occurs({ date: '2026-12-01', repeat: 'monthly', until: '2027-01-31' }, '2027-02-01'), false);
});

test('monthGrid: Sunday-first, padded to whole weeks', () => {
  const g = monthGrid('2026-12'); // Dec 1 2026 is a Tuesday, Dec 31 a Thursday
  assert.equal(g.length, 35);
  assert.equal(g[0], '2026-11-29');
  assert.equal(g.at(-1), '2027-01-02');
  assert.ok(g.includes('2026-12-01') && g.includes('2026-12-31'));
  for (let m = 1; m <= 12; m++) {
    const ym = `2026-${String(m).padStart(2, '0')}`, grid = monthGrid(ym);
    assert.equal(grid.length % 7, 0, ym);
    assert.equal(pd(grid[0]).getDay(), 0, ym);
    assert.equal(pd(grid.at(-1)).getDay(), 6, ym);
    assert.ok(grid.includes(`${ym}-01`), ym);
  }
});

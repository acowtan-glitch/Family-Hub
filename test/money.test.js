import { test } from 'node:test';
import assert from 'node:assert/strict';
import { incomeStreams, payerOf, isOwnMove } from '../src/money.js';

const TODAY = '2026-12-11'; // a Friday

test('payerOf reads who sent a deposit', () => {
  assert.deepEqual(payerOf({ desc: 'ACME WIDGETS - Direct deposit' }), { payer: 'ACME WIDGETS', via: 'deposit' });
  assert.deepEqual(payerOf({ desc: 'Sam Example - Interac e-Transfer' }), { payer: 'Sam Example', via: 'etransfer' });
  assert.deepEqual(payerOf({ desc: 'Interac e-Transfer received: Sam Example' }), { payer: 'Sam Example', via: 'etransfer' });
  assert.deepEqual(payerOf({ desc: 'Direct deposit from Acme Widgets' }), { payer: 'Acme Widgets', via: 'deposit' });
  assert.deepEqual(payerOf({ note: 'Coffee shop' }), { payer: 'Coffee shop', via: '' });
});

test('isOwnMove: only e-transfers from one of our own names', () => {
  const own = ['Sam Example'];
  assert.equal(isOwnMove({ desc: 'SAM EXAMPLE - Interac e-Transfer' }, own), true);
  assert.equal(isOwnMove({ desc: 'Sam Example - Interac e-Transfer' }, []), false);
  assert.equal(isOwnMove({ desc: 'Sam Example - Direct deposit' }, own), false);
  assert.equal(isOwnMove({ desc: 'Pat Sample - Interac e-Transfer' }, own), false);
});

const dep = (date, amount, desc, extra = {}) => ({ kind: 'income', date, amount, desc, note: desc.split(' - ')[0], ...extra });

test('incomeStreams finds weekly pay and a monthly benefit, skipping refunds, own moves and one-offs', () => {
  const txns = [
    ...['2026-11-20', '2026-11-27', '2026-12-04', '2026-12-11'].map(d => dep(d, 1000, 'ACME WIDGETS - Direct deposit', { category: 'Paycheque' })),
    ...['2026-09-20', '2026-10-20', '2026-11-20'].map(d => dep(d, 300, 'CANADA CHILD BENEFIT - Direct deposit')),
    ...['2026-10-01', '2026-11-01', '2026-12-01'].map(d => dep(d, 50, 'STORE REFUND - Direct deposit', { category: 'Refunds' })),
    ...['2026-11-05', '2026-11-12', '2026-11-19'].map(d => dep(d, 200, 'Sam Example - Interac e-Transfer')),
    dep('2026-11-15', 75, 'ONE OFF CO - Direct deposit'),
    dep('2026-12-12', 1000, 'ACME WIDGETS - Direct deposit', { category: 'Paycheque' }), // future: ignored
    dep('2026-12-10', 999, 'ACME WIDGETS - Direct deposit', { category: 'Paycheque', pending: true }), // pending: ignored
  ];
  const s = incomeStreams(txns, TODAY, { ownNames: ['Sam Example'] });
  assert.deepEqual(s.map(x => [x.payer, x.kind, x.repeat]), [['ACME WIDGETS', 'pay', 'weekly'], ['CANADA CHILD BENEFIT', 'benefit', 'monthly']]);
  const pay = s[0];
  assert.equal(pay.count, 4);
  assert.equal(pay.typical, 1000);
  assert.equal(pay.weekday, 'Friday');
  assert.equal(pay.next, '2026-12-18');
  assert.equal(pay.perMonth, 4333.33);
  assert.deepEqual(pay.missed, []);
  assert.deepEqual(pay.last, { date: '2026-12-11', amount: 1000 });
  assert.equal(s[1].next, '2026-12-20');
});

test('incomeStreams flags a missed payday', () => {
  const txns = ['2026-11-13', '2026-11-20', '2026-11-27', '2026-12-11'].map(d => dep(d, 900, 'ACME WIDGETS - Direct deposit', { category: 'Paycheque' }));
  const [pay] = incomeStreams(txns, TODAY);
  assert.equal(pay.repeat, 'weekly');
  assert.deepEqual(pay.missed, ['2026-12-04']);
});

test('incomeStreams: family-set name keeps a stream with too few deposits', () => {
  const txns = [dep('2026-11-01', 400, 'SIDE GIG LTD - Direct deposit'), dep('2026-12-01', 400, 'SIDE GIG LTD - Direct deposit')];
  assert.equal(incomeStreams(txns, TODAY).length, 0);
  const [s] = incomeStreams(txns, TODAY, { incomeNames: { 'side gig ltd': { label: 'Weekend work', who: 'A', kind: 'pay' } } });
  assert.equal(s.label, 'Weekend work');
  assert.equal(s.kind, 'pay');
  assert.equal(s.repeat, 'monthly');
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { billForPayment } from '../src/shared.js';

const bills = [
  { id:'cloud', name:'Cloud Storage', amount:9.99, due:'2030-03-11', repeat:'monthly' },
  { id:'phone', name:'Phone Co', amount:55, due:'2030-03-14', repeat:'monthly' },
  { id:'gym', name:'Gym', amount:20, due:'2030-03-20', repeat:'monthly' },
  { id:'mag', name:'Magazine', amount:20, due:'2030-03-21', repeat:'monthly' },
];

test('billForPayment: named payment matches by name and close amount', () => {
  assert.equal(billForPayment(bills, { amount:55.4, note:'Phone Co', date:'2030-03-13' })?.id, 'phone');
});
test('billForPayment: unnamed card purchase matches its bill on exact amount near the due date', () => {
  assert.equal(billForPayment(bills, { amount:9.99, note:'Card purchase', generic:true, date:'2030-03-10' })?.id, 'cloud');
});
test('billForPayment: unnamed purchase does not match when the amount is only close', () => {
  assert.equal(billForPayment(bills, { amount:10.5, note:'Card purchase', generic:true, date:'2030-03-10' }), null);
});
test('billForPayment: unnamed purchase does not match far from the due date', () => {
  assert.equal(billForPayment(bills, { amount:9.99, note:'Card purchase', generic:true, date:'2030-03-25' }), null);
});
test('billForPayment: unnamed purchase does not guess between two bills of the same amount', () => {
  assert.equal(billForPayment(bills, { amount:20, note:'Card purchase', generic:true, date:'2030-03-20' }), null);
});
test('billForPayment: a named purchase from another shop never matches on amount alone', () => {
  assert.equal(billForPayment(bills, { amount:9.99, note:'Corner Store', date:'2030-03-11' }), null);
});
test('billForPayment: paid or paused bills are skipped', () => {
  const xs = [{ ...bills[0], paused:true }];
  assert.equal(billForPayment(xs, { amount:9.99, note:'Card purchase', generic:true, date:'2030-03-11' }), null);
});

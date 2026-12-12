import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sameMoney, twinFix, isRefundText, ownTransferPairs, unlinkedAccounts, ruleCategory, isPendingTx, isGenericNote, redactOps, opsSection } from '../src/shared.js';

// Made-up numbers only.
const bankBuy = { id:'b1', source:'bank', kind:'expense', amount:12.34, date:'2030-05-06', note:'Card purchase', category:'Other', generic:true };

test('refund alert/statement row matches an unnamed bank row the feed booked as a purchase', () => {
  assert.ok(sameMoney({ amount:12.34, kind:'income', refund:true }, bankBuy));
  assert.ok(!sameMoney({ amount:12.34, kind:'income' }, bankBuy), 'plain money in is not a refund');
  assert.ok(!sameMoney({ amount:12.35, kind:'income', refund:true }, bankBuy), 'amount must match to the cent');
  assert.ok(!sameMoney({ amount:12.34, kind:'income', refund:true }, { ...bankBuy, generic:false, note:'Gym' }), 'named purchases are left alone');
  assert.ok(sameMoney({ amount:12.34, kind:'expense' }, bankBuy));
});

test('twinFix: refund booked as a purchase becomes money back with the store name', () => {
  assert.deepEqual(twinFix(bankBuy, { note:'Grocer', kind:'income', category:'Refunds' }),
    { note:'Grocer', generic:false, kind:'income', category:'Refunds', refund:true, edited:true });
});

test('twinFix: purchase gets the name and category; a named, sorted row is not touched', () => {
  assert.deepEqual(twinFix(bankBuy, { note:'Gas Co', kind:'expense', category:'Transport' }), { note:'Gas Co', generic:false, category:'Transport', edited:true });
  assert.deepEqual(twinFix({ ...bankBuy, generic:false, note:'Gym', category:'Health' }, { note:'Gas Co', kind:'expense', category:'Transport' }), {});
});

test('isRefundText', () => {
  assert.ok(isRefundText('You received a refund of $5.00 from Grocer'));
  assert.ok(isRefundText('Purchase reversed'));
  assert.ok(!isRefundText('You spent $5.00 at Grocer'));
});

const tx = (id, acct, amount, name, primary = '') => ({ transaction_id:id, account_id:acct, amount, name, date:'2030-05-06', personal_finance_category:{ primary } });

test('ownTransferPairs: a real move between two of your accounts is left out', () => {
  const p = ownTransferPairs([tx('o', 'A', 50, 'Transfer out'), tx('i', 'B', -50, 'Transfer in')]);
  assert.deepEqual([...p].sort(), ['i', 'o']);
});
test('ownTransferPairs: a purchase matching a top-up, or an e-Transfer from a person, is not a transfer', () => {
  assert.equal(ownTransferPairs([tx('buy', 'A', 50, 'Prepaid Card', 'TRANSPORTATION'), tx('in', 'B', -50, 'Transfer in', 'TRANSFER_IN')]).size, 0);
  assert.equal(ownTransferPairs([tx('buy', 'A', 50, 'Prepaid Card'), tx('in', 'B', -50, 'Pat - INTERAC e-Transfer', 'TRANSFER_IN')]).size, 0);
  assert.equal(ownTransferPairs([tx('o', 'A', 50, 'Pat - INTERAC e-Transfer', 'TRANSFER_OUT'), tx('i', 'B', -50, 'Transfer in', 'TRANSFER_IN')]).size, 0);
});

test('unlinkedAccounts: a statement account the live connection does not read', () => {
  assert.deepEqual(unlinkedAccounts(['Wealthsimple Wallet', 'Wealthsimple Home', 'Wealthsimple Home'], ['Wallet ••0000']), ['Wealthsimple Home']);
  assert.deepEqual(unlinkedAccounts(['Wealthsimple Wallet'], ['Wallet ••0000']), []);
  assert.deepEqual(unlinkedAccounts(['Statement'], ['Wallet ••0000']), []);
});

test('categories: gas bars named Energy, hospital parking, Shoppers', () => {
  assert.equal(ruleCategory('some town energy').category, 'Transport');
  assert.equal(ruleCategory('enova energy').category, 'Utilities');
  assert.equal(ruleCategory('wrhn@lot').category, 'Transport');
  assert.equal(ruleCategory('shoppers').category, 'Health');
  assert.notEqual(ruleCategory('shoppers stop').category, 'Health');
});

test('statement date wins over the bank feed date, only when asked', () => {
  const bank = { date:'2026-01-02', amount:4.5, kind:'expense', note:'Card purchase', generic:true, category:'Other' };
  const st = { date:'2026-01-01', amount:4.5, kind:'expense', note:'Coffee Shop', category:'Dining' };
  assert.deepEqual(twinFix(bank, st, { date:true }), { date:'2026-01-01', dateFixed:true, note:'Coffee Shop', generic:false, category:'Dining', edited:true });
  assert.equal(twinFix(bank, st).date, undefined); // alerts never move a date
  assert.deepEqual(twinFix({ ...bank, date:'2026-01-01', generic:false, note:'Coffee Shop', category:'Dining' }, st, { date:true }), {});
});

test('pending rows are kept out of totals; phone alerts count now that the bank link is gone', () => {
  assert.equal(isPendingTx({ source:'notif' }), false);
  assert.equal(isPendingTx({ source:'notif', pending:true }), false);
  assert.equal(isPendingTx({ source:'bank', pending:true }), true);
  assert.equal(isPendingTx({ source:'bank', pending:false }), false);
  assert.equal(isPendingTx({ source:'statement' }), false);
  assert.equal(isPendingTx({ by:'u1' }), false);
});

test('a hand-categorised "Card purchase" row still gets the statement name, keeping its category', () => {
  const bank = { date:'2026-01-05', amount:9, kind:'expense', note:'Card purchase', generic:false, category:'Health', edited:true };
  assert.deepEqual(twinFix(bank, { date:'2026-01-05', amount:9, kind:'expense', note:'Pharmacy', category:'Shopping' }, { date:true }), { note:'Pharmacy', generic:false, edited:true });
  assert.deepEqual(twinFix({ ...bank, note:'Pharmacy' }, { note:'Card purchase', kind:'expense' }), {});
  assert.equal(isGenericNote(' Card Purchase '), true);
  assert.equal(isGenericNote('Card purchase · probably X'), false);
});

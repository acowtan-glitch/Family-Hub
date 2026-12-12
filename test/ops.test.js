import { test } from 'node:test';
import assert from 'node:assert/strict';
import { redactOps, opsSection, opsRequestBlocked } from '../src/shared.js';

test('redactOps hides account numbers, keys and passwords but keeps dates and money', () => {
  assert.equal(redactOps('card 4111 2222 3333 4444'), 'card ••4444');
  assert.equal(redactOps('acct 0012345678'), 'acct ••5678');
  assert.equal(redactOps('password: hunter2'), 'password: [hidden]');
  assert.equal(redactOps('code=123456'), 'code: [hidden]');
  assert.equal(redactOps('ghp_ABCDEFGHIJKLMNOP1234'), '[hidden]');
  assert.equal(redactOps('$1,234.56 on 2026-01-05'), '$1,234.56 on 2026-01-05');
  assert.equal(redactOps('2026-01-05-some-task DONE'), '2026-01-05-some-task DONE');
});

test('opsSection gives a short overview and redacts sections', () => {
  const feed = { built_at:'2026-01-05 10:00', rules:'Read-only.', tev3:{ last_runs:['2026-01-05 stocks rc=0'] },
    worker:{ open_items:'- Fix the widget\n- other' }, pc:[{ id:'2026-01-04-a', status:'DONE' }, { id:'2026-01-05-b', status:'OPEN' }],
    business:{ backlog:'- [ ] Launch 1' }, money_check:{ checked_at:'2026-01-05 09:00', report:'acct 99887766554' } };
  const o = opsSection(feed);
  assert.match(o, /TEV3 \(paper only\): last run 2026-01-05 stocks rc=0/);
  assert.match(o, /PC requests: 2 total, 1 not done: 2026-01-05-b \(OPEN\)/);
  assert.match(o, /open items: - Fix the widget/);
  assert.doesNotMatch(opsSection(feed, 'money_check'), /99887766554/);
  assert.equal(opsSection(null), 'No operation feed.');
});

test('money_check section gives the verdict without the raw report', () => {
  const feed = { built_at:'x', money_check:{ verdict:'NO MATCH', checked_at:'2026-01-05 09:00', gaps:{ family_hub_only:12.5 }, report:'long raw report acct 99887766554' } };
  const s = opsSection(feed, 'money_check');
  assert.match(s, /NO MATCH/); assert.match(s, /12\.5/); assert.doesNotMatch(s, /long raw report/);
  assert.match(opsSection(feed), /Money check \(Wealthsimple is the master\): NO MATCH \(last run 2026-01-05 09:00\)/);
});

test('requests to the phone worker refuse money, trades and secrets', () => {
  for (const t of ['Buy 5 shares of XYZ', 'transfer $50 to savings', 'pay the hydro bill', 'what is the password', 'switch TEV3 to mode: live', 'enter the 2FA code'])
    assert.equal(opsRequestBlocked(t), true, t);
  for (const t of ['rerun the money check', 'run the morning brief', 'check last night\'s research results'])
    assert.equal(opsRequestBlocked(t), false, t);
});

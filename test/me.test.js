import test from 'node:test';
import assert from 'node:assert/strict';
import { lockReason } from '../public/views/me.js';

test('кабинет: когда ставку уже нельзя менять', () => {
  const leg = (o = {}) => ({ status: 'pending', game: { state: 'pre', start: 100 }, ...o });
  const bet = (o = {}) => ({ status: 'pending', live: false, topped: false, legs: [leg()], ...o });
  assert.equal(lockReason(bet(), 99), null);
  assert.match(lockReason(bet(), 100), /начался/);
  assert.match(lockReason(bet({ legs: [leg(), leg({ game: { state: 'in', start: 200 } })] }), 99), /начался/);
  assert.match(lockReason(bet({ topped: true }), 99), /пополнение/);
  assert.match(lockReason(bet({ live: true, status: 'check' }), 99), /Лайв/);
  assert.match(lockReason(bet({ status: 'won' }), 99), /рассчитана/);
});

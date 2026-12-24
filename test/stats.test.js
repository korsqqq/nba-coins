import test from 'node:test';
import assert from 'node:assert/strict';
import { playerStats } from '../public/stats.js';

const game = { home: { name: 'Knicks' }, away: { name: 'Spurs' } };
const bet = (id, status, stake, odds, o = {}) => ({ id, user_id: 1, market: 'ml', side: 'home', status, stake, odds, settled: id * 1000, game,
  payout: status === 'won' ? stake * odds : status === 'push' ? stake * 100 : 0, ...o });
const list = [bet(1, 'won', 10, 200), bet(2, 'won', 10, 150, { market: 'total', side: 'over' }), bet(3, 'lost', 20, 310, { side: 'away' }), bet(4, 'push', 50, 190),
  bet(5, 'pending', 7, 190, { settled: null }), bet(6, 'won', 99, 200, { user_id: 2 })];

test('итоги, серии и разбивка', () => {
  const s = playerStats({ id: 1 }, list);
  assert.deepEqual([s.count, s.won, s.lost, s.push, s.staked, s.profit, s.inPlay], [3, 2, 1, 1, 4000, -500, 700]);
  assert.equal(s.roi, -0.125);
  assert.deepEqual([s.streak, s.bestStreak], [-1, 2]);
  assert.deepEqual(s.curve.map((p) => p.profit), [1000, 1500, -500]);
  assert.deepEqual([s.best.id, s.worst.id], [1, 3]);
  assert.deepEqual(s.markets.map((m) => m.profit), [-1000, 0, 500]);
  assert.deepEqual(s.odds.map((o) => o.count), [0, 1, 1, 1]);
  assert.deepEqual(s.teams.map((t) => t.name), ['Knicks', 'Spurs']);
});
test('период и пустой список', () => {
  assert.equal(playerStats({ id: 1 }, list, 3000).count, 1);
  const e = playerStats({ id: 3 }, list);
  assert.deepEqual([e.count, e.winRate, e.roi, e.best, e.streak], [0, null, null, null, 0]);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { playerStats } from '../public/stats.js';

const game = { home: { name: 'Knicks' }, away: { name: 'Spurs' } };
const bet = (id, status, stake, odds, { market = 'ml', side = 'home', n = 1, ...o } = {}) => ({ id, user_id: 1, status, stake, odds, settled: id * 1000,
  legs: Array(n).fill({ market, side, game, status }), payout: status === 'won' ? stake * odds : status === 'push' ? stake * 100 : 0, ...o });
const list = [bet(1, 'won', 10, 200), bet(2, 'won', 10, 150, { market: 'total', side: 'over' }), bet(3, 'lost', 20, 310, { side: 'away' }), bet(4, 'push', 50, 190),
  bet(5, 'pending', 7, 190, { settled: null }), bet(6, 'won', 99, 200, { user_id: 2 })];

test('итоги, серии и разбивка', () => {
  const s = playerStats({ id: 1 }, list);
  assert.deepEqual([s.count, s.won, s.lost, s.push, s.staked, s.profit, s.inPlay], [3, 2, 1, 1, 4000, -500, 700]);
  assert.equal(s.roi, -0.125);
  assert.deepEqual([s.streak, s.bestStreak], [-1, 2]);
  assert.deepEqual(s.curve.map((p) => p.profit), [1000, 1500, -500]);
  assert.deepEqual([s.best.id, s.worst.id], [1, 3]);
  assert.deepEqual(s.markets.map((m) => m.profit), [-1000, 0, 500, 0, 0, 0]);
  assert.deepEqual(s.odds.map((o) => o.count), [0, 1, 1, 1, 0]);
  assert.deepEqual(s.teams.map((t) => t.name), ['Knicks', 'Spurs']);
});
test('период и пустой список', () => {
  assert.equal(playerStats({ id: 1 }, list, 3000).count, 1);
  const e = playerStats({ id: 3 }, list);
  assert.deepEqual([e.count, e.winRate, e.roi, e.best, e.streak], [0, null, null, null, 0]);
});
test('экспресс считается отдельно, его деньги не попадают в команды', () => {
  const s = playerStats({ id: 1 }, [bet(1, 'won', 10, 1200, { n: 3 }), bet(2, 'lost', 5, 180)]);
  assert.deepEqual(s.markets.map((m) => m.count), [1, 0, 0, 0, 1, 0]);
  assert.equal(s.odds[4].profit, 11000);
  // угаданные события экспресса видны у команды, а его деньги нет
  assert.deepEqual(s.teams.map((t) => [t.name, t.count, t.profit, t.hit, t.tried]), [['Knicks', 1, -500, 3, 4]]);
});
test('лайв: отдельная строка, отменённые не считаются, проверяемые в активных', () => {
  const s = playerStats({ id: 1 }, [bet(1, 'won', 10, 200, { live: true }), bet(2, 'void', 30, 200, { live: true, payout: 3000 }), bet(3, 'check', 7, 200, { live: true, settled: null })]);
  assert.deepEqual([s.count, s.push, s.profit, s.inPlay, s.pending], [1, 0, 1000, 700, 1]);
  assert.equal(s.markets[5].count, 1);
});
test('по дням: день матча, у экспресса последнего, новые сверху', () => {
  const at = (d, h) => new Date(2026, 11, d, h).getTime(), g = (d, h) => ({ ...game, start: at(d, h) });
  const on = (id, status, starts) => ({ ...bet(id, status, 10, 200), legs: starts.map(([d, h]) => ({ market: 'ml', side: 'home', status, game: g(d, h) })) });
  const s = playerStats({ id: 1 }, [on(1, 'won', [[20, 1]]), on(2, 'lost', [[20, 23]]), on(3, 'won', [[20, 19], [21, 2]]), on(4, 'push', [[22, 2]]), on(5, 'void', [[23, 2]])]);
  assert.deepEqual(s.days.map((d) => [new Date(d.at).getDate(), d.won, d.lost, d.push, d.profit, d.bets.length]), [[22, 0, 0, 1, 0, 1], [21, 1, 0, 0, 1000, 1], [20, 1, 1, 0, 0, 2]]);
  assert.equal(s.days.reduce((x, d) => x + d.profit, 0), s.profit);
});

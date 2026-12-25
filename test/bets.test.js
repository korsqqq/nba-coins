import test from 'node:test';
import assert from 'node:assert/strict';
import { groupBets } from '../public/stats.js';
import { betsView } from '../public/views/bets.js';

const at = (d, h) => new Date(2026, 11, d, h).getTime();
const game = (id, state, d, h) => ({ game_id: id, game: { start: at(d, h), state, home: { name: `H${id}`, score: 1 }, away: { name: `A${id}`, score: 2 } } });
const A = game('a', 'post', 20, 22), B = game('b', 'post', 21, 3), C = game('c', 'pre', 27, 20), D = game('d', 'pre', 26, 20);
const bet = (id, user_id, status, ...legs) => ({ id, user_id, user: `U${user_id}`, status, stake: 10, odds: 200, live: false, payout: status === 'won' ? 2000 : 0, settled: status === 'pending' ? null : at(22, 1),
  legs: legs.map(([g, s = 'pending']) => ({ ...g, market: 'ml', side: 'home', odds: 200, status: s })) });
const bets = [bet(5, 2, 'pending', [C]), bet(4, 1, 'pending', [D], [C]), bet(3, 1, 'won', [A, 'won'], [B, 'won']), bet(2, 2, 'lost', [A, 'lost']), bet(1, 2, 'won', [B, 'won'])];
const ids = (list) => list.map((x) => x.bets.map((b) => b.id));

test('ставки по дням: новые сверху, экспресс в дне последнего матча', () => {
  const g = groupBets(bets, 'date', 1);
  assert.deepEqual(ids(g), [[5, 4], [3, 1], [2]]);
  assert.deepEqual(g.map((x) => [x.profit, x.open, x.inPlay]), [[0, 2, 2000], [2000, 0, 0], [-1000, 0, 0]]);
});
test('ставки по матчам: сначала ближайшие, потом сыгранные, экспресс в каждом матче', () => {
  const g = groupBets(bets, 'game', 1);
  assert.deepEqual(g.map((x) => x.key), ['d', 'c', 'b', 'a']);
  assert.deepEqual(ids(g), [[4], [5, 4], [3, 1], [3, 2]]);
  assert.deepEqual(g.map((x) => [x.hit, x.tried]), [[0, 0], [0, 0], [2, 2], [1, 2]]);
});
test('ставки по игрокам: свои первыми', () => {
  assert.deepEqual(ids(groupBets(bets, 'user', 2)), [[5, 2, 1], [4, 3]]);
});
test('раздел: фильтры складываются, раскрытие переключается', () => {
  const S = { bets, me: { id: 1 }, users: [{ id: 1, name: 'U1' }, { id: 2, name: '<b>' }] };
  const ui = (o) => ({ betsBy: 'date', bets: 'all', betsWho: 'all', open: new Set(), ...o });
  const rows = (o) => (betsView(S, ui(o)).match(/class="what-bet"/g) ?? []).length;
  assert.equal(rows({}), 2); // раскрыт только день с активными
  assert.equal(rows({ betsWho: '2' }), 1);
  assert.equal(rows({ betsWho: '2', bets: 'done' }), 1); // активных нет: раскрыт первый день
  assert.equal(rows({ betsBy: 'user', betsWho: '2' }), 2); // фильтр игрока здесь не действует
  const key = betsView(S, ui()).match(/data-fold="([^"]+)" aria-expanded="true"/)[1];
  assert.equal(rows({ open: new Set([key]) }), 0);
  assert.match(betsView(S, ui({ bets: 'live' })), /Таких ставок нет/);
  assert.ok(!betsView(S, ui()).includes('<b>\u003c/b>') && betsView(S, ui()).includes('&#60;b&#62;'));
});

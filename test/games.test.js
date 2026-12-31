import test from 'node:test';
import assert from 'node:assert/strict';
import { matchGroups, matchBets, gamesView } from '../public/views/games.js';

const g = { id: '1', state: 'pre', home: { name: 'Rockets' }, away: { name: 'Suns' } };
const leg = (o = {}) => ({ game_id: '1', market: 'ml', side: 'home', line: null, odds: 150, status: 'pending', game: g, ...o });
let n = 0;
const bet = (user_id, o = {}) => ({ id: ++n, user_id, user: `U${user_id}`, stake: 10, odds: 150, status: 'pending', payout: null, legs: [leg()], ...o });
const state = (bets) => ({ me: { id: 1 }, users: [{ id: 1, name: 'U1' }, { id: 2, name: 'U2' }], bets });
const express = (o) => ({ legs: [leg(o), leg({ game_id: '2' })] });

test('ставки матча: группы по игрокам, свои первые, деньги экспресса не считаются', () => {
  const S = state([bet(2), bet(2, { status: 'won', payout: 1500 }), bet(2, { status: 'lost' }), bet(1), bet(1, express()), bet(1, { legs: [leg({ game_id: '3' })] })]);
  const [a, b] = matchGroups(S, g);
  assert.deepEqual([a.id, a.rows.length, a.inPlay, a.settled, a.waiting], [1, 2, 10, 0, 2]);
  assert.deepEqual([b.id, b.rows.length, b.inPlay, b.settled, b.profit, b.waiting], [2, 3, 10, 2, -500, 1]);
});
test('ставки матча: до трёх видны сразу, больше сворачиваются, свои раскрыты', () => {
  const few = matchBets(state([bet(1), bet(2)]), g, new Set());
  assert.ok(!few.includes('data-fold') && few.includes('U2'));
  const S = state([bet(1), bet(2), bet(2), bet(2, express({ status: 'won' }))]), open = new Set();
  const count = () => (matchBets(S, g, open).match(/Победа Rockets/g) ?? []).length;
  assert.equal(count(), 1);
  assert.ok(!matchBets(S, g, open).includes('Ждём результат'));
  open.add('match-1-2'); assert.equal(count(), 4); assert.match(matchBets(S, g, open), /в экспрессе/);
  open.add('match-1-1-shown'); assert.equal(count(), 3);
  assert.equal(matchBets(state([]), g, open), '');
});
test('ставки матча: имена экранируются', () => {
  const html = matchBets(state([bet(1, { user: '<b>' }), bet(2), bet(2), bet(2)]), g, new Set());
  assert.ok(!html.includes('<b><b>'));
});
test('карточка: время начала прошло, а матч ещё не идёт — вместо кэфов объяснение', () => {
  const side = (o) => ({ odds: o, line: null }), team = (abbr) => ({ name: abbr, abbr, score: 0 });
  const game = (o) => ({ ...g, home: team('AAA'), away: team('BBB'), status: 'STATUS_SCHEDULED', odds: { ml: { home: side(213), away: side(175) } }, ...o });
  const html = (o) => gamesView({ ...state([]), games: [game(o)] }, { games: 'next', picks: [], open: new Set() });
  const past = Date.now() - 60e3, note = /Приём до матча закрыт/;
  assert.match(html({ start: past }), note);
  assert.ok(!html({ start: past }).includes('data-pick'));
  const open = html({ start: Date.now() + 60e3 });
  assert.ok(open.includes('data-pick') && !note.test(open));
  assert.doesNotMatch(html({ start: past, odds: null }), note);
  assert.doesNotMatch(html({ start: past, status: 'STATUS_POSTPONED' }), note);
});

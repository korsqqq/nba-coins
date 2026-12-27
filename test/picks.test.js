import test from 'node:test';
import assert from 'node:assert/strict';
import { addPick, findLine, linesOf, parseLog, parseProps } from '../public/props.js';
import { pickLabel } from '../public/format.js';
import { playerStats } from '../public/stats.js';

const team = (gameId, side = 'home', market = 'ml') => ({ gameId, market, side, odds: 150, line: null, live: false });
const prop = (gameId, player, market = 'pts', line = 21.5, side = 'over') => ({ gameId, player, name: 'Имя', market, side, line, odds: 190, live: false });
test('купон: одно событие с матча, прежний выбор сам не пропадает', () => {
  const start = [prop('1', '7'), team('2')];
  for (const next of [prop('1', '7', 'reb', 5.5), prop('1', '8'), prop('1', '7', 'pts', 25, 'atleast'), team('1')]) {
    const r = addPick(start, next);
    assert.deepEqual(r.picks, start); assert.equal(r.clash.why, 'game'); assert.deepEqual(r.clash.after, [next, team('2')]);
  }
  assert.equal(addPick(start, team('2', 'away')).clash.why, 'game');
  assert.deepEqual(addPick(start, prop('1', '7')).picks, [team('2')]); // повторное нажатие снимает
  assert.equal(addPick(start, prop('3', '9')).picks.length, 3);
  const live = { ...team('5'), live: true };
  assert.deepEqual([addPick(start, live).clash.why, addPick(start, live).picks.length, addPick([], live).picks.length, addPick([live], team('6')).clash.why], ['live', 2, 1, 'live']);
  assert.equal(addPick(Array.from({ length: 10 }, (_, i) => team(`${i}`)), team('x')).clash.why, 'max');
});
test('линия: основная и дополнительные, сдвиг линии', () => {
  const P = parseProps({ open: true, players: [], lines: [['7', 'pts', 'under', 22.5, 185, true], ['7', 'pts', 'over', 22.5, 190, true], ['7', 'pts', 'atleast', 20, 140, false], ['7', 'dd', 'yes', null, 300, true]] });
  assert.deepEqual(linesOf(P, '7', 'pts').main.map((l) => l.side), ['over', 'under']); assert.equal(linesOf(P, '7', 'pts').more.length, 1);
  assert.deepEqual(P.markets.map(([k]) => k), ['pts', 'dd']);
  assert.equal(findLine(P, prop('1', '7')).line, 22.5); assert.equal(findLine(P, prop('1', '7', 'pts', 25, 'atleast')), null); assert.equal(findLine(P, prop('1', '7', 'dd', null, 'yes')).odds, 300);
});
test('подписи и статистика ставок', () => {
  assert.equal(pickLabel(prop('1', '7')), 'Имя: очки больше 21.5');
  assert.equal(pickLabel({ player: 'Имя', player_id: '7', market: 'reb', side: 'atleast', line: 10 }), 'Имя: подборы 10+');
  assert.equal(pickLabel({ player: 'Имя', market: 'dd', side: 'yes', line: null }), 'Имя: дабл-дабл');
  const s = playerStats({ id: 1 }, [{ id: 1, user_id: 1, status: 'won', stake: 10, odds: 190, payout: 1900, settled: 1, legs: [{ player_id: '7', player: 'Имя', market: 'pts', side: 'over', line: 1.5, status: 'won', game: { home: { name: 'A' }, away: { name: 'B' } } }] }]);
  assert.equal(s.markets.find((m) => m.name === 'Игроки').profit, 900); assert.deepEqual(s.teams, []);
});
test('журнал игр: предсезонка не считается, порядок, сочетания', () => {
  const names = ['minutes', 'threePointFieldGoalsMade-threePointFieldGoalsAttempted', 'totalRebounds', 'assists', 'blocks', 'steals', 'points'], ev = (id, ...stats) => ({ eventId: id, stats });
  const g = parseLog({ names, events: { 1: { gameDate: '2026-12-01T00:00Z', atVs: '@', opponent: { abbreviation: 'NY' } }, 2: { gameDate: '2026-12-03T00:00Z', atVs: 'vs', opponent: { abbreviation: 'LAL' } } },
    seasonTypes: [{ displayName: '2026-27 Regular Season', categories: [{ type: 'event', events: [ev('1', '30', '3-6', '10', '11', '0', '1', '26'), ev('2', '20', '0-1', '2', '3', '4', '5', '6')] }] }, { displayName: '2026-27 Preseason', categories: [{ type: 'event', events: [ev('9', '9', '9-9', '9', '9', '9', '9', '99')] }] }] });
  assert.equal(g.count, 2); assert.deepEqual(g.last.map((x) => [x.opp, x.home, x.tpm, x.pra, x.dd, x.td]), [['LAL', true, 0, 11, 0, 0], ['NY', false, 3, 47, 1, 1]]); assert.equal(g.avg('pts'), 16);
  assert.equal(parseLog({}).avg('pts'), null);
});

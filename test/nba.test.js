import test from 'node:test';
import assert from 'node:assert/strict';
import { parseStandings, parseInjuries, parseSchedule, parseRoster, parsePlayer, parseResults, teamId } from '../public/nba.js';

test('таблица: порядок конференций и мест', () => {
  const team = (id, seed) => ({ team: { id, shortDisplayName: `T${id}`, abbreviation: 'X', logos: [] }, stats: [['playoffseed', seed], ['wins', '5'], ['losses', '27'], ['streak', 'L9'], ['differential', '-10.7'], ['total', '5-27']].map(([type, displayValue]) => ({ type, displayValue })) });
  const [east, west] = parseStandings({ children: [{ name: 'Western Conference', standings: { entries: [team('1', '1')] } }, { name: 'Eastern Conference', standings: { entries: [team('3', '10'), team('2', '2')] } }] });
  assert.equal(west.west, true);
  assert.deepEqual(east.teams.map((t) => t.seed), [2, 10]);
  assert.deepEqual([east.teams[0].wins, east.teams[0].losses, east.teams[0].streak, east.teams[0].diff, east.teams[0].logo], [5, 27, 'L9', -10.7, null]);
});
test('травмы: перевод, порядок, незнакомые значения', () => {
  const inj = (name, status, details) => ({ athlete: { displayName: name }, status, date: '2026-12-22T22:23Z', details });
  const r = parseInjuries({ team: { displayName: 'New York Knicks', color: 'red;x' }, injuries: [inj('A', 'Day-To-Day', { type: 'Spleen' }), inj('B', 'Out', { type: 'Knee', side: 'Left', returnDate: '2026-12-25', fantasyStatus: { description: 'OFS' } }), inj('C', 'Out')] });
  assert.equal(r.color, null);
  assert.deepEqual(r.list.map((x) => [x.player, x.status, x.part, x.season]), [['B', 'Не играет', 'Колено слева', true], ['C', 'Не играет', null, false], ['A', 'Под вопросом', 'Spleen', false]]);
  assert.deepEqual(parseInjuries({ injuries: [] }).list, []);
});
test('матчи: счёт с точки зрения команды, последние десять, перенесённые не считаются', () => {
  const ev = (d, us, them, type = { completed: true, state: 'post' }, home = true) => ({ date: `2026-12-${String(d).padStart(2, '0')}T00:00Z`, competitions: [{ status: { type }, competitors: [
    { homeAway: home ? 'away' : 'home', score: them === null ? undefined : { value: them }, team: { id: '2', shortDisplayName: 'Celtics' } }, { homeAway: home ? 'home' : 'away', score: us === null ? undefined : { value: us }, team: { id: '18' } }] }] });
  const r = parseSchedule({ events: [...Array.from({ length: 12 }, (_, i) => ev(i + 1, 100, 90)), ev(13, 80, 110, undefined, false), ev(14, null, null, { completed: false, state: 'post' }), ev(25, null, null, { completed: false, state: 'pre' })] }, '18');
  assert.equal(r.last.length, 10);
  assert.deepEqual([r.last[0].us, r.last[0].them, r.last[0].home, r.last[0].opp.name], [80, 110, false, 'Celtics']);
  assert.deepEqual([r.scored, r.allowed, r.next.length], [98, 92, 1]);
  assert.equal(teamId('NY'), '18');
  assert.equal(teamId('EAST'), null);
});
test('состав: метры и килограммы, порядок, пустые поля', () => {
  const r = parseRoster({ coach: [{ firstName: 'Mike', lastName: 'Brown' }], athletes: [{ id: 2, displayName: 'B', position: { abbreviation: 'C' } },
    { id: 1, displayName: 'A', jersey: '11', height: 74, weight: 190, age: 30, position: { abbreviation: 'G' }, birthPlace: { city: 'Riga', country: 'Latvia' }, contract: { salary: 0 } }] });
  assert.deepEqual(r.players.map((p) => p.id), ['1', '2']);
  assert.deepEqual([r.players[0].cm, r.players[0].kg, r.players[0].place, r.players[0].role, r.players[0].salary], [188, 86, 'Riga, Латвия', 'Защитник', null]);
  assert.deepEqual([r.players[1].cm, r.players[1].born, r.players[1].place, r.coach], [null, null, null, 'Mike Brown']);
});
test('игрок: средние, последние игры, новичок без статистики', () => {
  const r = parsePlayer({ statistics: { names: ['gamesPlayed', 'avgPoints'], splits: [{ displayName: 'Regular Season', stats: ['29', '25.5'] }] },
    gameLog: { statistics: [{ names: ['minutes', 'points'], events: [{ eventId: '7', stats: ['38', '29'] }, { eventId: 'нет', stats: [] }] }], events: { 7: { gameDate: '2026-12-13T01:30:00Z', homeTeamId: '14', awayTeamId: '18', homeTeamScore: '104', awayTeamScore: '98', gameResult: 'L', team: { id: '18' }, opponent: { abbreviation: 'MIA' } } } } });
  assert.deepEqual([r.splits[0].name, r.splits[0].avgPoints], ['Сезон', '25.5']);
  assert.deepEqual(r.games.map((g) => [g.opp, g.home, g.us, g.them, g.won, g.points]), [['MIA', false, '98', '104', false, '29']]);
  assert.deepEqual(parsePlayer({}), { splits: [], games: [] });
});
test('сыгранные матчи: четверти, овертайм, лучшие, идущие и перенесённые не попадают', () => {
  const side = (homeAway, id, score, parts) => ({ homeAway, score: String(score), team: { id, shortDisplayName: `T${id}`, abbreviation: 'X' }, linescores: parts?.map((value) => ({ value })),
    leaders: [{ name: 'rating', leaders: [] }, { name: 'points', leaders: [{ displayValue: '31', athlete: { displayName: 'A' } }] }, { name: 'assists', leaders: [] }] });
  const ev = (id, name, completed, period) => ({ id, date: '2026-12-24T00:30Z', status: { period, type: { name, completed } }, competitions: [{ competitors: [side('away', '2', 99, [20, 20, 20, 30, 9]), side('home', '1', 101)] }] });
  const r = parseResults({ events: [ev('1', 'STATUS_FINAL', true, 5), ev('2', 'STATUS_IN_PROGRESS', false, 3), ev('3', 'STATUS_POSTPONED', true, 0)] });
  assert.deepEqual(r.map((g) => [g.id, g.ot, g.home.id, g.home.score, g.home.parts.length, g.away.parts.at(-1)]), [['1', true, '1', 101, 0, 9]]);
  assert.deepEqual(r[0].home.leaders, [{ kind: 'points', value: '31', name: 'A' }]);
  assert.deepEqual(parseResults({ events: [] }), []);
});

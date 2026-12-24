import test from 'node:test';
import assert from 'node:assert/strict';
import { parseStandings, parseInjuries, parseSchedule, teamId } from '../public/nba.js';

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

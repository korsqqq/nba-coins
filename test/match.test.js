import test from 'node:test';
import assert from 'node:assert/strict';
import { parseMatch, playText, matchStatus } from '../public/live.js';
import { court } from '../public/chart.js';

test('ход игры: перевод событий, незнакомое остаётся как есть', () => {
  const t = (text, o = {}) => playText({ text, ...o });
  assert.equal(t('Quentin Grimes makes 26-foot three pointer (Austin Reaves assists)', { pointsAttempted: 3 }), 'Quentin Grimes забивает трёхочковый с 7,9 м, передача: Austin Reaves');
  assert.equal(t('LeBron James makes 25-foot running jump shot', { scoreValue: 3 }), 'LeBron James забивает трёхочковый с 7,6 м');
  assert.equal(t("Walker Kessler blocks Adem Bona 's 6-foot alley oop dunk"), 'Walker Kessler блокирует бросок, бросает Adem Bona');
  assert.equal(t('VJ Edgecombe misses free throw 2 of 2'), 'VJ Edgecombe не забивает штрафной (2 из 2)');
  assert.equal(t('LeBron James bad pass\nturnover (Matisse Thybulle steals)'), 'LeBron James: неточный пас, перехват: Matisse Thybulle');
  assert.equal(t('LeBron James out of bounds lost ball turnover'), 'LeBron James: мяч ушёл в аут');
  assert.equal(t('76ers offensive team rebound'), '76ers: подбор в атаке');
  assert.equal(t('Walker Kessler loose ball foul'), 'Walker Kessler: фол в борьбе за мяч');
  assert.equal(t("(06:09) [76ers] COACH'S CHALLENGE (CALL STANDS) [76ers] charged with a timeout"), '76ers: тренер оспорил, решение осталось');
  assert.equal(t("Lakers Coach's Challenge"), 'Lakers: тренер оспаривает решение');
  assert.equal(t('End of the 1st Quarter'), 'Конец 1-й четверти');
  assert.equal(t('Something new happens'), 'Something new happens');
});
const play = (id, period, clock, o = {}) => ({ id, period: { number: period }, clock: { displayValue: clock }, text: 'x', homeScore: 0, awayScore: 0, type: { text: 'Jump Shot' }, ...o });
const raw = (status, plays = [], box = {}) => ({ header: { competitions: [{ status, competitors: ['home', 'away'].map((homeAway, i) => ({ homeAway, score: '7', team: { id: i + 1, name: homeAway, abbreviation: homeAway } })) }] }, plays, ...box });
test('матч: время по периодам, броски, вероятность, статистика по названиям колонок', () => {
  const m = parseMatch(raw({ period: 5, displayClock: '45.3', type: { state: 'in', name: 'STATUS_IN_PROGRESS' } }, [
    play('1', 1, '11:42', { shootingPlay: true, coordinate: { x: 39, y: 22 }, pointsAttempted: 3 }), play('2', 4, '0.0'),
    play('3', 5, '45.3', { shootingPlay: true, type: { text: 'Free Throw - 1 of 2' }, coordinate: { x: -214748340, y: -214748365 } })], {
    winprobability: [{ playId: '1', homeWinPercentage: 0 }],
    boxscore: { players: [{ team: { id: 1 }, statistics: [{ keys: ['points', 'minutes'], athletes: [{ active: true, starter: true, athlete: { id: 5, displayName: 'A' }, stats: ['22', '28'] }, { didNotPlay: true, athlete: { id: 6, displayName: 'B' }, stats: [] }] }] }] } }));
  assert.deepEqual(m.plays.map((p) => p.at), [18, 2880, 2880 + 254.7]);
  assert.equal(m.length, 3180);
  assert.deepEqual(m.plays.map((p) => p.wp), [0, null, null]); // ноль не теряется
  assert.deepEqual(m.plays.map((p) => p.shot), [{ x: 39, y: 22, three: true }, null, null]);
  assert.deepEqual(m.home.players[0].stats.slice(0, 3), ['28', '22', '–']);
  assert.equal(m.home.players[1].stats, null);
  assert.equal(matchStatus(m), 'Овертайм, 45.3');
});
test('матч до начала и без данных не ломается', () => {
  const m = parseMatch({ ...raw({ type: { state: 'pre', name: 'STATUS_SCHEDULED' } }), plays: undefined });
  assert.deepEqual([m.plays, m.home.players, m.length, matchStatus(m)], [[], [], 2880, 'Ещё не начался']);
  assert.match(court([{ scored: true, text: '<b>', shot: { x: 25, y: 0 } }], 'home'), /&#60;b&#62;/);
});

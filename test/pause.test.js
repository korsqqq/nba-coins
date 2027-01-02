import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import { gunzipSync } from 'node:zlib';
import { buildFeed } from '../public/center/feed.js'; import { pauseAt, pauseLeft, digits, LONG } from '../public/center/pause.js';
const dir = new URL('./games/', import.meta.url);
const T0 = Date.parse('2026-12-31T01:00:00Z'); let n = 0;
const play = (q, clock, type, wall, o = {}) => ({ id: String(++n), period: { number: q }, clock: { displayValue: clock }, type: { text: type }, text: type, wallclock: new Date(T0 + wall * 1000).toISOString(), homeScore: 10, awayScore: 8, ...o });
const feedOf = (plays, state = 'in') => buildFeed({ header: { id: '1', competitions: [{ status: { type: { state }, period: 1 }, competitors: ['home', 'away'].map((homeAway, i) => ({ homeAway, score: '0', team: { id: String(i + 1), name: homeAway, abbreviation: homeAway } })) }] }, plays });
const shot = (q, clock, wall) => play(q, clock, 'Jump Shot', wall, { shootingPlay: true, team: { id: '1' } });
const out = (q, clock, wall, team = '2') => play(q, clock, 'Full Timeout', wall, { team: { id: team } });

test('пауза: тайм-аут держится через замены и кончается с игрой', () => {
  const f = feedOf([shot(1, '7:00', 0), out(1, '6:50', 20), play(1, '6:50', 'Substitution', 60)]);
  assert.equal(pauseAt(f, 1).id, pauseAt(f, 2).id); assert.ok(!pauseAt(f, 1).next); // замена во время паузы табло не сбивает
  assert.equal(pauseAt(f, 0), null); const p = pauseAt(f, 2);
  assert.equal(p.kind, 'timeout'); assert.equal(p.side, 1); assert.equal(p.long, LONG.timeout); assert.equal(p.end, null);
  assert.equal(digits(pauseLeft(p, T0 + 50e3).left), '2:30'); assert.equal(pauseLeft(p, T0 + 210e3).left, 0); assert.equal(pauseLeft(p, T0 + 400e3), null);
  const g = feedOf([shot(1, '7:00', 0), out(1, '6:50', 20), shot(1, '6:40', 215)]); assert.equal(pauseAt(g, 2), null);
  const known = pauseAt(g, 1); assert.equal((known.end - T0) / 1000, 205); assert.equal(pauseLeft(known, T0 + 206e3), null); // продолжение известно: конец точный
});
test('пауза: третий тайм-аут четверти и овертайм короче', () => {
  const f = feedOf([out(2, '9:00', 0), shot(2, '8:00', 300), out(2, '7:00', 400), shot(2, '6:00', 700), out(2, '5:00', 800), shot(2, '4:00', 1000), out(5, '3:00', 3000)]);
  assert.deepEqual([0, 2, 4, 6].map((i) => pauseAt(f, i).long), [180, 180, 100, 100]);
});
test('пауза: перерывы, овертайм и конец матча', () => {
  const end = (q, o) => feedOf([play(q, '0.0', 'End Period', 0, o)]);
  assert.deepEqual([1, 2, 3].map((q) => pauseAt(end(q), 0).kind), ['quarter', 'half', 'quarter']); assert.equal(pauseAt(end(2), 0).long, LONG.half);
  assert.equal(pauseAt(end(4), 0), null); assert.equal(pauseAt(end(4, { homeScore: 99, awayScore: 99 }), 0).long, LONG.over);
  const over = feedOf([play(2, '0.0', 'End Period', 0)], 'post'); assert.equal(pauseAt(over, 0), null);
});
test('пауза: просмотр эпизода без отсчёта, челлендж при тайм-ауте подписан', () => {
  const f = feedOf([shot(3, '5:00', 0), play(3, '5:00', 'Ref-Initiated Review (Stands)', 10)]), p = pauseAt(f, 1);
  assert.equal(p.kind, 'review'); assert.equal(p.challenge, false); assert.deepEqual(pauseLeft(p, T0 + 40e3), { past: 30, left: null, part: null }); assert.equal(pauseLeft(p, T0 + 600e3), null);
  const c = pauseAt(feedOf([out(3, '5:00', 0), play(3, '5:00', "Coach's Challenge (Overturned)", 5)]), 1); assert.equal(c.kind, 'timeout'); assert.equal(c.challenge, true);
});
test('пауза: на настоящих матчах отсчёт не длиннее настоящей паузы', () => {
  const miss = []; let all = 0;
  for (const id of fs.readdirSync(dir)) {
    const raw = JSON.parse(gunzipSync(fs.readFileSync(new URL(`${id}/raw.json.gz`, dir)))), f = buildFeed(raw); f.final = false; let was = '';
    f.events.forEach((e, k) => { const p = pauseAt(f, k); if (!p || p.id === was || !p.next || p.long === null) return; was = p.id; all++; miss.push((p.end - p.start) / 1000 - p.long); });
    f.final = true; assert.equal(pauseAt(f, f.events.length - 1), null);
  }
// длина паузы зависит от телеканала: в 401910210 они дольше обычных. Важно, чтобы игра не началась, пока на табло ещё много времени
  const early = miss.filter((v) => v < -15).length; assert.ok(all >= 15, `пауз ${all}`); assert.ok(early / all <= 0.1, `игра началась раньше отсчёта: ${early} из ${all}`);
});

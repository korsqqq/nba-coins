// Match Center: лента событий, общий контроллер и имитация Live на двух настоящих записях (вторая с двумя овертаймами)
import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import { gunzipSync } from 'node:zlib'; import { execFile } from 'node:child_process'; import { promisify } from 'node:util';
import { buildFeed, diffFeed, periodStart } from '../public/center/feed.js'; import { script2d, find } from '../public/center/script.js'; import { makePlayer } from '../public/center/player.js'; import { parseMatch } from '../public/live.js'; import { liveView } from '../tools/live-view.mjs';
const dir = new URL('./games/', import.meta.url), load = (id) => JSON.parse(gunzipSync(fs.readFileSync(new URL(`${id}/raw.json.gz`, dir)))), run = promisify(execFile);
const A = load('401910210'), OT = load('401909977');
const player = (f, opt) => { const P = makePlayer(opt); for (const q of f.periods) P.setScript(script2d(f, q)); P.setFeed(f); return P; };
const play = (P, s) => { for (let i = 0; i < s * 20; i++) P.tick(0.05); };

test('лента: порядок, счёт и статистика сходятся с ESPN', () => {
  for (const raw of [A, OT]) {
    const f = buildFeed(raw), c = raw.header.competitions[0].competitors, last = f.events.at(-1), score = (s) => Number(c.find((t) => t.homeAway === s).score);
    assert.equal(f.events.length, raw.plays.length); assert.equal(new Set(f.events.map((e) => e.eventId)).size, f.events.length);
    assert.deepEqual([last.homeScore, last.awayScore], [score('home'), score('away')]);
    for (let i = 1; i < f.events.length; i++) assert.ok(f.events[i].period >= f.events[i - 1].period);
    for (const e of f.events) if (e.type === 'ft') assert.equal(e.coordinates, null);
  }
  assert.deepEqual(buildFeed(OT).periods, [1, 2, 3, 4, 5, 6]); assert.equal(periodStart(6), 2880 + 300);
});

test('лента: исправление и новые события находятся по номеру', () => {
  const a = buildFeed(liveView(A, { from: 900 })), b = buildFeed(liveView(A, { from: 900, seconds: 60 })), c = buildFeed(liveView(A, { from: 900, seconds: 60, fix: true }));
  assert.ok(diffFeed(a, b).added.length > 0); assert.equal(diffFeed(a, b).changed.length, 0); assert.equal(diffFeed(b, b).added.length, 0);
  const d = diffFeed(b, c); assert.equal(d.added.length, 0); assert.equal(d.changed.length, 1);
});

test('parseMatch по-прежнему отдаёт те же поля, сырой ответ не попадает в сравнение', () => { const m = parseMatch(A); assert.ok(m.raw); assert.ok(!Object.keys(m).includes('raw')); });

test('контроллер: пауза, скорость, переход к событию, повтор', () => {
  const f = buildFeed(A), P = player(f); assert.equal(P.q, 1); play(P, 3); const t = P.t; P.toggle(); play(P, 2); assert.equal(P.t, t); P.toggle(); P.setSpeed(2); play(P, 1); assert.ok(Math.abs(P.t - t - 2) < 0.2); P.setSpeed(1);
  const e = f.events.find((x) => x.period === 3 && x.type === 'shot' && x.made); P.seekEvent(e.eventId); assert.equal(P.q, 3); const s = P.script(); assert.ok(P.t < s.ev[find(s, e.eventId)].t, 'результат не показан до анимации'); assert.ok(P.shown() < e.i);
  play(P, 8); const was = P.t, k = P.shown(); P.replay(); assert.ok(P.replaying()); play(P, 30); assert.ok(!P.replaying()); assert.ok(P.t >= was && P.shown() >= k);
});

test('контроллер: матч доходит до конца через все четверти и овертаймы', () => { const f = buildFeed(OT), P = player(f), q = []; P.setSpeed(10); for (let i = 0; i < 4e5 && P.phase !== 'end'; i++) { P.tick(0.05); if (q.at(-1) !== P.q) q.push(P.q); } assert.deepEqual(q, [1, 2, 3, 4, 5, 6]); assert.equal(P.phase, 'end'); assert.equal(P.shown(), f.events.length - 1); });

test('контроллер: перемотка выключает LIVE, кнопка возвращает', () => {
  const f = buildFeed(liveView(A, { from: 1800, now: Date.now() })), P = player(f); assert.ok(P.live); assert.equal(P.q, 3); P.seekGame(100); assert.ok(!P.live); assert.equal(P.q, 1); P.goLive(); assert.ok(P.live); assert.equal(P.q, 3); play(P, 30); assert.equal(P.shown(), f.events.length - 1); assert.equal(P.phase, 'wait');
});

const sim = async (env, ...a) => JSON.parse((await run(process.execPath, ['tools/live-check.mjs', ...a, 'test/games'], { cwd: new URL('..', import.meta.url), env: { ...process.env, ...env } })).stdout);
for (const id of ['401910210', '401909977']) test(`Live 2D, весь матч ${id}: всё показано один раз и не раньше данных`, async () => { const r = await sim({}, id, '2d', ''); assert.equal(r.final, 'end'); assert.deepEqual([r.missed, r.repeats, r.early, r.cutsOnUpdate], [0, 0, 0, 0]); });
test('Live 3D, начало второго овертайма: без повторов и скачков мяча', async () => { const r = await sim({ STOP: '240' }, '401909977', '3d', '6'); assert.ok(r.shown > 3); assert.deepEqual([r.repeats, r.early, r.jumpsSeen], [0, 0, 0]); });

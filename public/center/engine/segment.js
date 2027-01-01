// Одна четверть матча: из ответа ESPN в готовую запись движения. Работает и в фоновом потоке, и в тестах.
// Четверть считается отдельно: граница чистая (игроки выходят заново), а новая порция Live не трогает прошлые четверти.
import { buildGame, periodStart } from './data.js';
import { buildTimeline } from './timeline.js';
import { simulate } from './sim.js';
import { buildFeet } from './feet.js';
import { buildStory } from './story.js';

// Расчёт опирается только на то, что уже не изменится. Передачи из протокола растут по ходу матча, поэтому берём их на начало четверти:
// иначе после каждого обновления защита разбиралась бы по-новому и показанные сцены менялись бы задним числом.
function steady(game, from) {
  const ast = new Map(); for (const e of game.events.slice(0, from)) if (e.k === 'shot' && e.made && e.p2) ast.set(e.p2, (ast.get(e.p2) ?? 0) + 1);
  for (const p of game.players.values()) p.box = { AST: ast.get(p.id) ?? 0 };
  for (const t of game.teams) t.players.sort((a, b) => b.starter - a.starter || Number(a.id) - Number(b.id));
}
export function makeSegment(raw, rosters, q, live = false) {
  const game = buildGame(raw, rosters), from = game.events.findIndex((e) => e.q === q), to = game.events.findLastIndex((e) => e.q === q) + 1;
  if (from < 0) return null;
  const ended = game.events.slice(from, to).some((e) => e.k === 'end') || to < game.events.length, over = !live && to === game.events.length, wait = live && !ended;
  steady(game, from); game.events.length = to; let w = 0; for (const e of game.events) { w = Math.max(w, Date.parse(e.raw.wallclock ?? '') || w); e.wall = w; }
  const tl = buildTimeline(game, { from, to, g0: periodStart(q), wait, over, live }), track = simulate(game, tl), feet = buildFeet(track);
  track.sceneAt = (t) => tl.scenes.findLast((s) => s.t0 <= t) ?? tl.scenes[0];
  const story = buildStory(game, tl, track, () => '');
  return { q, game, tl, track, feet, story, ended, over, wait, edge: wait ? tl.scenes.at(-1).t0 : tl.T };
}
// то, что можно передать между потоками: без функций и без исходных ответов ESPN
export function pack(s) {
  for (const e of s.game.events) delete e.raw;
  const { ids, N, pos, aim, ball, acts, jumps, cuts, plays, cheers } = s.track, HZ = s.track.HZ;
  const plain = (e) => e;
  const msg = { q: s.q, ended: s.ended, over: s.over, wait: s.wait, edge: s.edge, game: s.game, scenes: s.tl.scenes, knots: s.tl.knots, T: s.tl.T, ids, N, HZ, pos, aim, ball, acts, jumps, cuts, plays, cheers, feet: s.feet, ev: s.story.ev.map(plain) };
  const move = [pos.buffer, aim.buffer]; for (const f of s.feet.values()) if (f.hip?.buffer) move.push(f.hip.buffer);
  return [msg, move];
}
const TAU = Math.PI * 2, wrap = (a) => a - TAU * Math.round(a / TAU), clamp = (v, a, b) => Math.min(b, Math.max(a, v)), mix = (a, b, u) => a + (b - a) * u;
// обратно: функции поверх полученных массивов. Формулы те же, что в sim.js
export function unpack(m) {
  const { ids, N, HZ, pos, aim, ball, acts, jumps, cuts, plays, cheers, scenes } = m, P = ids.length, DT = 1 / HZ, slot = new Map(ids.map((id, i) => [id, i])), tl = { scenes, knots: m.knots, T: m.T }, hip = m.feet;
  const at = (pid, q) => {
    const i = slot.get(pid), f = clamp(q * HZ, 0, N - 2), k = Math.floor(f), u = f - k, a = (k * P + i) * 3, b = a + P * 3, x0 = pos[a], y0 = pos[a + 1], x1 = pos[b], y1 = pos[b + 1];
    const c = Math.max(0, k - 2) * P * 3 + i * 3, d = Math.min(N - 1, k + 3) * P * 3 + i * 3, n = (Math.min(N - 1, k + 3) - Math.max(0, k - 2)) * DT, far = Math.abs(x1 - x0) + Math.abs(y1 - y0) > 700;
    return { x: far ? x0 / 1000 : mix(x0, x1, u) / 1000, y: far ? y0 / 1000 : mix(y0, y1, u) / 1000, h: pos[a + 2] / 1e4 + (far ? 0 : wrap((pos[b + 2] - pos[a + 2]) / 1e4) * u), vx: (pos[d] - pos[c]) / 1000 / n, vy: (pos[d + 1] - pos[c + 1]) / 1000 / n };
  };
  const aimAt = (pid, q) => { const i = slot.get(pid), f = clamp(q * HZ, 0, N - 2), k = Math.floor(f), a = (k * P + i) * 2, b = a + P * 2, g = (o) => aim[a + o] / 1e4 + wrap((aim[b + o] - aim[a + o]) / 1e4) * (f - k); return { chest: g(0), eyes: g(1) }; };
  const actsBy = new Map(); for (const a of acts) { if (!actsBy.has(a.pid)) actsBy.set(a.pid, []); actsBy.get(a.pid).push(a); }
  const sceneIdx = (t) => { let x = 0, y = scenes.length - 1; while (x < y) { const k = (x + y + 1) >> 1; if (scenes[k].t0 <= t) x = k; else y = k - 1; } return x; };
  const track = { game: m.game, tl, HZ, N, ids, slot, pos, aim, ball, acts, actsBy, jumps, cuts, plays, cheers, at, aimAt, sceneAt: (t) => scenes[sceneIdx(t)] };
  const ev = m.ev, idx = (t) => { let a = 0, b = ev.length; while (a < b) { const k = (a + b) >> 1; if (ev[k].t <= t) a = k + 1; else b = k; } return a; };
  const story = { ev, idx, scoreAt: (t) => { const e = ev[idx(t) - 1]; return e ? [e.hs, e.as] : [0, 0]; }, cheer: (e) => cheers.some((c) => c.pid === e.p && Math.abs(c.t0 - e.t - 0.75) < 0.01) };
  return { q: m.q, ended: m.ended, over: m.over, wait: m.wait, edge: m.edge, game: m.game, tl, track, feet: hip, story, sceneIdx };
}

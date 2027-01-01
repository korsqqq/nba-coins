// Единая шкала. Время сцены t идёт всегда, игровое время g стоит, когда стоят часы матча.
// Матч превращается в цепочку сцен: розыгрыш (play), пауза (dead), штрафной (ft), спорный (jump).
const STOP = new Set(['foul', 'timeout', 'sub', 'misc', 'end', 'ft']);
import { attacks } from './data.js';
export const WAIT = 75; // столько секунд игроки могут спокойно ждать следующее событие
const TIP = new Set(['tip', 'tipdunk']);
// сколько мяч летит от кольца до рук: дальний бросок отскакивает выше и дальше, у близкого энергии мало
const bounce = (e) => { const r = e.k === 'ft' ? 4.2 : Math.hypot(e.pos?.d ?? 3, e.pos?.w ?? 0), v = ((e.i * 7919) % 97) / 97; return e.blk ? 0.7 + v * 0.5 : r < 2.4 ? (v < 0.55 ? 0.46 + v * 0.2 : 0.95 + v * 0.3) : clamp(0.55 + r * 0.055, 0.6, 1) + v * 0.3; };
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
function gap(prev, e, start) { // меньше этого времени физически не бывает, ESPN округляет до секунды
  if (e.k === 'reb') return bounce(prev);
  if (e.k === 'foul' && prev.k === 'shot') return 0.25;
  if (prev.k === 'reb' && prev.off) return TIP.has(e.kind) ? 0.55 : e.k === 'shot' ? 1.5 : 1.2;
  const far = { make: 7, dreb: 4.4, steal: 3.4, tip: 4.5, side: 2.6, back: 7 }[start] ?? 3;
  return e.k === 'shot' || e.shooting ? far : Math.min(far, 3);
}
// part: одна четверть. { from, to } – номера её событий, g0 – секунда начала, wait – матч ещё идёт и продолжение неизвестно
export function buildTimeline(game, part = null) {
  const { events } = game, list = part ? events.slice(part.from, part.to) : events, g0 = part?.g0 ?? 0, scenes = [], knots = [[0, g0]];
  let t = 0, g = g0, poss = -1, cur = null, dead = null, prev = null, next = { type: 'jump' };
  const dir = attacks;
  const knot = () => knots.push([t, g]);
  const close = () => { if (cur) { cur.t1 = t; if (t > cur.t0) scenes.push(cur); cur = null; } };
  const pause = (sec, e, why) => { close(); dead ??= { type: 'dead', t0: t, evs: [], why, need: 0, q: (e ?? prev ?? list[0]).q, five0: (prev ?? e ?? list[0]).five }; dead.need = Math.max(dead.need, sec); if (e) { e.t = t; dead.evs.push(e); } };
  // Live: пауза длится столько же, сколько в жизни (по wallclock ESPN), поэтому показ не убегает вперёд данных
  const real = (e) => { const p = list[list.indexOf(e) - 1]; return part?.live && p?.wall && e.wall && p.t !== undefined ? Math.min(300, (e.wall - p.wall) / 1000 - (dead.t0 - p.t) - (e.k === 'ft' ? 3.1 : Math.max(0, e.g - g))) : 0; };
  const resume = (e) => { if (dead) { t = dead.t0 + Math.max(dead.need, real(e)); dead.t1 = t; dead.five = e.five; dead.next = e; scenes.push(dead); knot(); dead = null; } };
  const open = (e, off) => { if (!cur) { cur = { type: 'play', t0: t, off, s: dir(off, e.q), q: e.q, five: e.five, start: next, evs: [] }; } return cur; };
  const follow = (e, w = 0) => events.slice(e.i + 1).find((x) => !['sub', 'timeout', 'misc'].includes(x.k)); // ближайшее игровое событие
  if (part?.from) { dead = { type: 'dead', t0: 0, evs: [], why: 'end', need: 4, q: list[0].q, five0: list[0].five, opening: true }; next = { type: 'back' }; } // четверть открывается расстановкой, а не спорным
  for (const e of list) {
    if (e.k === 'jump') {
      if (cur) { t += Math.max(0.5, e.g - g); g = e.g; knot(); pause(4.5, null, 'out'); } // спорный посреди игры или овертайм
      resume(e); t += 1.5; scenes.push({ type: 'jump', t0: t - 1.5, t1: t + 1.2, q: e.q, five: e.five, evs: [e], ids: [e.p, e.p2] }); e.t = t; t += 1.2; g = e.g; knot();
      const n = follow(e); poss = n ? (n.k === 'foul' ? 1 - n.team : n.team) : 0; next = { type: 'tip' }; prev = e; continue;
    }
    if (e.k === 'sub' || e.k === 'timeout' || e.k === 'misc') {
      if (!dead && cur) { t += Math.max(0, e.g - g); g = e.g; knot(); }
      pause(e.k === 'timeout' ? 9 : e.k === 'sub' ? 6.5 : 3, e, e.k); if (next.type !== 'ftmiss') next = { type: ['make', 'dreb', 'steal', 'tip'].includes(next.type) ? 'back' : next.type }; continue;
    }
    if (e.k === 'end') {
      if (cur) t += Math.max(0, e.g - g); g = e.g; knot(); pause(7, e, 'end'); next = { type: 'back' };
      const n = follow(e); if (n) poss = n.k === 'foul' ? 1 - n.team : n.team; prev = e; continue;
    }
    if (e.k === 'ft') {
      if (e.n === 1 || prev?.k !== 'ft') pause(5.5, null, 'ft');
      if (dead) resume(e);
      const last = e.n === e.of, n = follow(e);
      scenes.push({ type: 'ft', t0: t, t1: t + 4.2, off: e.team, s: dir(e.team, e.q), q: e.q, five: e.five, evs: [e], last, first: e.n === 1 });
      e.t = t + 3.1; t += last ? 3.1 : 4.2; if (last) scenes.at(-1).t1 = t; g = e.g; knot();
      if (last) { poss = e.made ? 1 - e.team : e.team; next = e.made ? { type: 'make', by: e.p, t } : { type: 'ftmiss', e }; if (!e.made && n && n.k !== 'reb') next = { type: 'back' }; const own = !n || ['end', 'jump', 'reb', 'ft'].includes(n.k) ? -1 : n.k === 'foul' ? (n.offensive ? n.team : 1 - n.team) : n.team; if (own >= 0 && own !== poss) { poss = own; next = { type: 'back' }; } }
      prev = e; continue;
    }
    if (e.k === 'reb' && prev?.k === 'ft' && prev.n < prev.of) { e.t = t; continue; } // «командный подбор» между штрафными: формальность
    // живые события
    if (e.k === 'shot' || e.k === 'to') poss = e.team; else if (e.k === 'foul' && (poss < 0 || !cur)) poss = e.offensive ? e.team : 1 - e.team;
    resume(e);
    const s = open(e, e.k === 'reb' ? prev?.team ?? poss : poss);
    if (s.off !== poss && e.k !== 'reb' && !s.evs.length) { s.off = poss; s.s = dir(poss, e.q); }
    const from = s.evs.at(-1);
    t = Math.max(t + Math.max(0, e.g - g), t + (from ? gap(from, e, 'side') : gap(prev ?? e, e, s.start.type === 'ftmiss' && e.k === 'reb' ? '' : s.start.type)));
    if (e.k === 'reb' && from?.k === 'shot') { const k = knots.findLast((x) => x[0] === from.t), late = t - bounce(from); if (late > from.t) { from.t = late; if (k) k[0] = late; } } // промах ближе к подбору
    g = e.g; e.t = t; s.evs.push(e); knot();
    const n = follow(e), and1 = n && n.k === 'foul' && n.g === e.g && e.k === 'shot';
    if (e.k === 'shot' && e.made && !and1) { close(); poss = 1 - e.team; next = { type: 'make', by: e.p, t }; }
    else if (e.k === 'reb') {
      if (!e.p || !game.players.has(e.p)) { t += 0.5; pause(4, null, 'out'); next = { type: 'side' }; poss = e.team; } // мяч ушёл за линию
      else if (!e.off) { close(); poss = e.team; next = { type: 'dreb', pid: e.p }; }
    } else if (e.k === 'to') {
      poss = 1 - e.team;
      if (e.live && e.p2) { close(); next = { type: 'steal', pid: e.p2 }; } else { t += 0.6; pause(4.5, null, 'out'); next = { type: 'back' }; }
    } else if (e.k === 'foul') { t += 0.4; pause(4.5, null, 'foul'); next = { type: 'side' }; }
    prev = e;
  }
  if (part?.wait && !dead) { close(); dead = { type: 'dead', t0: t, evs: [], why: 'wait', need: 0, q: list.at(-1).q, five0: list.at(-1).five }; }
  if (dead) { t = dead.t0 + (part?.wait ? WAIT : 10); dead.t1 = t; dead.five = list.at(-1).five; dead.final = !part || part.over; dead.wait = Boolean(part?.wait); scenes.push(dead); }
  knot();
  return { scenes, knots, T: t };
}
/* Время показа можно раздвинуть, если действие физически не успевает: ESPN округляет часы до секунды.
   Все моменты с t ≥ from уходят на d секунд вперёд, игровые часы в этом месте просто идут чуть медленнее. */
export function stretch(tl, from, d) {
  const mv = (o, k) => { if (o[k] >= from - 1e-6) o[k] += d; }; for (const s of tl.scenes) { mv(s, 't0'); mv(s, 't1'); for (const e of s.evs) mv(e, 't'); }
  for (const k of tl.knots) mv(k, 0); tl.T += d; (tl.added ??= []).push([from, d]);
}
export function freeze(tl) { // запомнить исходные моменты, чтобы повторный расчёт начинался с них
  if (tl.base) { tl.scenes.forEach((s, i) => { [s.t0, s.t1] = tl.base.s[i]; s.evs.forEach((e, k) => { e.t = tl.base.e[i][k]; }); }); tl.knots.forEach((k, i) => { k[0] = tl.base.k[i]; }); tl.T = tl.base.T; }
  else tl.base = { s: tl.scenes.map((s) => [s.t0, s.t1]), e: tl.scenes.map((s) => s.evs.map((e) => e.t)), k: tl.knots.map((k) => k[0]), T: tl.T };
  tl.added = [];
}
// игровая секунда в момент t
export function gameAt(tl, t) {
  const k = tl.knots; let a = 0, b = k.length - 1;
  while (b - a > 1) { const m = (a + b) >> 1; if (k[m][0] <= t) a = m; else b = m; }
  const [t0, g0] = k[a], [t1, g1] = k[b]; return t1 > t0 ? g0 + (g1 - g0) * Math.min(1, Math.max(0, (t - t0) / (t1 - t0))) : g1;
}

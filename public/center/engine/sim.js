// Движок движения. Из сцен шкалы строит «запись трекинга»: 30 кадров в секунду на каждого игрока плюс отрезки мяча и действия.
// Формат намеренно такой же, как у настоящего трекинга: позже запись может дать модель или реальные данные, показ не изменится.
import { COURT } from './data.js';
import { G, R, RIM, jumpTime, ballAt } from './ball.js';
import { eta, topSpeed, pushLimit, BRAKE, LATERAL } from './reach.js';
import { stretch, freeze } from './timeline.js';
import { shotPath, rebound, arrive, contacts, clear } from './flight.js';
import { makeDefense, reaction } from './defense.js';
import { choosePass } from './passing.js';
export const HZ = 30;
const DT = 1 / HZ, { rimX, L, W } = COURT, TAU = Math.PI * 2;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v)), mix = (a, b, u) => a + (b - a) * u, hyp = Math.hypot;
const wrap = (a) => a - TAU * Math.round(a / TAU);
function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

// места в нападении: [от кольца к центру, вбок], метры
const SPOT = { top: [8.1, 0], slotL: [7.6, -3.1], slotR: [7.6, 3.1], wingL: [4.9, -6.1], wingR: [4.9, 6.1], cornL: [0.3, -6.95], cornR: [0.3, 6.95], dunkL: [0.4, -3], dunkR: [0.4, 3], elbL: [4.3, -2.5], elbR: [4.3, 2.5], postL: [1.6, -2.7], postR: [1.6, 2.7] };
const OUTSIDE = ['cornL', 'cornR', 'wingL', 'wingR', 'slotL', 'slotR', 'top'];
const KIND = { // сколько держит мяч перед броском и как туда попадает
  jump: { hold: 0.8, need: 1, style: 'spot' }, pullup: { hold: 3.4, style: 'self' }, stepback: { hold: 4.2, style: 'self' }, fade: { hold: 3, style: 'post' }, turn: { hold: 3, style: 'post' }, hook: { hold: 2.8, style: 'post' },
  floater: { hold: 3.2, style: 'drive' }, layup: { hold: 3, style: 'drive' }, reverse: { hold: 3, style: 'drive' }, dunk: { hold: 2.8, style: 'drive' }, oop: { hold: 0.26, need: 1, style: 'cut' }, ooplay: { hold: 0.2, need: 1, style: 'cut' }, tip: { hold: 0.25, style: 'tip' }, tipdunk: { hold: 0.3, style: 'tip' }, heave: { hold: 2, style: 'self' } };
const RIMKIND = new Set(['layup', 'reverse', 'dunk', 'oop', 'ooplay', 'tip', 'tipdunk']), DUNK = new Set(['dunk', 'oop', 'tipdunk']);
const restRun = (d) => Math.max(Math.sqrt(0.95 * d), d / 4.6), flyRun = (d) => Math.max(Math.sqrt(0.5 * d), d / 5.2); // сколько секунд нужно: до остановки и на ходу

export function simulate(game, tl, { from = 0, to = Infinity } = {}) {
  for (const e of game.events) { delete e.land; delete e.loose; delete e.slow; delete e.pre; } for (const s of tl.scenes) { delete s.inb; delete s.recv; delete s.recvAt; } // повторный расчёт даёт тот же матч
  freeze(tl); let N = Math.ceil(tl.T * 1.25 * HZ) + 2; const ids = [...game.players.keys()], slot = new Map(ids.map((id, i) => [id, i])), P = ids.length;
  let pos = new Int16Array(N * P * 3); // мм, мм, 1e-4 рад
  const track = { game, tl, HZ, N, ids, slot, pos, ball: [], acts: [], jumps: new Map(), cuts: [], plays: [], roles: [], def: [], at: null }; let aim = new Int16Array(N * P * 2); // aim: куда смотрят грудь и глаза, отдельно от таза
  const seat = (id) => { const p = game.players.get(id), k = game.teams[p.team].players.indexOf(p); return { x: (p.team ? 1 : -1) * (3.6 + k * 0.78), y: 9.35, h: -Math.PI / 2 }; };
  const A = new Map(ids.map((id) => { const s = seat(id); return [id, { id, p: game.players.get(id), x: s.x, y: s.y, vx: 0, vy: 0, h: s.h, c: s.h, e: s.h, w: 0, goal: null, appts: [], hist: [], air: 0, slow: 0, sit: true }]; }));
  let t = 0, frame = 0;
  const jump = (pid, apex, h, act) => { const T = jumpTime(h), j = { t0: apex - T / 2, t1: apex + T / 2, h }; let l = track.jumps.get(pid); if (!l) track.jumps.set(pid, l = []); const q = l.at(-1); if (q && q.t1 > j.t0 - 0.12) return null; l.push(j); if (act) track.acts.push({ pid, t0: j.t0, t1: j.t1, h, ...act }); return j; };
  const inAir = (pid) => { const j = track.jumps.get(pid); if (!j) return null; for (let i = j.length - 1; i >= 0 && i > j.length - 4; i--) if (t >= j[i].t0 && t < j[i].t1) return j[i]; return null; };
  const ball = (g) => { const q = track.ball.at(-1); if (q) { if (g.t0 < q.t0 + 0.02) g.t0 = q.t0 + 0.02; q.t1 = g.t0; } if (g.t1 <= g.t0) g.t1 = g.t0 + 0.02; track.ball.push(g); return g; };

  /* ---------- движение одного тела ---------- */
let cur = null; // у кого мяч сейчас
  function move(a, g) {
    const air = inAir(a.id);
    if (air) { const o = a.appts.find((q) => q.must && q.by > t && q.by < air.t1 + 0.1); if (o && a.airT !== air.t0 && o.by - t > 0.06) { const q = o.by - t, ex = (o.x - a.x) / q - a.vx, ey = (o.y - a.y) / q - a.vy, m = hyp(ex, ey), k = m > 1.6 ? 1.6 / m : 1; a.vx += ex * k; a.vy += ey * k; } a.airT = air.t0;
      a.x += a.vx * DT; a.y += a.vy * DT; turn(a, a.faceNow ?? a.h, 3); return; }
    let ax, ay, lim;
    const dx = g.x - a.x, dy = g.y - a.y, d = hyp(dx, dy);
    const vm = topSpeed(a.p.H, cur === a.id);
    if (g.by !== undefined) { // успеть в точку к моменту by
      const q = Math.max(g.by - t, DT * 1.5), vx = g.vx ?? 0, vy = g.vy ?? 0; lim = 9;
      if (q > 0.35 && eta(a, g) > q * 0.88) { // времени в обрез: бежать изо всех сил и вовремя тормозить
        const v1 = hyp(vx, vy), want = Math.min(vm, Math.sqrt(v1 * v1 + 2 * BRAKE * 0.9 * d)); ax = ((dx / (d || 1)) * want - a.vx) / 0.1; ay = ((dy / (d || 1)) * want - a.vy) / 0.1;
      } else { ax = (6 * dx) / (q * q) - (4 * a.vx) / q - (2 * vx) / q; ay = (6 * dy) / (q * q) - (4 * a.vy) / q - (2 * vy) / q; } // времени хватает: самое плавное движение
    } else {
      const rel = d > 0.3 ? Math.abs(wrap(Math.atan2(dy, dx) - a.h)) : 0, top = Math.min(g.v ?? 3, rel < 1 ? 99 : rel < 2.2 ? 4 : 3.5), dead = g.dead ?? 0.22, want = d < dead ? 0 : Math.min(top, Math.sqrt(2 * 3.2 * (d - dead * 0.6)));
      ax = ((dx / (d || 1)) * want - a.vx) / 0.28; ay = ((dy / (d || 1)) * want - a.vy) / 0.28; lim = g.acc ?? 5;
    }
    for (const o of on) if (o !== a) { // не проходить сквозь друг друга; при борьбе за место тела касаются, но не входят одно в другое
      const ox = a.x - o.x, oy = a.y - o.y; if (ox > 0.95 || ox < -0.95 || oy > 0.95 || oy < -0.95) continue; const tch = g.touch === o.id || o.g?.touch === a.id || o.goal?.touch === a.id, R1 = tch ? 0.6 : 0.95, r = hyp(ox, oy); if (r > R1 || r < 1e-4) continue;
      const k = ((R1 - r) / R1) * (g.by !== undefined ? 2.5 : o.g?.by !== undefined ? 24 : 16) * (o.p.team === a.p.team ? 1 : 0.9), side = (ox * a.vy - oy * a.vx) > 0 ? 1 : -1; // обходит сбоку
      ax += (ox / r) * k + (-oy / r) * k * 0.45 * side * -1; ay += (oy / r) * k + (ox / r) * k * 0.45 * side * -1;
    }
    if (S?.type === 'play' && t < S.tr && S.off.includes(a.id) && g.touch === undefined) { // свои не сбиваются в кучу: тот, кто без мяча, уходит с дороги
      const mine = cur === a.id; for (const o of on) if (o !== a && o.p.team === a.p.team && o.goal?.touch === undefined && o.g?.touch === undefined) { const ox = a.x + a.vx * 0.25 - o.x - o.vx * 0.25, oy = a.y + a.vy * 0.25 - o.y - o.vy * 0.25, r = hyp(ox, oy); if (r > 3 || r < 1e-3) continue; const k = (1 - r / 3) * (mine ? 1.5 : g.by !== undefined ? 3 : 7); ax += (ox / r) * k; ay += (oy / r) * k; }
    }
    { // предел тела: разгон слабеет со скоростью, торможение и поворот ограничены трением
      const v = hyp(a.vx, a.vy), ux = v > 0.3 ? a.vx / v : dx / (d || 1), uy = v > 0.3 ? a.vy / v : dy / (d || 1); let f = ax * ux + ay * uy, n = -ax * uy + ay * ux;
      f = clamp(f, -BRAKE * 1.15, pushLimit(v, vm) * 1.08); n = clamp(n, -LATERAL, LATERAL); const m = hyp(f, n); if (m > lim) { f *= lim / m; n *= lim / m; } ax = f * ux - n * uy; ay = f * uy + n * ux;
    }
    a.vx += ax * DT; a.vy += ay * DT;
    const s = hyp(a.vx, a.vy); if (s > vm) { const k = Math.max(vm / s, 1 - 0.2 * DT * 10); a.vx *= k; a.vy *= k; }
    a.x += a.vx * DT; a.y += a.vy * DT;
    const dd = hyp(g.x - a.x, g.y - a.y), need = g.by !== undefined ? dd / Math.max(0.2, g.by - t) : g.v ?? 3; a.run = g.back ? s > 4.2 || !g.near && (a.run ? need > 3.4 && dd > 1.3 : need > 4.2 && dd > 2.4) : s > 2.9;
    const run = a.run, look = bodyYaw(a, g, run);
    a.faceNow = look; turn(a, look, g.lock !== undefined && g.must ? 12 : g.lock !== undefined || S?.catch?.pid === a.id ? 9 : 7);
  }
  function sight(a, g) { // глаза и грудь: у каждого своя скорость поворота
    const c = S?.catch, rec = c && c.pid === a.id && t > c.t0 - 0.35 && t < c.t1 + 0.1, giv = c && c.from === a.id && t > c.t0 - 0.28 && t < c.t0 + 0.15, hb = S?.type === 'play' && cur === a.id, b = S?.ballAt;
    const o = rec ? A.get(c.from) : giv ? A.get(c.pid) : g.look ?? (hb ? S.rim : b), to = g.lock !== undefined && !rec ? g.lock : o && hyp(o.x - a.x, o.y - a.y) > 0.4 ? face(a, o) : a.h;
    const e1 = a.h + clamp(wrap(to - a.h), -1.95, 1.95); a.e = wrap(a.e + clamp(wrap(e1 - a.e), -11 * DT, 11 * DT)); const ch = g.lock !== undefined ? a.h : a.h + clamp(wrap((g.face !== undefined && g.back ? g.face : to) - a.h) * 0.6, -0.7, 0.7); a.c = wrap(a.c + clamp(wrap(ch - a.c), -8 * DT, 8 * DT)); const k = wrap(a.c - a.h); if (Math.abs(k) > 0.8) a.c = wrap(a.h + Math.sign(k) * 0.8);
  }
  function bodyYaw(a, g, run) { // корпус: на бегу по ходу, но к мячу разворачивается, насколько позволяет таз
    const c = S?.catch, rec = c && c.pid === a.id && t > c.t0 - 0.35 && t < c.t1 + 0.12, giv = c && c.from === a.id && t > c.t0 - 0.35 && t < c.t0 + 0.1, mate = rec ? A.get(c.from) : giv ? A.get(c.pid) : null;
    const v = Math.atan2(a.vy, a.vx); if (mate) { const to = face(a, mate); return hyp(a.vx, a.vy) > 3.4 ? wrap(v + clamp(wrap(to - v), -1.25, 1.25)) : to; }
    if (g.lock !== undefined) return g.lock; if (!run) return g.face ?? a.h;
    return wrap(v + (S?.type === 'play' && g.face !== undefined ? clamp(wrap(g.face - v) * 0.35, -0.5, 0.5) : 0));
  }
  function turn(a, to, max) { const e = wrap(to - a.h); if (Math.abs(e) < 0.09 && Math.abs(a.w) < 0.3) { a.w = 0; return; } a.w += clamp(clamp(e * 7, -max, max) - a.w, -45 * DT, 45 * DT); a.h = wrap(a.h + a.w * DT); }

  /* ---------- состояние владения ---------- */
  let on = [], S = null; // S: план текущей сцены
  const dist = (a, b) => hyp(a.x - b.x, a.y - b.y);
  function ballNow() { // где мяч для тех, кто на него реагирует
    const g = track.ball.findLast((q) => q.t0 <= t) ?? track.ball[0]; if (!g) return { x: 0, y: 0 };
    if (g.pid) return A.get(g.pid);
    if (g.toPid ?? g.for) return A.get(g.toPid ?? g.for);
    const q = g.to ?? g.rim; return q ? { x: q[0], y: q[1] } : S?.rim ?? { x: 0, y: 0 };
  }
  const face = (a, b) => Math.atan2(b.y - a.y, b.x - a.x);
  const appt = (pid, o) => { const a = A.get(pid); a.appts.push(o); a.appts.sort((p, q) => p.by - q.by); };

  const pointsAt = (id, q) => { let n = 0; for (const e of game.events) { if (e.t >= q) break; if (e.p === id && e.made) n += e.pts ?? 1; } return n; };
  const defense = makeDefense({ A, rimX, DT, track, rng, points: pointsAt });
  function ballState() { // то, что видно на площадке в этот миг
    const l = track.ball; let i = l.length - 1; while (i > 0 && l[i].t0 > t) i--; const g = l[i], off = S.off; let on = defense.state().on, fly = false, p = null;
    if (g.pid) { p = A.get(g.pid); if (off.includes(g.pid)) on = g.pid; } else if (g.via === 'pass' && off.includes(g.toPid ?? g.for)) { const to = g.toPid ?? g.for; on = to; fly = true; const z = A.get(to), y = A.get(g.pid0 ?? to), u = clamp((t - g.t0) / (g.t1 - g.t0), 0, 1); p = { x: mix(y.x, z.x, u), y: mix(y.y, z.y, u) }; }
    p ??= ballNow(); return { x: p.x, y: p.y, on, fly, shot: t > S.tr };
  }
  function tick() {
    const b = ballNow(); cur = S?.next?.(t) ?? null;
    while (S?.cues?.length && S.cues[0].t <= t) S.cues.shift().f();
    if (S) S.ballAt = b; if (S?.type === 'play') defense.step(t, ballState());
    for (const a of on) {
      while (a.appts.length && a.appts[0].by <= t + DT * 0.5) { const o = a.appts.shift(); if (o.then) a.goal = o.then; }
      for (let k = a.appts.length - 1; k > 0; k--) if (a.appts[k].must && t >= (a.appts[k].vis ?? 0) && a.appts[k].by - t <= eta(a, a.appts[k]) * 1.06 + 0.05) { a.appts.splice(0, k); break; }
      const o = a.appts[0]; let g = null;
      if (o && t >= (o.vis ?? 0) && (o.go !== undefined && t >= o.go || o.by - t <= (eta(a, o) + 0.12) * (o.must ? 1.12 : o.calm ?? 1.25))) g = o;
      if ((!g || a.leak?.due && !g.must) && a.leak && t >= a.leak.from && (!a.leak.due || a.leak.due - t <= eta(a, a.leak) * 1.25 + 0.4)) g = a.leak;
      g ??= S?.def?.includes(a.id) && S.type === 'play' ? defense.goal(a) : a.goal ?? { x: a.x, y: a.y, v: 1 };
      if (S?.type === 'play' && g !== o && g !== a.leak && S.off.includes(a.id) && cur !== a.id && t < S.tr) { // держать дистанцию: открытый игрок сам отходит от своих
        let px = 0, py = 0; for (const c of on) if (c !== a && c.p.team === a.p.team) { const ah = cur === c.id ? 0.6 : 0.2, dx = a.x - c.x - c.vx * ah, dy = a.y - c.y - c.vy * ah, d = hyp(dx, dy); if (d < 4.6 && d > 0.05) { px += (dx / d) * (4.6 - d); py += (dy / d) * (4.6 - d); } }
        const m = hyp(px, py); if (m > 0.5) { const k = Math.min(2.2, m) / m, far = S.s * (S.rim.x - a.x) > 12; if (!far) g = { ...g, x: clamp(mix(g.x, a.x, 0.5) + px * k, -L / 2 + 0.6, L / 2 - 0.6), y: clamp(mix(g.y, a.y, 0.5) + py * k, -7.1, 7.1), v: Math.max(g.v ?? 2, 2.6) }; }
      }
      if (g.live) g = { ...g, ...g.live(a) };
      if (S?.type === 'play' && cur === a.id && !g.lockOut && Math.abs(a.y) < 7.4 && Math.abs(g.y) > 7) g = { ...g, y: Math.sign(g.y) * 7 };
      const tb = t < (S?.t0 ?? 0) + 0.1 ? a.h : face(a, b);
      if (g.face === undefined) g = { ...g, face: g.look ? face(a, g.look) : hyp(b.x - a.x, b.y - a.y) < 0.4 ? face(a, S.rim ?? b) : tb };
      a.g = g;
    }
    for (const a of on) { move(a, a.g); sight(a, a.g); }
    for (const a of on) { a.hist.push({ x: a.x, y: a.y, vx: a.vx, vy: a.vy }); if (a.hist.length > 20) a.hist.shift(); }
    for (const id of walkers) { const a = A.get(id), s = seat(id); if (hyp(a.x - s.x, a.y - s.y) < 0.35) { Object.assign(a, { ...s, vx: 0, vy: 0, sit: true }); walkers.delete(id); } else move(a, { ...s, v: 2, face: a.h, dead: 0.1 }); }
  }
  const walkers = new Set();
  function write() { for (let i = 0; i < P; i++) { const a = A.get(ids[i]), k = (frame * P + i) * 3; pos[k] = Math.round(clamp(a.x, -32, 32) * 1000); pos[k + 1] = Math.round(a.y * 1000); pos[k + 2] = Math.round(wrap(a.h) * 1e4); const q = (frame * P + i) * 2, o = on.includes(a); aim[q] = Math.round(wrap(o ? a.c : a.h) * 1e4); aim[q + 1] = Math.round(wrap(o ? a.e : a.h) * 1e4); } }
  const run = (end) => { while (frame / HZ < end && frame < N - 1) { t = frame / HZ; tick(); write(); frame++; } t = end; };
  const lineup = (five) => { on = five.flat().map((id) => A.get(id)); for (const a of on) { a.sit = false; a.leak = null; } };

  /* ---------- план розыгрыша ---------- */
  const handle = (id) => { const p = game.players.get(id); return (Number(p.box.AST) || 0) * 1.0 + (p.pos === 'G' ? 4 : 0) - (p.H - 1.95) * 10; };
  function matchups(off, def, near = 0) { // near: в быстром переходе важнее, кто рядом
    let best = null; const go = (i, used, cost, l) => { if (best && cost >= best.c) return; if (i === 5) { best = { c: cost, l }; return; } for (let j = 0; j < 5; j++) if (!(used >> j & 1)) go(i + 1, used | 1 << j, cost + Math.abs(game.players.get(off[i]).H - game.players.get(def[j]).H) ** 1.5 * 10 + Math.abs(handle(off[i]) - handle(def[j])) * 0.1 + (near ? dist(A.get(off[i]), A.get(def[j])) * near : 0), [...l, def[j]]); };
    go(0, 0, 0, []); return new Map(best.l.map((d, i) => [d, off[i]]));
  }
  function play(s, n) {
    const rnd = rng(n * 7919 + 13), pick = (l) => l[Math.floor(rnd() * l.length)], off = s.five[s.off], def = s.five[1 - s.off], dir = s.s, rim = { x: dir * rimX, y: 0 };
    const at = (d, w) => ({ x: dir * (rimX - d), y: dir * w }), man = matchups(off, def, ['dreb', 'steal'].includes(s.start.type) ? 0.22 : 0), rank = [...off].sort((a, b) => handle(b) - handle(a)), bigs = [...off].sort((a, b) => game.players.get(b).H - game.players.get(a).H);
    lineup(s.five);
    S = { type: 'play', t0: s.t0, s: dir, rim, def, off, man, tr: Infinity, cues: [], drv: null, helper: null, fast: false, touches: [] };
    const here = S; defense.begin(S, n * 104729 + 71); const cue = (q, f) => { S.cues.push({ t: q, f }); S.cues.sort((a, b) => a.t - b.t); };
    S.next = (q) => { let p = null; for (const c of here.touches) if (c.t0 - (c.fl ?? 0) <= q) p = c.pid; return p ?? here.touches[0]?.pid; };
    for (const a of on) { a.appts = []; a.goal = null; }
    const rec = { t0: s.t0, t1: s.t1, off: s.off, s: dir, evs: s.evs, n }; track.plays.push(rec);
    const loc = (e, kind) => { // точка события ESPN в метрах площадки
      let { d, w } = e.pos ?? { d: 6, w: 0 }; d = clamp(d, -1.2, 26); w = clamp(w, -7.25, 7.25); if (RIMKIND.has(kind) && Math.abs(w) < 1.25) d = Math.max(d, 0.15); const r = hyp(d, w);
      if (e.pts === 3 && e.k === 'shot') { if (d < 2.9) w = Math.sign(w || 1) * Math.max(Math.abs(w), 6.95); else if (r < 7.42) { d *= 7.42 / r; w *= 7.42 / r; } }
      if (RIMKIND.has(kind)) { const need = DUNK.has(kind) ? 0.62 : 1.05; if (r < need) { const sg = w || (rnd() - 0.5); const k = Math.atan2(sg * 0.9, Math.max(0.5, d + 0.5)); d = Math.cos(k) * need; w = Math.sin(k) * need; } }
      return [d, w];
    };

    /* старт: откуда мяч */
    { const r = s.evs[0], g = track.ball.at(-1); if (r?.k === 'reb' && s.start.type === 'ftmiss' && A.has(r.p) && g.pid && g.pid !== r.p) ball({ k: 'fly', via: 'loose', t0: Math.max(s.t0 - 0.05, g.t0 + 0.05, r.t - 1), t1: r.t, toPid: r.p }); if (r?.k === 'reb' && s.start.type === 'ftmiss' && A.has(r.p) && !evsHold(r)) ball({ k: 'hold', pid: r.p, t0: r.t, t1: 0, pose: 'chest' }); }
    function evsHold(r) { const g = track.ball.at(-1); return g.pid === r.p; }
    const evs0 = s.evs.find((e) => e.k !== 'reb'), st = s.start.type === 'ftmiss' && s.evs[0]?.k !== 'reb' ? { type: 'side' } : s.start, D0 = (s.evs[0]?.t ?? s.t1) - s.t0; let holder, ready, where;
    const h0 = rank[0], space = (list) => list; void space;
    if (st.type === 'make' && evs0?.k === 'foul' && D0 < 4.5) { // фол до ввода мяча: мяч так и остался под кольцом
      here.touches.push({ pid: h0, t0: s.t0 }); cue(s.t0, () => { off.forEach((id, i) => { A.get(id).goal = { ...at(20 - i * 2, (i - 2) * 2.4), v: 2.6 }; }); }); foulAct(evs0); run(s.t1); rec.t1 = s.t1; return;
    }
    if (st.type === 'make') {
      const w = rnd() < 0.5 ? 1.6 : -1.6, take = at(26, w * 0.5), fin1 = evs0?.p, can = off.filter((x) => x !== h0 && x !== fin1); // мяч поднимает тот, кто ближе
      const ib = can.sort((a, b) => eta(A.get(a), take) - eta(A.get(b), take))[0], got = s.t0 + Math.max(0.8, eta(A.get(ib), take) * 1.05 + 0.1), lag = Math.max(clamp(D0 * 0.3, 1.5, 2.3), got - s.t0 + 0.75);
      appt(ib, { ...take, by: got, go: s.t0, lock: face(A.get(ib), at(25.4, 0)) }); appt(ib, { ...at(27.55, w), by: s.t0 + lag - 0.2, lock: dir > 0 ? 0 : Math.PI });
      ball({ k: 'fly', via: 'loose', t0: got - 0.34, t1: got, toPid: ib }); ball({ k: 'hold', pid: ib, t0: got, t1: 0, pose: 'chest' });
      where = [22.6, w * 1.9]; holder = h0; ready = Math.max(s.t0 + lag + 0.4, s.t0 + eta(A.get(h0), at(...where)) + 0.15); appt(h0, { ...at(...where), by: ready, go: s.t0 + lag * 0.3, vx: dir * 1.2 }); pass(ib, h0, ready - 0.42, ready);
    } else if (st.type === 'dreb' || st.type === 'steal') {
      holder = st.pid; const a = A.get(holder); where = [dir * (rim.x - a.x), dir * a.y]; ready = s.t0; if (track.ball.at(-1).pid !== holder) ball({ k: 'hold', pid: holder, t0: s.t0, t1: 0, pose: 'chest' });
    } else if (st.type === 'ftmiss') { holder = null; ready = s.t0; }
    else if (st.type === 'tip') { holder = h0; where = [17.5, 2]; ready = s.t0 + 0.05; }
    else { // ввод из-за боковой, расстановка сделана в паузе
      const ib = s.inb ?? bigs[1], lag = clamp(D0 * 0.25, 0.5, 1.2); const r = s.recv ?? h0; where = s.recvAt ?? [10, 0]; holder = r; ready = s.t0 + lag + 0.48; appt(r, { ...at(...where), by: ready, go: s.t0 }); pass(ib, r, s.t0 + lag, ready);
    }
    S.fast = D0 < 7.5 || st.type === 'steal';

    /* фон: кто где стоит */
    const spots = new Map();
    function arrange(fixed, q) { // свободные игроки занимают свободные места подальше друг от друга
      const taken = fixed.map(([, sp]) => sp), free = off.filter((x) => !fixed.some(([id]) => id === x)), big = bigs.find((x) => free.includes(x) && game.players.get(x).H > 2.0);
      const room = (c) => Math.min(...taken.map((o) => hyp(c[0] - o[0], c[1] - o[1])), 9);
      for (const id of free.sort((x) => (x === big ? -1 : 0))) {
        const a = A.get(id), d = dir * (rim.x - a.x), w = dir * a.y, names = id === big && rnd() < 0.72 ? ['dunkL', 'dunkR', 'elbL', 'elbR'] : OUTSIDE;
        const c = names.map((k) => SPOT[k]).filter((c2) => room(c2) > 3.1).sort((p1, p2) => hyp(p1[0] - d, p1[1] - w) * 0.5 - room(p1) * 1.1 - (hyp(p2[0] - d, p2[1] - w) * 0.5 - room(p2) * 1.1))[0] ?? SPOT[pick(OUTSIDE)];
        taken.push(c); spot(id, c, q);
      }
    }
    function spot(id, c, q = s.t0, v) { const j = [c[0] + (rnd() - 0.5) * 0.7, clamp(c[1] + (rnd() - 0.5) * 0.5, -7.1, 7.1)]; spots.set(id, j); cue(q, () => { const a = A.get(id), o = at(...j), gap = hyp(a.x - o.x, a.y - o.y); a.goal = { ...o, v: v ?? clamp(gap / (here.fast ? 2.4 : 3.6), 1.6, here.fast ? 7.4 : 5.2) }; }); }
    function pass(p, q, t0, t1, o = {}) {
      const g = ball({ k: 'fly', via: 'pass', t0, t1, pid0: p, toPid: q, ...o }), h = ball({ k: 'hold', pid: q, t0: t1, t1: 0, pose: 'chest', ...o.hold }), ap = { k: 'pass', pid: p, t0: t0 - 0.28, t1: t0 + 0.25, to: q }, ac = { k: 'catch', pid: q, t0, t1: t1 + 0.1 }, c = { from: p, pid: q, t0, t1 }; track.acts.push(ap, ac);
      cue(t0 - 0.45, () => { here.catch = c; });
      cue(t0 - 0.3, () => { // скорость передачи человеческая: далеко стоит, значит летит дольше
        const a = A.get(p), z = A.get(q), lead = Math.min(0.9, g.t1 - t), d = hyp(z.x + z.vx * lead - a.x - a.vx * 0.3, z.y + z.vy * lead - a.y - a.vy * 0.3), T = clamp(d / 12, 0.22, 1.7); let lack = T - (g.t1 - g.t0); if (lack <= 0.02) return;
        const i = track.ball.indexOf(g), pv = track.ball[i - 1], nx = track.ball[i + 1], room = nx.t1 > nx.t0 ? nx.t1 - nx.t0 - 0.3 : lack, late = clamp(lack, 0, Math.max(0, room)); g.t1 += late; nx.t0 = g.t1; if (nx.t1 && nx.t1 < nx.t0 + 0.02) nx.t1 = nx.t0 + 0.02; lack -= late;
        const early = clamp(lack, 0, Math.min(0.1, pv ? pv.t1 - pv.t0 - 0.3 : 0)); if (early > 0) { g.t0 -= early; pv.t1 = g.t0; } ap.t0 = g.t0 - 0.28; ap.t1 = g.t0 + 0.25; ac.t0 = g.t0; ac.t1 = g.t1 + 0.1; c.t0 = g.t0; c.t1 = g.t1;
      });
      let waits = 0; const decide = () => { // как отдать: прямо, вынеся мяч вбок, с пола или навесом. Решение по тому, где соперники сейчас
        const i = track.ball.indexOf(g), pv = track.ball[i - 1], nx = track.ball[i + 1], a = A.get(p), z = A.get(q), w = Math.max(0, g.t0 - t), T = g.t1 - g.t0; if (i < 0 || !nx || nx.pid !== q || !pv) return;
        const ap2 = z.appts.find((x) => Math.abs(x.by - g.t1) < 0.3), e2 = ap2 ?? { x: z.x + z.vx * (w + T), y: z.y + z.vy * (w + T) }, x0 = a.x + a.vx * w, y0 = a.y + a.vy * w, k = Math.atan2(e2.y - y0, e2.x - x0), f = [x0 + Math.cos(k) * 0.3, y0 + Math.sin(k) * 0.3, 0.72 * a.p.H], h = [e2.x - Math.cos(k) * 0.34, e2.y - Math.sin(k) * 0.34, 0.66 * z.p.H];
        const D = def.map((id) => A.get(id)).map((x) => ({ x: x.x + x.vx * w, y: x.y + x.vy * w, vx: x.vx * 0.8, vy: x.vy * 0.8, H: x.p.H })), extra = nx.t1 > nx.t0 ? clamp(nx.t1 - nx.t0 - 0.4, 0, 0.6) : 0, c2 = choosePass(f, h, D, T, extra), add = c2.legs.reduce((u, l) => u + l.T, 0) - T;
        if (c2.room < 0.36 && waits < 3 && extra > 0.2 && pv.k === 'hold') { waits++; const u = 0.14; g.t0 += u; g.t1 += u; pv.t1 = g.t0; nx.t0 = g.t1; ap.t0 += u; ap.t1 += u; ac.t0 += u; ac.t1 += u; c.t0 += u; c.t1 += u; cue(t + u, decide); return; } // линия закрыта: придержал мяч
        if (pv.k === 'hold' && c2.s) pv.tail = [c2.n[0] * c2.s, c2.n[1] * c2.s]; if (c2.e) nx.head = [c2.n[0] * c2.e, c2.n[1] * c2.e];
        if (add > 0.01) { g.t1 += add; nx.t0 = g.t1; ac.t1 = g.t1 + 0.1; c.t1 = g.t1; } if (c2.bounce) { const end = g.t1; g.to = c2.legs[0].to; g.t1 = g.t0 + c2.legs[0].T; delete g.toPid; g.for = q; track.ball.splice(i + 1, 0, { k: 'fly', via: 'pass', leg: 2, t0: g.t1, t1: end, toPid: q, pid0: p }); }
      }; cue(t0 - 0.2, decide);
    }
    function dribbleSeg(pid, t0, t1, low = 0) { if (t1 - t0 < 0.35) return; const k = Math.max(1, Math.round((t1 - t0) / 0.56)), hands = []; let h = rnd() < 0.75 ? 1 : -1; for (let i = 0; i <= k; i++) { if (rnd() < (low ? 0.3 : 0.1)) h = -h; hands.push(h); } hands.length = k; ball({ k: 'drib', pid, t0, t1, hands, low }); }

    /* разбор событий сцены по кускам */
    let cur = s.t0; const evs = s.evs;
    for (let i = 0; i < evs.length; i++) {
      const e = evs[i]; if (e.k === 'reb') continue; // подбор разбирается вместе с броском
      const nx = evs[i + 1]; if (e.k === 'foul' && evs[i - 1]?.k === 'shot') { foulAct(e); continue; }
      if (e.k === 'foul' && evs[i - 1]?.k === 'reb' && e.t - evs[i - 1].t < 0.9) { foulAct(e); continue; }
      const first = i === 0; if (!first) { const r = evs[i - 1].k === 'shot' && evs[i - 1].loose ? evs[i - 1].loose : evs[i - 1]; for (let z = -1; z !== r.t;) { z = r.t; run(z); } holder = r.p; ready = r.t; where = spotOf(holder); here.touches.push({ pid: holder, t0: ready }); }
      if (holder === null) { const r = evs.find((x) => x.k === 'reb'); holder = r?.p ?? h0; where = [2, 0]; }
      finish(e, nx, first); cur = e.t; lookAhead(e, i);
    }
    void 0;
    if (!evs.some((x) => x.k !== 'reb') && st.type !== 'ftmiss') { here.touches.push({ pid: holder ?? h0, t0: ready }); { const r = evs.find((x) => x.k === 'reb' && A.has(x.p) && x.p !== (holder ?? h0)); dribbleSeg(holder ?? h0, ready + 0.3, r ? r.t - 0.5 : s.t1); if (r) { ball({ k: 'fly', via: 'loose', t0: Math.max(track.ball.at(-1).t0 + 0.1, r.t - 0.5), t1: r.t, toPid: r.p }); ball({ k: 'hold', pid: r.p, t0: r.t, t1: 0, pose: 'chest' }); } } arrange([[holder ?? h0, [9, 0]]], ready); appt(holder ?? h0, { ...at(9.5, 0), by: Math.max(s.t1 - 0.2, ready + 3) }); }
    void cur;

    function spotOf(id) { const a = A.get(id); return [dir * (rim.x - a.x), dir * a.y]; }
    // следующее владение известно заранее: если его завершает игрок, которому иначе не успеть, он убегает в отрыв сразу, как ему позволяет эпизод
    function lookAhead(e, i) {
      const nx = tl.scenes[n + 1], n1 = nx?.type === 'play' ? nx.evs[0] : null; if (i !== evs.length - 1 && evs[i + 1]?.k !== 'reb' || !n1 || !['dreb', 'steal'].includes(nx.start.type) || !(n1.k === 'shot' && n1.pos)) return;
      const d2 = nx.s, go = e.k === 'shot' ? Math.max(e.t - 0.25, (rec.shot?.tr ?? e.t) + 0.3) : e.t + 0.12; for (const [id, lag] of [[n1.p, 0.5], [n1.p2, 1.2]]) {
        if (!id || id === nx.start.pid || id === e.blk || !def.includes(id)) continue; const P2 = { x: d2 * (rimX - clamp(n1.pos.d, 0, 9)), y: d2 * clamp(n1.pos.w, -6.9, 6.9) };
        cue(go, () => { const a = A.get(id), slack = n1.t - lag - 0.6 - t - eta(a, P2); if (slack < 1.2) a.leak = { ...P2, x: id === n1.p ? P2.x : P2.x * 0.55, v: 7.6, acc: 7, dead: 0.6, from: t + Math.max(0, slack * 0.5) }; });
      }
    }
    function foulAct(e) { if (e.p && game.players.has(e.p)) track.acts.push({ k: 'foul', pid: e.p, t0: e.t - 0.25, t1: e.t + 0.35 }); rec.whistle = e.t; }

    function finish(e, nx, first) {
      const shot = e.k === 'shot', ftm = e.k === 'foul' ? game.events.slice(e.i + 1, e.i + 9).find((x) => x.k === 'ft' && x.g === e.g) : null, victim = e.k === 'foul' ? (ftm?.p && off.includes(ftm.p) ? ftm.p : e.t - ready < 3 && off.includes(holder) ? holder : pick(rank.slice(0, 3))) : null;
      const kind = shot ? e.kind : e.k === 'foul' && e.shooting ? 'layup' : e.k === 'foul' ? 'pullup' : 'pullup';
      const fin = shot || e.k === 'to' ? (off.includes(e.p) ? e.p : rank[0]) : victim, K = { ...KIND[kind] }, L0 = loc(e, kind), R0 = hyp(...L0);
      const jumper = ['jump', 'pullup', 'stepback', 'fade', 'turn', 'floater', 'hook', 'heave'].includes(kind);
      // момент выпуска мяча
      const H = game.players.get(fin).H, dunk = DUNK.has(kind);
      let fl = 0, tr = e.t, path = null; const hand0 = rnd() < 0.86 ? 1 : -1, blk0 = Boolean(e.blk && def.includes(e.blk));
      const jh0 = dunk ? 0.78 + clamp(2.03 - H, -0.1, 0.16) : RIMKIND.has(kind) ? 0.52 : kind === 'hook' ? 0.28 : kind === 'floater' ? 0.34 : kind === 'heave' ? 0.2 : R0 > 7 ? 0.27 : 0.4;
      if (shot && !dunk && !blk0) { // точка выпуска мяча при этом броске → дуга, которая чисто проходит над дужкой и не режет щит
        const ang = kind === 'floater' || kind === 'hook' ? 1.02 : RIMKIND.has(kind) ? 1.15 : clamp(0.95 - R0 * 0.008, 0.8, 0.95), rel0 = () => { const q = at(...L0), h = Math.atan2(rim.y - q.y, rim.x - q.x), [f, sd, z] = RIMKIND.has(kind) ? [0.42, 0.2, 1.27] : kind === 'hook' ? [0.1, 0.42, 1.26] : [0.36, 0.1, 1.25]; return [q.x + Math.cos(h) * f + Math.sin(h) * sd * hand0, q.y + Math.sin(h) * f - Math.cos(h) * sd * hand0, z * H + jh0]; };
        for (let k = 0; k < 5 && !path; k++) { path = shotPath(rel0(), dir, e.made, ang, rnd, /Bank/.test(e.type) || RIMKIND.has(kind) && Math.abs(L0[1]) > 0.7 && rnd() < 0.5); if (!path) { if (!RIMKIND.has(kind) || L0[0] > 0.6) break; L0[0] += 0.3; } }
        path ??= [{ to: [rim.x, rim.y, RIM + (e.made ? 0 : 0.11)], T: clamp(Math.sqrt(Math.max(0.06, (2 * (Math.max(0.3, R0) * Math.tan(ang))) / G)), 0.3, 1.5) }]; fl = path.reduce((q, l) => q + l.T, 0); tr = e.t - fl;
      }
      if (e.k === 'foul' && e.shooting) tr = e.t + 0.12;
      if (e.k === 'foul' && tr - ready < 1.1) { foulAct(e); here.touches.push({ pid: holder, t0: ready }); if (track.ball.at(-1).pid !== holder) ball({ k: 'hold', pid: holder, t0: Math.max(ready, track.ball.at(-1).t0 + 0.3), t1: 0 }); if (e.p && def.includes(e.p)) cue(e.t - 0.5, () => { const h = A.get(holder); A.get(e.p).goal = { x: h.x, y: h.y, v: 4 }; }); return; }
      /* Достижимость: сколько секунд нужно на самом деле. Не хватает, значит, раздвигаем время показа, а не телепортируем и не бросаем с другого места */
      if (e.k === 'foul' && !e.pos && off.includes(holder)) { const q = ready > t + 0.05 ? where : spotOf(holder), k = clamp((tr - ready - 0.6) * 3.2 / (hyp(...q) || 1), 0, 0.8); L0[0] = Math.max(q[0] * (1 - k), 2); L0[1] = clamp(q[1] * (1 - k), -6.6, 6.6); } // место фола ESPN не указал: там, куда мяч успел дойти
      const at1 = at(...L0), ang1 = Math.atan2(rim.y - at1.y, rim.x - at1.x), vf1 = kind === 'fade' || kind === 'stepback' ? 0 : kind === 'floater' ? 1.3 : jumper ? 0.25 : 2, goalP = { ...at1, vx: Math.cos(ang1) * vf1, vy: Math.sin(ang1) * vf1 };
      const assistBy = shot && e.p2 && off.includes(e.p2) ? e.p2 : null, me = A.get(fin), late = jumper ? 0.27 : 0.05, hops = holder === fin && !assistBy ? 0 : assistBy && assistBy !== holder ? 2 : 1;
      const land0 = inAir(holder) ? Math.max(0, inAir(holder).t1 - t) + 0.08 : 0, hst = ready > t + 0.05 ? { ...at(...where), vx: 0, vy: 0, p: A.get(holder).p } : A.get(holder);
      let needT = K.style === 'tip' && holder === fin ? Math.max(0.16, ((h1) => (hyp(h1.x - at1.x, h1.y - at1.y) < 0.9 && hyp(hst.x - at1.x, hst.y - at1.y) < 0.9 ? 0 : eta(h1, goalP) * 1.1 + land0 + 0.1))({ ...hst, x: hst.x + (hst.vx ?? 0) * land0, y: hst.y + (hst.vy ?? 0) * land0 })) : hops === 0 ? eta(hst, goalP, { dribbling: true }) * 1.1 + late + land0 + 0.12 : Math.max(eta(me, goalP) * 1.1 + late + 0.1 - (ready - t), hops * 0.35 + (jumper ? 0.55 : 0.3) + land0 + hops * 0.35 + clamp(hyp(hst.x - at1.x, hst.y - at1.y) - 7, 0, 16) / 13);
      if (kind === 'stepback') needT += 0.75; { const lack = needT - (tr - ready); if (lack > 0.02) { stretch(tl, e.t, lack); e.slow = lack; tr += lack; } }
      const avail = tr - ready, tight = avail < needT * 1.22 + 0.15; tr = Math.max(tr, ready + 0.14); if (shot && !dunk && !blk0) fl = Math.max(0.24, e.t - tr);
      /* цепочка касаний */
      const ast = e.k === 'shot' && e.p2 && off.includes(e.p2) ? e.p2 : null; let assisted = Boolean(ast);
      if (assisted && K.hold > 1.7) K.hold = K.style === 'post' ? 1.5 : kind === 'dunk' || e.mode === 'cut' ? 0.7 : 1.35;
      if (e.mode === 'cut') { K.hold = 0.65; K.need = 1; K.style = 'cut'; }
      let chain = [holder];
      if (holder !== fin || (K.need && avail > 2.6)) {
        const passer = ast ?? (K.need || rnd() < 0.55 ? rank.find((x) => x !== fin && x !== holder) : null);
        if (holder !== rank[0] && fin !== rank[0] && ast !== holder && avail > 7) chain.push(rank[0]);
        if (passer && passer !== chain.at(-1) && avail > 3.2) chain.push(passer);
        if (fin !== chain.at(-1)) chain.push(fin); else if (ast) { chain.push(off.find((x) => x !== fin && x !== ast), fin); }
      } else if (avail > 13 && rnd() < 0.7) { const o = rank.find((x) => x !== fin); chain.push(o, fin); }
      if (ast && chain.at(-2) !== ast) chain = [...chain.slice(0, -1).filter((x, k, l) => x !== ast || k === 0 && l.length > 9), ast, fin];
      if (avail > 15 && chain.length < 4 && rnd() < 0.6) { const o = off.find((x) => !chain.includes(x) && game.players.get(x).H < 2.09); if (o) chain.splice(1, 0, o); }
      if (tight) chain = [holder, ...(ast && ast !== holder ? [ast] : []), fin];
      chain = chain.filter((x, k) => x !== chain[k - 1]); if (chain[0] !== holder) chain.unshift(holder);
      const minT = (k, l) => (k === l.length - 1 ? Math.min(K.hold, 0.8) : k === 0 ? 0.35 : 0.7), fly = 0.48;
      while (chain.length > 2 && chain.reduce((q, _, k) => q + minT(k, chain), 0) + fly * (chain.length - 1) > avail) { chain.splice(ast && chain.length > 2 ? 1 : chain.length - 2, 1); chain = chain.filter((x, k) => x !== chain[k - 1]); if (ast && chain.length === 2) break; }
      if (chain.length === 2 && avail < 0.55 && !ast) chain = [holder];
      if (chain.at(-1) !== fin) chain.push(fin);
      const m = chain.length;
      /* места касаний */
      const spotsOf = new Array(m), far = (c, o) => hyp(c[0] - o[0], c[1] - o[1]);
      const post = K.style === 'post', sideW = Math.sign(L0[1] || rnd() - 0.5);
      const startLoc = K.style === 'spot' || K.style === 'tip' ? L0 : K.style === 'cut' ? L0 : post ? [clamp(L0[0] + 1.3, 1, 7), clamp(L0[1] + sideW * 1.1, -6, 6)]
        : K.style === 'self' ? (() => { const k = (R0 + (kind === 'heave' ? 2 : R0 > 6.5 ? 1.1 : 3.4)) / (R0 || 1), w = L0[1] * k * 0.8; return [clamp(L0[0] * k + 0.6, 2, 20), clamp(w, -6.6, 6.6)]; })()
          : assisted ? (() => { const k = (R0 + 2.5) / R0; return [clamp(L0[0] * k + 0.3, 0.6, 9), clamp(L0[1] * k + sideW * 0.3, -6.5, 6.5)]; })() : pick([[7.9, sideW * 1.5], [7.2, sideW * 4], [6.4, sideW * 5.3]]);
      const need = (q0) => (jumper ? 0.22 : 0) + (kind === 'stepback' ? restRun(Math.max(0.5, far(q0, L0) - 1)) + 0.85 : RIMKIND.has(kind) || kind === 'floater' ? flyRun(far(q0, L0)) : restRun(far(q0, L0))) + 0.1;
      if (['self', 'drive', 'post'].includes(K.style) && K.hold > 1) K.hold = Math.max(K.hold, need(startLoc) + 0.35);
      spotsOf[m - 1] = startLoc;
      if (e.k === 'to' && !e.oob) spotsOf[m - 1] = [L0[0] + 1.2, L0[1]];
      for (let k = m - 2; k >= 1; k--) spotsOf[k] = OUTSIDE.map((q) => SPOT[q]).filter((c) => far(c, spotsOf[k + 1]) > 3.6).sort((a, b) => Math.abs(far(a, spotsOf[k + 1]) - 6.3) - Math.abs(far(b, spotsOf[k + 1]) - 6.3))[Math.floor(rnd() * 2)];
      spotsOf[0] = where; const own = where[0] > 11;
      if (own && m > 1 && chain[1] === rank[0] && !K.need && !assisted || own && m > 2 && chain[1] === rank[0]) spotsOf[1] = [Math.max(11.5, where[0] - 4.5), (where[1] > 0 ? -1 : 1) * 2.8];
      /* время касаний */
      const flights = []; for (let k = 1; k < m; k++) flights[k] = clamp(far(spotsOf[k - 1][0] > 11 && spotsOf[k][0] < 11 ? [clamp(spotsOf[k - 1][0] - avail * 1.7, 9, 24), spotsOf[k - 1][1] * 0.6] : spotsOf[k - 1], spotsOf[k]) / 11.5, 0.3, 1.2);
      const totalFl = flights.reduce((a, b) => a + (b ?? 0), 0), min = chain.map((_, k) => minT(k, chain)); let extra = Math.max(0, avail - totalFl - min.reduce((a, b) => a + b, 0));
      const dur = [...min], give = (k, v) => { v = clamp(v, 0, extra); dur[k] += v; extra -= v; };
      const big0 = m > 1 && spotsOf[1][0] > 11; // большой сразу отдаёт первый пас
      if (!big0) give(0, own ? (where[0] - 9) / 3.9 : 0.6); else if (m > 2) { give(0, 0.5); give(1, (where[0] - 9) / 3.9); }
      give(m - 1, K.hold - dur[m - 1]);
      const w = chain.map((_, k) => (k === m - 1 ? (K.need || ast ? 0 : 0.5) : k === 0 && big0 ? 0 : 0.6 + rnd() * 0.5)), ws = w.reduce((a, b) => a + b, 0) || 1, ex = extra; if (ws > 0.01) w.forEach((v, k) => { dur[k] += (ex * v) / ws; }); if (w.every((v) => v === 0)) dur[0] += ex;
      const over = dur.reduce((a, b) => a + b, 0) + totalFl, sc = over > avail && avail > 0 ? avail / over : 1;
      let q = ready; const T = chain.map((pid, k) => { const t0 = k ? q + flights[k] * sc : q, t1 = t0 + dur[k] * sc; q = t1; return { pid, t0, t1, fl: k ? flights[k] * sc : 0, loc: spotsOf[k] }; }); T[m - 1].t1 = tr;
      if (first) here.touches = T; else here.touches.push(...T);
      /* фон для остальных */
      function awayY(n2) { const w = n2?.loc[1] ?? 0; return n2 && n2.loc[0] > 4.5 ? (w > 0 ? -1 : 1) * clamp(4.6 - Math.abs(w), 0.6, 3.4) : clamp(w * 0.4, -2, 2); }
      const keep = new Map(); T.forEach((c, k) => { if (!keep.has(c.pid) || k > 0) keep.set(c.pid, c.loc[0] > 11 ? [8.3, awayY(T[k + 1])] : c.loc); }); const quick = avail < 2.2;
      if (!quick) arrange([...keep], ready);
      for (const [id, c] of keep) if (id !== chain[0]) spot(id, K.style === 'cut' && id === fin ? SPOT[pick(L0[1] < 0 ? ['cornL', 'wingL', 'slotL'] : ['cornR', 'wingR', 'slotR'])] : c, ready);
      /* касания: ведение, точки, передачи */
      T.forEach((c, k) => {
        const last = k === m - 1, len = c.t1 - c.t0, a = A.get(c.pid), from = at(...c.loc);
        if (k && !(tight && last)) appt(c.pid, { ...from, by: c.t0, calm: 1.35, ...(here.fast && first && { go: s.t0 }) });
        const nextC = T[k + 1]; if (k && !tight && !here.fast && c.loc[0] < 10 && c.t0 - ready > 2.2 && rnd() < 0.45) vcut(c.pid, c.t0);
        if (k > 0) pass(T[k - 1].pid, c.pid, T[k - 1].t1, c.t0);
        if (!last) {
          const far0 = c.loc[0] > 11, end = far0 ? (len > 1 ? [clamp(c.loc[0] - (len - 0.5) * 4.3, 8.2, 24), mix(c.loc[1], awayY(nextC), clamp(len / 3, 0, 1))]   : [c.loc[0] - 0.5, c.loc[1]]) : drift(c, len, nextC);
          const walk = far(end, c.loc) > 0.9 || len > 1.1;
          if (walk) { dribbleSeg(c.pid, c.t0 + 0.22, c.t1 - 0.3); if (track.ball.at(-1).k === 'drib') ball({ k: 'hold', pid: c.pid, t0: c.t1 - 0.3, t1: 0, pose: 'out' }); }
          const go = at(...end), to = nextC.loc; appt(c.pid, { ...go, by: c.t1 - 0.12, go: c.t0 + 0.15 + Math.max(0, len - 0.3 - far(end, c.loc) / 3.4) * (far0 ? 0 : 0.55) });
          cue(c.t1 - 0.3, () => { a.goal = { ...go, v: 1.4, look: at(...to) }; });
          // отдал и ушёл: открывается заново
          const again = T.slice(k + 1).some((x) => x.pid === c.pid); if (!again) { const cut = rnd() < 0.34 && !quick, tgt = cut ? SPOT[pick(['cornL', 'cornR', 'dunkL', 'dunkR'])] : relocate(c, nextC); cue(c.t1 + 0.35, () => spot(c.pid, tgt, 0, cut ? 4.8 : 2.6)); }
        } else end(c, len, a);
      });
      if (!quick && !tight) { let q0 = ready + (own ? 3.4 : 0.9), left = avail > 15 ? 2 : 1; while (left && q0 < tr - 3) { const at0 = q0, free = off.filter((x) => spots.has(x) && !T.some((c, k) => c.pid === x && (k === 0 ? c.t0 : c.t0 - 1.5) < at0 + 3.1 && c.t1 + 0.4 > at0)); if (free.length > 1 && rnd() < 0.45) { weave(q0, free); q0 += 3.5; left--; } q0 += 0.8; } }
      if (!first && quick) { /* добивание: остальные борются под кольцом */ }

      function drift(c, len, n2) { // короткое смещение с мячом, чтобы открыть угол передачи
        const r = hyp(...c.loc), k = clamp(len * 1.1, 0.3, 3.2), inside = len > 1.5 && rnd() < 0.45 && ['jump'].includes(kind) ? 1 : 0, tx = inside ? [c.loc[0] * (1 - k / r), c.loc[1] * (1 - k / r)] : [c.loc[0] + (rnd() - 0.4) * 0.8, c.loc[1] - Math.sign(n2.loc[1] - c.loc[1] || 1) * 0.25 * k];
        if (inside && k > 2) cue(c.t1 - 1.2, () => { here.drv = { pid: c.pid, t0: c.t1 - 1.2, t1: c.t1 }; here.helper = null; }); return tx;
      }
      function relocate(c, n2) { return OUTSIDE.map((x) => SPOT[x]).filter((x) => far(x, n2.loc) > 4 && [...spots].every(([id, o]) => id === c.pid || far(o, x) > 3)).sort((x, y) => far(x, c.loc) - far(y, c.loc))[0] ?? c.loc; }
      function weave(q0, free) { // заслон без мяча: высокий встаёт на пути защитника, партнёр выходит из-за него на его место
        const l = free.sort((x, y) => game.players.get(y).H - game.players.get(x).H), x = l[0], y = l.at(-1);
        cue(q0, () => { const cx = spots.get(x), cy = spots.get(y), z = A.get(x), o = A.get(y), d = A.get([...man].find(([, m2]) => m2 === y)[0]), to = at(...cx), k = Math.atan2(to.y - d.y, to.x - d.x), p = { x: d.x + Math.cos(k) * 0.75, y: d.y + Math.sin(k) * 0.75 }, T = Math.max(0.6, eta(z, p) * 1.12 + 0.15); if (T > 3 || hyp(cx[0] - cy[0], cx[1] - cy[1]) > 9.5 || z.appts.length || o.appts.length || t + T + 1.2 > tr) return;
          appt(x, { ...p, by: t + T, touch: d.id, then: { ...p, v: 1, look: o } }); track.acts.push({ k: 'screen', away: true, pid: x, t0: t + T - 0.15, t1: t + T + 0.8 }, { k: 'offscreen', pid: y, t0: t + T, t1: t + T + 1 });
          cue(t + T - 0.1, () => defense.screen({ pid: x, on: y, away: true })); cue(t + T + 0.05, () => spot(y, cx, 0, 5)); cue(t + T + 0.9, () => spot(x, cy, 0, 3.2)); });
      }
      function vcut(pid, t0) { // показал рывок к кольцу и вернулся за мячом, если его плотно держат
        cue(t0 - 1.45, () => { const a = A.get(pid), d = Math.min(...def.map((id) => dist(A.get(id), a))), q = hyp(a.x - rim.x, a.y); if (d > 2.4 || q < 4 || a.appts[0]?.go !== undefined) return; const k = 1.5 / q, back = { x: a.x, y: a.y }; a.goal = { x: mix(a.x, rim.x, k), y: mix(a.y, 0, k), v: 4.4, acc: 6.5, dead: 0.3 }; track.acts.push({ k: 'vcut', pid, t0: t, t1: t + 1.1 }); cue(t + 0.6, () => { a.goal = { ...back, v: 5, acc: 6.5 }; }); });
      }

      /* развязка */
      function end(c, len, a) {
        const P1 = at(...L0), rimAng = Math.atan2(rim.y - P1.y, rim.x - P1.x), ux = Math.cos(rimAng), uy = Math.sin(rimAng), hand = hand0;
        rec.fin = fin;
        // мяч ещё далеко от места атаки: сначала дойти до него
        const gapS = far(c.loc, startLoc), needGo = need(startLoc);
        if (tight) c = { ...c, rush: true, ...(e.k === 'to' && { loc: (() => { const a0 = spotOf(fin), q = far(a0, L0), k = clamp(4.2 / (q || 1), 0, 1); return [mix(L0[0], a0[0], k), mix(L0[1], a0[1], k)]; })() }) };
        else if (gapS > 1.6) {
          const room = len - needGo - 0.3;
          if (room > gapS / 5.2) { const tA = Math.min(tr - needGo - 0.1, c.t0 + 0.2 + gapS / 3.7); appt(fin, { ...at(...startLoc), by: tA, go: c.t0 + 0.1, vx: 0, vy: 0 }); c = { ...c, loc: startLoc, lead: tA }; }
          else c = { ...c, rush: true, ...(e.k === 'to' && { loc: startLoc }) };
        }
        if (e.k === 'to' || !e.shooting && e.k === 'foul') return lose(c, len, a, P1);
        const go = c.t0 + 0.2, moving = len > 1.05 && K.style !== 'spot' && K.style !== 'cut' && K.style !== 'tip', load = jumper ? Math.min(0.62, len * 0.9) : 0.5;
        // заслон для ведущего
        const tGo = c.rush ? Math.max(t, Math.min(c.t0, tight ? ready : c.t0) + 0.02) : Math.max(go, tr - need(c.loc));
        if (moving && len > 2.6 && !c.rush && !post && R0 < 9) {
          const sc = bigs.find((x) => x !== fin); const sgn = Math.sign(L0[1] - c.loc[1] || rnd() - 0.5), q1 = at(c.loc[0] - 0.55, clamp(c.loc[1] + sgn * 1.15, -7, 7)), dfd = [...man].find(([, x]) => x === fin)[0];
          { const z = A.get(sc); z.appts = z.appts.filter((o) => o.by < tGo - 2 || o.by > tGo + 0.6); } appt(sc, { ...q1, by: tGo - 0.25, calm: 1.5, touch: dfd, then: { ...q1, v: 1, look: at(...c.loc) } }); track.acts.push({ k: 'screen', pid: sc, t0: tGo - 0.3, t1: tGo + 0.5 });
          cue(tGo - 0.28, () => defense.screen({ pid: sc, on: fin })); const roll = game.players.get(sc).H > 2.06 || rnd() < 0.5; cue(tGo + 0.5, () => spot(sc, roll ? [1.2, -Math.sign(L0[1] || 1) * 2.1] : [7.9, -sgn * 2.5], 0, 5)); rec.screen = sc;
        }
        if (K.style === 'spot' || K.style === 'tip' || K.style === 'cut' || RIMKIND.has(kind) && !moving && !c.rush) {
          if (K.style !== 'spot' && !(K.style === 'tip' && m === 1)) { a.appts = a.appts.filter((o) => o.by < c.t0 - 0.01); appt(fin, { ...P1, by: tr, vx: ux * (dunk ? 2.2 : 1.8), vy: uy * (dunk ? 2.2 : 1.8), calm: 1.02, lock: undefined, must: true, ...(c.rush && { go: tGo }) }); }
          else { appt(fin, { ...P1, by: K.style === 'tip' ? tr - 0.02 : tr - 0.25, must: true, go: c.rush ? tGo : c.t0, lock: c.rush || c.lead ? undefined : rimAng }); if (len > 1.5) dribbleSeg(fin, c.t0 + 0.2, tr - 0.68, 0.2); }
        } else {
          const tEnd = jumper ? tr - 0.22 : tr, vf = kind === 'fade' ? -0.7 : kind === 'stepback' ? -0.6 : kind === 'floater' ? 1.3 : jumper ? 0.25 : dunk ? 2.6 : 2.2;
          if (c.rush && kind !== 'stepback') appt(fin, { ...P1, by: tEnd, must: true, go: tGo, vx: ux * vf, vy: uy * vf });
          else if (kind === 'stepback') { appt(fin, { x: P1.x + ux, y: P1.y + uy, by: tEnd - 0.8, must: true, go: tGo, vx: ux * 0.8, vy: uy * 0.8 }); appt(fin, { ...P1, by: tEnd, go: tEnd - 0.79, lock: rimAng, vx: 0, vy: 0 }); }
          else { // дуга, а не прямая: обводка защитника
            const mid = at(mix(c.loc[0], L0[0], 0.5) + 0.2, mix(c.loc[1], L0[1], 0.5) + (rnd() < 0.5 ? 1 : -1) * 0.55); if (tEnd - tGo > 1.1 && far(c.loc, L0) > 3) { const k = jumper ? 3.1 : 2.3; appt(fin, { ...mid, by: mix(tGo, tEnd, 0.52), go: tGo, vx: ((P1.x - from().x) / (tEnd - tGo)) * (k / 2.2), vy: ((P1.y - from().y) / (tEnd - tGo)) * (k / 2.2) }); }
            appt(fin, { ...P1, by: tEnd, must: true, go: Math.min(tGo + 0.1, tEnd - 0.5), vx: ux * vf, vy: uy * vf });
          }
          if (len > 1.05) { const stop = tr - (jumper ? 0.66 : 0.52); dribbleSeg(fin, c.t0 + 0.2, stop, 0.5); }
          cue(c.lead ?? c.t0, () => { a.goal = { ...at(...c.loc), v: 1.2, look: rim }; });
          cue(tGo - 0.01, () => { here.drv = { pid: fin, t0: tGo, t1: tr }; here.helper = null; });
          if (!c.rush && tGo - c.t0 > 1.1 && rnd() < 0.6) { const sg = Math.sign(L0[1] - c.loc[1] || 1); cue(tGo - 0.62, () => { if (a.appts[0]?.by < tGo) return; const o = at(c.loc[0] - 0.15, c.loc[1] - sg * 0.5); a.goal = { ...o, v: 3, acc: 7, dead: 0.05, look: rim }; track.acts.push({ k: 'jab', pid: fin, t0: t, t1: t + 0.55 }); }); } // ложный шаг в другую сторону
          cue(tGo + 0.3, () => { // партнёры видят проход: освобождают зону и занимают место за спиной
            const h = A.get(fin), hw = dir * h.y, free = off.filter((id) => id !== fin && id !== chain.at(-1) && spots.has(id) && id !== rec.screen && !A.get(id).appts.length); let fill = false;
            for (const id of free) { const o = spots.get(id), R1 = hyp(...o), same = Math.sign(o[1] || 1) === Math.sign(hw || 1); if (R1 < 5) { if (Math.abs(o[1] - L0[1]) < 3) spot(id, [0.3, -Math.sign(L0[1] || hw || 1) * 3.3], 0, 3.6); } else if (o[0] < 3) { if (same && rnd() < 0.6) spot(id, [clamp(o[0] + 2.2, 0.2, 5), Math.sign(o[1]) * 6.6], 0, 3); } else if (!fill && far(o, c.loc) > 3.5 && far(o, c.loc) < 8 && rnd() < 0.55) { fill = true; spot(id, c.loc, 0, 3.4); } }
          });
        }
        function from() { return at(...c.loc); }
        const aimT = tr - (jumper ? 0.5 : 0.46); cue(aimT, () => { a.appts.forEach((o) => { if (o.by <= tr + 0.01) o.lock = rimAng; }); a.goal = { ...P1, v: 1.2, lock: rimAng }; });
        // мяч в руках на броске
        const prev = track.ball.at(-1), style = dunk ? 'dunk' : kind === 'hook' ? 'hook' : jumper ? 'jump' : 'layup', hs = Math.max(prev.t0 + 0.02, tr - (jumper ? 0.66 : 0.52));
        const hold = prev.k === 'hold' && prev.pid === fin && tr - prev.t0 < 1.05 ? prev : ball({ k: 'hold', pid: fin, t0: hs, t1: tr }); Object.assign(hold, { shot: style, hand, load, rim: [rim.x - ux * 0.06, rim.y - uy * 0.06] });
        // прыжок
        const jh = jh0;
        const jm = jump(fin, tr + (style === 'layup' ? 0 : dunk ? -0.02 : 0.03), jh, { k: 'shot', style, kind, tr, hand, made: e.made, pts: e.pts });
        if (!jm) track.acts.push({ k: 'shot', pid: fin, t0: tr - 0.4, t1: tr + 0.4, h: 0, style, kind, tr, hand, made: e.made });
        here.tr = tr; cue(tr, () => { here.tr = tr; }); S.tr = Infinity; cue(tr - 0.02, () => { S.tr = tr; });
        // защита
        const blk = e.blk && def.includes(e.blk) ? e.blk : null;
        if (blk) { const b2 = { x: P1.x + ux * 0.75 + uy * 0.2, y: P1.y + uy * 0.75 - ux * 0.2 }; appt(blk, { ...b2, by: tr + 0.02, lock: wrap(rimAng + Math.PI), touch: fin, calm: 1.15, vis: Math.max(tGo + 0.15, tr - 1.6) }); jump(blk, tr + 0.1, 0.68, { k: 'block', tb: tr + 0.09 }); }
        cue(tr - 0.34, () => { const near = def.map((id) => A.get(id)).filter((x) => x.id !== blk).sort((x, y) => dist(x, a) - dist(y, a))[0], g = dist(near, a); if (g < 2.6) { if (g < 1.9 && rnd() < 0.75) jump(near.id, tr + 0.1, jumper ? 0.34 : 0.5, { k: 'contest', on: fin }); else track.acts.push({ k: 'hand', pid: near.id, t0: tr - 0.3, t1: tr + 0.5, on: fin }); } });
        if (e.k === 'foul') { foulAct(e); ball({ k: 'fly', via: 'shot', t0: tr, t1: tr + 0.5, to: [rim.x - ux * 0.25, rim.y + 0.2, RIM + 0.06] }); ball({ k: 'drop', t0: tr + 0.5, t1: tr + 2.4, to: [rim.x - ux * 1.5, rim.y - 1.6, R] }); if (e.p && def.includes(e.p)) appt(e.p, { x: P1.x + ux * 0.6 - uy * 0.35, y: P1.y + uy * 0.6 + ux * 0.35, by: tr, touch: fin, calm: 1.1, vis: Math.max(tGo + 0.15, tr - 1.4) }); return; }
        (rec.shots ??= []).push(rec.shot = { pid: fin, tr, te: e.t, from: [P1.x, P1.y], rim: [rim.x, rim.y], made: e.made, pts: e.pts, kind, dist: R0 });
        /* полёт */
        const and1 = e.made, rb = nx?.k === 'reb' ? nx : nx && nx.k !== 'foul' && off.includes(nx.p) ? (e.loose = { k: 'reb', off: true, p: nx.p2 && off.includes(nx.p2) ? nx.p2 : nx.p, t: Math.min(e.t + 1.1, mix(e.t, nx.t, 0.5)) }) : null; // ESPN пропустил подбор: мяч берёт тот, кто продолжил атаку
        if (and1) { if (!dunk) shoot(); ball({ k: 'net', t0: e.t, t1: e.t + 1.2, rim: [rim.x, rim.y] }); if (dunk) track.acts.push({ k: 'hang', pid: fin, t0: tr, t1: tr + 0.35 }); return; }
        function shoot() { let q = tr; const k = fl / path.reduce((z, l) => z + l.T, 0); for (const [i, l] of path.entries()) { const t1 = i === path.length - 1 ? e.t : q + l.T * k; ball({ k: 'fly', via: 'shot', t0: q, t1, to: l.to, pid0: fin, bank: l.bank }); q = t1; } }
        let lastT = e.t, lastP;
        if (blk) { const tb = tr + 0.09; ball({ k: 'fly', via: 'shot', t0: tr, t1: tb, to: [P1.x + ux * 0.55, P1.y + uy * 0.55, 1.3 * H + 0.45] }); lastT = tb; lastP = track.ball.at(-1).to; }
        else { if (dunk) { const k = rnd() * TAU; ball({ k: 'fly', via: 'shot', t0: tr, t1: e.t + 0.06, to: [rim.x + Math.cos(k) * 0.25, rim.y + Math.sin(k) * 0.25, RIM + 0.12], pid0: fin }); lastT = e.t + 0.06; lastP = track.ball.at(-1).to; } else { shoot(); lastP = path.at(-1).to; } }
        let tRb = rb?.t ?? lastT + 1.1; const who = rb?.p && A.has(rb.p) ? rb.p : null;
        cue(tr + 0.25, () => crash(who));
        // куда отскочит: решается в момент броска по тому, где стоит подбирающий
        const f1 = ball({ k: 'fly', via: 'reb', t0: lastT, t1: tRb }), nn = evs[evs.indexOf(e) + 2], tipIn = nn?.k === 'shot' && nn.p === who && KIND[nn.kind]?.style === 'tip' ? at(...loc(nn, nn.kind)) : null; let hr = null;
        if (who) { f1.toPid = who; hr = ball({ k: 'hold', pid: who, t0: tRb, t1: 0, pose: 'high' });
          }
        cue(tr + 0.03, () => {
          if (!blk && !dunk) { const sh = track.ball[track.ball.indexOf(f1) - 1], p = ballAt(track, sh.t0 + 1e-4).p, T = sh.t1 - sh.t0; if (sh.via === 'shot' && !sh.bank && !clear(p, sh.to, T, { till: 0.045 })) { const c = contacts(p, T, dir)[0]; if (c) { sh.to = lastP = c; sh.b = undefined; } } } // рука оказалась не там, где ждали: промах приходит в другую точку дужки
          if (!who) { cue(tRb + 0.02, () => { S.tr = Infinity; }); const sg = Math.sign(A.get(fin).y || 1), sh = track.ball[track.ball.indexOf(f1) - 1], c0 = lastP.length > 2 ? [...lastP] : [...lastP, 1.3 * H + 0.45], vi = blk ? 7 : Math.max(3, arrive(sh.from ?? [A.get(fin).x, A.get(fin).y, 1.25 * H + jh0], c0, sh.t1 - sh.t0)), T = clamp(tRb - lastT, 1.1, 1.6);
            const ends = [[14.6, 1.3], [14.6, -1.3], [14.9, 2.6], [14.9, 4], [14.9, -2.6], [14.9, -4], [11, 8.3 * sg], [9, 8.3 * sg], [11, -8.3 * sg], ...(blk ? [[7, 8.3 * sg], [7, -8.3 * sg], [9, -8.3 * sg]] : [])], from = ballAt(track, sh.t0 + 1e-4).p; let best = null; const probe = (c, v) => { for (const [x, y] of ends) { const b = rebound(c, v, [dir * x, y, R], T, dir); if (!best || b.cost < best.cost - 0.01) { best = b; best.c = c; } } return best.cost < 0.3; };
            if (!probe(c0, vi) && !blk && !dunk && sh.via === 'shot') contacts(from, sh.t1 - sh.t0, dir).some((c) => probe(c, Math.max(2.5, arrive(from, c, sh.t1 - sh.t0)))); if (best.c !== c0) { sh.to = best.c; sh.b = undefined; } let z = lastT; const segs = best.legs.map((l) => { const g = { k: 'fly', via: 'reb', t0: z, t1: z + l.T, to: l.to }; z += l.T; return g; }); const i = track.ball.indexOf(f1); track.ball.splice(i, 1, ...segs); const nx = track.ball[i + segs.length]; if (nx) { while (segs.length > 1 && segs.at(-1).t0 >= nx.t0) { track.ball.splice(track.ball.indexOf(segs.pop()), 1); } segs.at(-1).t1 = Math.min(segs.at(-1).t1, nx.t0); } else ball({ k: 'drop', t0: z, t1: z + 1.5, to: [segs.at(-1).to[0] + dir * 0.4, segs.at(-1).to[1], R] }); return; }
          const r = A.get(who), dx = r.x - rim.x, dy = r.y - rim.y, d = hyp(dx, dy) || 1, far2 = clamp(blk ? 1.6 : 0.9 + R0 * 0.14 + rnd() * 0.6, 1, 3.2);
          const see = who === fin ? t : tr + reaction(who, false) * DT, late = (d2) => { if (d2 < 0.01) return; stretch(tl, tRb, d2); if (rb === e.loose) rb.t += d2; tRb += d2; f1.t1 = tRb; hr.t0 = tRb; };
          { const sp = tipIn ?? { x: rim.x + (dx / d) * Math.min(d, Math.max(far2, 2.6)), y: rim.y + (dy / d) * Math.min(d, Math.max(far2, 2.6)) }; late(Math.max(0, eta(r, sp) * 1.08 + 0.1 - (tRb - see))); }
          let q = tipIn ?? { x: rim.x + (dx / d) * far2, y: rim.y + (dy / d) * far2 }; if (Math.abs(q.x) > 12.55 && Math.abs(q.y) < 1.15) q = { ...q, x: dir * 12.55 }; q = { x: dir * Math.min(dir * q.x, L / 2 - 0.5), y: clamp(q.y, -W / 2 + 0.6, W / 2 - 0.6) };
          for (let k = 0; k < 12 && eta(r, q) * 1.08 > tRb - see; k++) q = { x: mix(q.x, r.x, 0.14), y: mix(q.y, r.y, 0.14) }; // мяч отскакивает туда, куда игрок успевает
          const in1 = (o) => ({ x: Math.abs(o.x) > 12.45 && Math.abs(o.y) < 1.45 ? Math.sign(o.x) * 12.45 : clamp(o.x, -13.6, 13.6), y: clamp(o.y, -7.1, 7.1) }), out1 = (o) => { const ex = o.x - rim.x, ey = o.y, e = hyp(ex, ey); return e > 0.95 ? o : e < 0.05 ? { x: rim.x - dir * 0.95, y: 0 } : { x: rim.x + ex / e * 0.95, y: ey / e * 0.95 }; }, q1 = tipIn && nn.kind === 'tip' ? q : in1(out1(in1(q))); if (q1.x !== q.x || q1.y !== q.y) { q = q1; // не за щитом и не за линией
            late(Math.max(0, eta(r, q) * 1.08 + 0.1 - (tRb - see))); }
          r.leak = null; const back = Math.atan2(rim.y - q.y, rim.x - q.x), Hr = r.p.H; r.appts = r.appts.filter((o) => o.by > tRb + 0.05);           const sh = track.ball[track.ball.indexOf(f1) - 1], c0 = [...lastP]; if (c0.length < 3) c0.push(1.3 * H + 0.45); const from = ballAt(track, sh.t0 + 1e-4).p, vi = blk ? 7 : Math.max(2.5, arrive(from, c0, sh.t1 - sh.t0));
          const hand = (z) => [q.x + Math.cos(back) * 0.2, q.y + Math.sin(back) * 0.2, z]; let best = null, lo = null, plus = 0, touch = null;
          const probe = (c, v, x) => { const T = tRb - lastT + x, h1 = rebound(c, v, hand(1.08 * Hr + 0.5), T, dir), l1 = tipIn || h1.cost < 0.1 ? null : rebound(c, v, hand(0.72 * Hr), T, dir), b1 = !l1 || h1.cost <= l1.cost + 0.35 ? h1 : l1; if (!best || b1.cost + x * 0.35 < best.cost + plus * 0.35 - 0.02) { best = b1; lo = l1; plus = x; touch = c; } return best.cost < 0.14; };
          [0, 0.1, 0.2, 0.32, 0.45, 0.6, 0.8, 1].some((x) => probe(c0, vi, x));
          if (best.cost > 0.2 && !blk && !dunk && sh.via === 'shot') for (const c of contacts(from, sh.t1 - sh.t0, dir)) if ([0, 0.2, 0.45].some((x) => probe(c, Math.max(2.5, arrive(from, c, sh.t1 - sh.t0)), x))) break;
          if (touch !== c0) { sh.to = touch; sh.b = undefined; } late(plus); // мячу не хватает энергии долететь так быстро: пусть летит дольше
          appt(who, { ...q, by: tRb, go: see, vis: see, lock: back, must: true }); cue(tRb + 0.02, () => { S.tr = Infinity; });
          const floor = best.legs.length > 1 && best.legs[0].to[2] < 1, i = track.ball.indexOf(f1); let z = lastT; const segs = best.legs.map((l, k2) => { const g = { k: 'fly', via: 'reb', t0: z, t1: z + l.T, ...(k2 < best.legs.length - 1 ? { to: l.to } : { toPid: who }) }; z += l.T; return g; }); segs.at(-1).t1 = tRb; track.ball.splice(i, 1, ...segs);
          if (best === lo) hr.pose = 'chest'; else jump(who, tRb + 0.02, 0.5, { k: 'reb' }); void floor;
        });
      }
      function crash(who) {
        for (const id of off) { const a = A.get(id), d = dist(a, rim); if (id === who || id === fin) continue; if (d < 5 && a.p.H > 1.99) a.goal = { ...at(1.9, clamp(dir * a.y, -2.4, 2.4)), v: 3.6, look: rim, dead: 0.5 }; else a.goal = { ...at(8.6 + rnd() * 2, clamp(dir * a.y * 0.7, -5, 5)), v: 2.6, look: rim }; }
        A.get(fin).goal = { ...at(L0[0] + 0.6, L0[1]), v: 1.6, look: rim };
      }
      function lose(c, len, a, P1) {
        const th = e.p2 && def.includes(e.p2) ? e.p2 : null, lost = /Lost/.test(e.type), badp = /Bad Pass/.test(e.type);
        if (len > 0.9) { dribbleSeg(fin, c.t0 + 0.2, tr - (badp ? 0.75 : 0.36)); }
        if (e.oob && !badp && /Step/.test(e.type)) { const edge = Math.abs(P1.y) > 5.5 ? { x: P1.x, y: Math.sign(P1.y) * (W / 2 + 0.1) } : { x: dir * (L / 2 + 0.1), y: P1.y }; appt(fin, { ...edge, by: tr }); rec.whistle = tr; ball({ k: 'hold', pid: fin, t0: tr - 0.2, t1: 0 }); return; }
        if (badp) {
          const rel0 = tr - 0.42, p1 = at(...c.loc); ball({ k: 'hold', pid: fin, t0: rel0 - 0.3, t1: 0, pose: 'out' }); track.acts.push({ k: 'pass', pid: fin, t0: rel0 - 0.28, t1: rel0 + 0.25 });
          appt(fin, { ...p1, by: rel0, go: c.t0 + 0.1, must: true });
          if (th) { const tg = off.filter((x) => x !== fin).map((x) => spots.get(x) ?? [6, 0]).sort((x, y) => far(x, L0) - far(y, L0))[0], k = at(...tg), ip = far(c.loc, L0) < 2.2 ? { x: mix(p1.x, k.x, 0.55), y: mix(p1.y, k.y, 0.55) } : P1; appt(th, { ...ip, by: tr, calm: 1.1, vis: rel0 - 0.5 }); const fb = ball({ k: 'fly', via: 'pass', t0: rel0, t1: tr, pid0: fin, toPid: th }), hb = ball({ k: 'hold', pid: th, t0: tr, t1: 0, pose: 'out' });
            cue(rel0 - 0.3, () => { const z = A.get(th), o = z.appts.find((x) => Math.abs(x.by - tr) < 0.01), f0 = A.get(fin); if (!o) return; let q = { x: o.x, y: o.y }; for (let i = 0; i < 14 && eta(z, q) * 1.08 > tr - t; i++) q = { x: mix(q.x, z.x, 0.15), y: mix(q.y, z.y, 0.15) }; o.x = q.x; o.y = q.y; const d2 = Math.max(0, hyp(q.x - f0.x, q.y - f0.y) / 14 - (tr - rel0)); if (d2 > 0.01) { stretch(tl, tr, d2); tr += d2; o.by = tr; fb.t1 = tr; hb.t0 = tr; if (hb.t1 && hb.t1 < tr + 0.02) hb.t1 = tr + 0.02; } }); /* перехват там, куда защитник успел */ track.acts.push({ k: 'steal', pid: th, t0: tr - 0.35, t1: tr + 0.15 }); }
          else { const o = [clamp(P1.x, -13, 13), Math.sign(P1.y || 1) * (W / 2 + 1), 0.9]; ball({ k: 'fly', via: 'pass', t0: rel0, t1: tr + 0.1, to: o, pid0: fin }); ball({ k: 'drop', t0: tr + 0.1, t1: tr + 2, to: [o[0], o[1] + Math.sign(o[1]), R] }); rec.whistle = tr; }
          return;
        }
        appt(fin, { ...P1, by: tr - 0.25, go: c.t0 + 0.1, must: true }); cue(tr - 1, () => { here.drv = { pid: fin, t0: tr - 1, t1: tr }; here.helper = null; });
        if (th) { const q0 = { x: P1.x + Math.cos(rimAngle()) * 0.72, y: P1.y + Math.sin(rimAngle()) * 0.72 }; appt(th, { ...q0, by: tr - 0.1, touch: fin, calm: 1.1, vis: tr - 1.5 }); ball({ k: 'fly', via: 'loose', t0: tr - 0.34, t1: tr, toPid: th }); ball({ k: 'hold', pid: th, t0: tr, t1: 0, pose: 'low' }); track.acts.push({ k: 'steal', pid: th, t0: tr - 0.6, t1: tr }); }
        else if (e.oob || lost) { const o = [clamp(P1.x + dir, -13.5, 13.5), Math.sign(P1.y || 1) * (W / 2 + 0.9), R]; ball({ k: 'fly', via: 'loose', t0: tr - 0.3, t1: tr + 0.25, to: o }); ball({ k: 'drop', t0: tr + 0.25, t1: tr + 2, to: [o[0], o[1] + Math.sign(o[1]), R] }); rec.whistle = tr; }
        else { ball({ k: 'hold', pid: fin, t0: tr - 0.3, t1: 0, pose: 'chest' }); if (e.k === 'foul') { foulAct(e); if (def.includes(e.p)) { const k = rimAngle(); appt(e.p, { x: P1.x + Math.cos(k) * 0.55, y: P1.y + Math.sin(k) * 0.55, by: tr, touch: fin, calm: 1.1 }); } } rec.whistle = tr; }
        function rimAngle() { return Math.atan2(rim.y - P1.y, rim.x - P1.x); }
      }
    }
    for (let z = -1; z !== s.t1;) { z = s.t1; run(z); } rec.t1 = s.t1;
  }

  /* ---------- паузы, штрафные, спорный ---------- */
  const laneSpots = (s) => { const at = (d, w) => ({ x: s.s * (rimX - d), y: s.s * w }); return { at, off: [[2.0, 2.85], [2.0, -2.85]], def: [[0.95, 2.85], [0.95, -2.85], [3.0, 2.85]], backO: [[9, 2.2], [9, -2.6]], backD: [[8.6, 0.2], [9.6, 4.2]] }; };
  function ftSetup(s, shooter, speed, goalOnly) {
    const q = laneSpots(s), off = s.five[s.off].filter((x) => x !== shooter).sort((a, b) => game.players.get(b).H - game.players.get(a).H), def = [...s.five[1 - s.off]].sort((a, b) => game.players.get(b).H - game.players.get(a).H), rim = { x: s.s * rimX, y: 0 };
    const put = (id, c, look = rim) => { const o = q.at(...c); A.get(id).appts = []; A.get(id).goal = { ...o, v: speed, look, dead: 0.12 }; if (goalOnly === 'warp') warp(id, o, rim); };
    put(shooter, [4.42, 0]); off.forEach((id, i) => put(id, [...q.off, ...q.backO][i])); def.forEach((id, i) => put(id, [...q.def, ...q.backD][i])); return rim;
  }
  const warp = (id, o, look) => { const a = A.get(id); a.x = o.x; a.y = o.y; a.vx = a.vy = a.w = 0; a.h = Math.atan2(look.y - o.y, look.x - o.x); a.hist = []; };
  function scene(s, n) {
    if (s.type === 'play') return play(s, n);
    lineup(s.five);
    if (s.type === 'jump') {
      const [x, y] = s.ids, tx = game.players.get(x).team; S = { type: 'jump', t0: s.t0, cues: [], rim: { x: 0, y: 0 } }; const c = { x: 0, y: 0 };
      on.forEach((a) => { if (a.id === x || a.id === y) { const k = a.p.team === tx ? -1 : 1; if (!s.t0) warp(a.id, { x: 0.52 * k, y: 0 }, c); a.goal = { x: 0.52 * k, y: 0, v: 1, look: c }; } });
      const rest = on.filter((a) => a.id !== x && a.id !== y); rest.forEach((a, i) => { const k = (i / rest.length) * TAU + 0.35, o = { x: Math.cos(k) * 3.1, y: Math.sin(k) * 3.1 }; if (!s.t0) warp(a.id, o, c); a.goal = { ...o, v: 1, look: c }; });
      const nx = tl.scenes[n + 1], h = [...(nx.five[nx.off] ?? nx.five[tx])].filter((id) => id !== x && id !== y).sort((a, b) => handle(b) - handle(a))[0];
      jump(x, s.t0 + 1.55, 0.6, { k: 'tipoff' }); jump(y, s.t0 + 1.55, 0.56, { k: 'tipoff' });
      const z0 = s.t0; ball({ k: 'fly', t0: z0, t1: z0 + 0.45, from: [0, 0, 1.4], to: [0, 0, 1.45] });
      ball({ k: 'fly', t0: z0 + 0.45, t1: z0 + 1.55, to: [0, 0, 3.15] }); ball({ k: 'fly', via: 'pass', t0: z0 + 1.55, t1: s.t1 - 0.1, toPid: h }); ball({ k: 'hold', pid: h, t0: s.t1 - 0.1, t1: 0 }); nx.recv = h;
      return run(s.t1);
    }
    if (s.type === 'ft') {
      const e = s.evs[0], rim = ftSetup(s, e.p, 2.2), t1 = e.t, H = game.players.get(e.p).H, z0 = 1.3 * H, tr = t1 - 0.92, next = s.last && !e.made ? game.events.slice(e.i + 1).find((x) => x.k === 'reb') : null; S = { type: 'ft', t0: s.t0, cues: [], rim }; void z0;
      const nT = tr - 0.75; if (track.ball.at(-1).pid !== e.p) ball({ k: 'hold', pid: e.p, t0: s.t0, t1: 0, pose: 'chest' });
      ball({ k: 'drib', pid: e.p, t0: s.t0 + 0.35, t1: nT, hands: Array(Math.max(1, Math.round((nT - s.t0 - 0.35) / 0.5))).fill(1), low: 0.1 }); ball({ k: 'hold', pid: e.p, t0: nT, t1: tr, shot: 'jump', load: 0.72, hand: 1, ft: true });
      track.acts.push({ k: 'shot', pid: e.p, t0: tr - 0.5, t1: tr + 0.6, h: 0, style: 'jump', kind: 'ft', tr, hand: 1, made: e.made });
      const a = A.get(e.p); a.goal.lock = Math.atan2(rim.y - a.goal.y, rim.x - a.goal.x);
      ball({ k: 'fly', via: 'shot', t0: tr, t1, to: e.made ? [rim.x, rim.y, RIM] : [rim.x - s.s * 0.25, 0.06, RIM + 0.116], pid0: e.p });
      if (e.made) ball({ k: 'net', t0: t1, t1: t1 + 0.9, rim: [rim.x, rim.y] });
      if (!s.last) { ball({ k: 'drop', t0: e.made ? t1 + 0.5 : t1, t1: t1 + 1, to: [rim.x - s.s * 0.9, 0.5, R] }); ball({ k: 'fly', via: 'pass', t0: s.t1 - 0.05, t1: s.t1 + 0.3, toPid: e.p }); ball({ k: 'hold', pid: e.p, t0: s.t1 + 0.3, t1: 0 }); }
      else if (next?.p && A.has(next.p) && next.t - t1 < 2.5) { // промах последнего: борьба
        const f = ball({ k: 'fly', via: 'reb', t0: t1, t1: next.t, toPid: next.p }), fh = ball({ k: 'hold', pid: next.p, t0: next.t, t1: 0, pose: 'high' });
        S.cues.push({ t: t1 - 0.5, f: () => { const r = A.get(next.p), d = hyp(r.x - rim.x, r.y) || 1, rr = Math.max(1.15, d - (next.t - t1 + 0.5) * 2.6), back = Math.atan2(-r.y, rim.x - r.x), q = [rim.x + ((r.x - rim.x) / d) * rr + Math.cos(back) * 0.2, (r.y / d) * rr + Math.sin(back) * 0.2, 1.08 * r.p.H + 0.42], sh = track.ball[track.ball.indexOf(f) - 1], p0 = [rim.x - s.s * 4.1, 0, 1.25 * H + 0.05], fl = sh.t1 - sh.t0; let best = null, plus = 0, c1 = sh.to; const probe = (c, x) => { const b = rebound(c, arrive(p0, c, fl), q, next.t - t1 + x, s.s); if (!best || b.cost + x * 0.35 < best.cost + plus * 0.35 - 0.02) { best = b; plus = x; c1 = c; } return best.cost < 0.14; };
          if (![0, 0.12, 0.25, 0.4, 0.6].some((x) => probe(sh.to, x))) for (const c of contacts(p0, fl, s.s)) if ([0, 0.2, 0.45].some((x) => probe(c, x))) break;
          sh.to = c1; if (plus) stretch(tl, next.t, plus); f.t1 = fh.t0 = next.t; jump(next.p, next.t, 0.42, { k: 'reb' }); let z = t1; track.ball.splice(track.ball.indexOf(f), 1, ...best.legs.map((l, k) => { const g = { k: 'fly', via: 'reb', t0: z, t1: k === best.legs.length - 1 ? next.t : z + l.T, ...(k < best.legs.length - 1 ? { to: l.to } : { toPid: next.p }) }; z += l.T; return g; })); next.land = [s.s * (rim.x - (rim.x + ((r.x - rim.x) / d) * rr)), (s.s * r.y * rr) / d]; r.appts = [{ x: rim.x + ((r.x - rim.x) / d) * rr, y: (r.y / d) * rr, by: next.t, go: t, lock: Math.atan2(-r.y, rim.x - r.x) }]; } });
      } else if (!e.made) ball({ k: 'drop', t0: t1, t1: t1 + 1.5, to: [rim.x - s.s * 2, 1.5, R] });
      const keep = A.get(next?.p); run(s.t1); if (keep?.appts.length) { const o = keep.appts[0]; cont.push([keep.id, o]); } return;
    }
    /* пауза: замены, расстановка к следующей сцене */
    const nx = tl.scenes[n + 1], len = s.t1 - s.t0, rim = { x: 0, y: 0 }; S = { type: 'dead', t0: s.t0, cues: [], rim };
    const before = s.five0.flat(), after = s.five.flat(), outs = before.filter((x) => !after.includes(x)), ins = after.filter((x) => !before.includes(x));
    const breakT = (s.why === 'end' || s.evs.some((e) => e.k === 'timeout' || e.k === 'end')); on = before.map((id) => A.get(id)); on.forEach((a) => { a.appts = []; a.goal = { x: a.x + a.vx * 0.5, y: a.y + a.vy * 0.5, v: 1.2 }; });
    const swap = s.t0 + (breakT ? len * 0.5 : Math.min(1.2, len * 0.2));
    if (breakT) on.forEach((a) => { const q = seat(a.id); a.goal = { x: mix(a.x, q.x, 0.75), y: mix(a.y, 6.6, 0.75), v: 2.2 }; });
    const lastB = track.ball.at(-1);
    run(swap); if (breakT) track.cuts.push(swap);
    for (const id of outs) { walkers.add(id); if (breakT) { Object.assign(A.get(id), { ...seat(id), vx: 0, vy: 0 }); walkers.delete(id); } }
    lineup(s.five);
    if (breakT) { const fives = new Set(after); for (const id of ids) if (!fives.has(id)) Object.assign(A.get(id), { ...seat(id), vx: 0, vy: 0 }); walkers.clear(); }
    if (!nx) { on.forEach((a) => { const q = seat(a.id); a.goal = { x: q.x * 0.6, y: 4, v: 1.5 }; }); if (lastB.k === 'fly' || lastB.k === 'net') ball({ k: 'drop', t0: Math.max(s.t0, lastB.t1), t1: s.t1 }); return run(s.t1); }
    let taker;
    if (nx.type === 'jump') { // овертайм или спорный посреди игры
      const c = { x: 0, y: 0 }, [x, y] = nx.ids, tx = game.players.get(x)?.team; let i = 0; for (const a of on) { const k = (i / 8) * TAU + 0.35, o = a.id === x || a.id === y ? { x: a.p.team === tx ? -0.52 : 0.52, y: 0 } : (i++, { x: Math.cos(k) * 3.1, y: Math.sin(k) * 3.1 }); a.goal = { ...o, v: 3.4, look: c, dead: 0.05 }; if (breakT) warp(a.id, { x: o.x * 1.15, y: o.y * 1.15 }, c); }
      const lp = ballAt(track, s.t0 - 0.01).p, gd = hyp(lp[0], lp[1]), T = clamp(gd / 11, 0.35, 1.7), z = s.t1 - T; if (breakT) { ball({ k: 'drop', t0: s.t0 + 0.1, t1: swap }); ball({ k: 'fly', t0: swap, t1: s.t1, from: [0, 0, 1.4], to: [0, 0, 1.4], still: true }); } else { ball({ k: 'drop', t0: s.t0 + 0.2, t1: z }); ball({ k: 'fly', t0: z, t1: s.t1, to: [0, 0, 1.4] }); } return run(s.t1);
    }
    if (nx.type === 'ft') { ftSetup(nx, nx.evs[0].p, breakT ? 1.5 : 2.9, breakT ? 'warp' : ''); taker = nx.evs[0].p; if (breakT) after.forEach((id) => { const a = A.get(id); a.x += (a.p.team ? 1 : -1) * 1.2; a.y += 1.4; }); }
    else {
      const rnd = rng(n * 31 + 7), dir = nx.s, at = (d, w) => ({ x: dir * (rimX - d), y: dir * w }), off = nx.five[nx.off], def = nx.five[1 - nx.off], rank = [...off].sort((a, b) => handle(b) - handle(a)), man = matchups(off, def);
      const back = nx.start.type !== 'side'; let w = (rnd() < 0.5 ? 1 : -1); const e0 = nx.evs.find((e) => e.k !== 'reb'), D0 = e0 ? e0.t - nx.t0 : 99, set = D0 < 5 && !back && e0.k === 'shot' && e0.pos && off.includes(e0.p); // короткая заготовка: расставиться под неё ещё в паузе
      const recv = set ? e0.p : rank[0], inb = set && off.includes(e0.p2) ? e0.p2 : rank.filter((x) => x !== recv).sort((p, q) => { const o = at(back ? 17 : 7.2, w * 7.95), d = (id) => hyp(A.get(id).x - o.x, A.get(id).y - o.y) * (breakT ? 0 : 1); return d(p) - d(q); })[0]; nx.inb = inb; nx.recv = recv; if (set) w = Math.sign(e0.pos.w || w); nx.recvAt = back ? [13.2, w * 2.4] : set ? [clamp(e0.pos.d + 0.5, 0.5, 12), clamp(e0.pos.w, -6.6, 6.6)] : [8.9, w * 2.6]; taker = inb;
      const place = new Map([[inb, back ? [17, w * 7.95] : [7.2, w * 7.95]], [recv, back ? [14.8, w * 3.6] : set ? [clamp(nx.recvAt[0] + 2, 1, 11), nx.recvAt[1] * 0.6] : [9.3, w * 1]]]), free = [[0.5, -w * 6.9], [5, -w * 5.9], [4.3, w * 2.4], [0.5, w * 6.9], [8, 0]].filter((c) => hyp(c[0] - nx.recvAt[0], c[1] - nx.recvAt[1]) > 2.6); off.filter((x) => !place.has(x)).forEach((x, i) => place.set(x, free[i]));
      const fast = breakT ? 1.5 : clamp(len > 5 ? 2.6 : 3.2, 2, 4.5);
      for (const [id, c] of place) { const o = at(...c); A.get(id).goal = { ...o, v: fast, look: at(4, 0), dead: 0.1 }; if (breakT) warp(id, { x: o.x + 0.9, y: clamp(o.y + 0.8, -7.9, 7.9) }, at(0, 0)); }
      for (const [d, o] of man) { const c = place.get(o), k = o === inb ? 0.4 : 0.24, q = at(c[0] * (1 - k), c[1] * (1 - k)); A.get(d).goal = { ...q, v: fast, look: at(...c), dead: 0.25 }; if (breakT) warp(d, { x: q.x + 0.8, y: q.y + 0.7 }, at(...c)); }
      const b0 = at(...place.get(inb)); A.get(inb).goal.lock = undefined; A.get(inb).goal.look = at(8, 0); void b0;
    }
    if (breakT) for (const id of ins) A.get(id).sit = false; else { const a = A.get(taker), q = s.t1 - 0.9 - t; a.goal.v = clamp(hyp(a.goal.x - a.x, a.goal.y - a.y) / Math.max(0.6, q - 0.7), a.goal.v, 6.6); }
    const tb = Math.max(swap, s.t0 + 0.3), T1 = s.t1 - 0.9, tg = A.get(taker).goal, lp = ballAt(track, s.t0 - 0.01).p, gd = hyp(tg.x - lp[0], tg.y - lp[1]), kk = gd > 5 ? (gd - 5) / gd : 0, dropTo = [mix(lp[0], tg.x, kk), mix(lp[1], tg.y, kk), R], toss = breakT ? 0.45 : clamp(hyp(tg.x - (lastB.k === 'drop' && lastB.to ? lastB.to[0] : dropTo[0]), tg.y - (lastB.k === 'drop' && lastB.to ? lastB.to[1] : dropTo[1])) / 11, 0.35, 1.7); if (lastB.k !== 'drop') ball({ k: 'drop', t0: lastB.k === 'hold' || lastB.k === 'drib' ? s.t0 + 0.25 : Math.min(tb, Math.max(s.t0, lastB.t0 + 0.4)), t1: T1, to: breakT ? undefined : dropTo }); else if (!breakT && !track.whistleKeep) lastB.to ??= dropTo;
    if (breakT) { const g = A.get(taker).goal; ball({ k: 'drop', t0: swap, t1: T1, from: [g.x, g.y * 0.8, 0.4] }); }
    ball({ k: 'fly', via: 'pass', t0: T1 - toss, t1: T1, toPid: taker }); ball({ k: 'hold', pid: taker, t0: T1, t1: 0 });
    run(s.t1);
  }
  let cont = [];
  track.at = (pid, q) => {
    const i = slot.get(pid), f = clamp(q * HZ, 0, N - 2), k = Math.floor(f), u = f - k, a = (k * P + i) * 3, b = a + P * 3, x0 = pos[a], y0 = pos[a + 1], x1 = pos[b], y1 = pos[b + 1];
    const c = Math.max(0, k - 2) * P * 3 + i * 3, d = Math.min(N - 1, k + 3) * P * 3 + i * 3, n = (Math.min(N - 1, k + 3) - Math.max(0, k - 2)) * DT, far = Math.abs(x1 - x0) + Math.abs(y1 - y0) > 700;
    return { x: far ? x0 / 1000 : mix(x0, x1, u) / 1000, y: far ? y0 / 1000 : mix(y0, y1, u) / 1000, h: pos[a + 2] / 1e4 + (far ? 0 : wrap((pos[b + 2] - pos[a + 2]) / 1e4) * u), vx: (pos[d] - pos[c]) / 1000 / n, vy: (pos[d + 1] - pos[c + 1]) / 1000 / n };
  };
  if (tl.scenes[0]?.type !== 'jump') ball({ k: 'fly', t0: 0, t1: 0, from: [0, 0, 1.4], to: [0, 0, 1.4], still: true }); // пауза ещё до вводного мяча: мяч у судьи в центре
  for (const [n, s] of tl.scenes.entries()) { const c0 = cont; cont = []; const keep = c0; if (keep.length && s.type === 'play') { const r = s.evs[0]; if (r?.k === 'reb') r.pre = keep; } scene(s, n); }
  N = Math.ceil(tl.T * HZ) + 2; while (frame < N) { write(); frame++; }
  pos = pos.slice(0, N * P * 3); track.pos = pos; track.N = N; track.aim = aim = aim.slice(0, N * P * 2);
  track.aimAt = (pid, q) => { const i = slot.get(pid), f = clamp(q * HZ, 0, N - 2), k = Math.floor(f), a = (k * P + i) * 2, b = a + P * 2, g = (o) => aim[a + o] / 1e4 + wrap((aim[b + o] - aim[a + o]) / 1e4) * (f - k); return { chest: g(0), eyes: g(1) }; };
  track.ball.at(-1).t1 = tl.T + 1; track.acts.sort((a, b) => a.t0 - b.t0);
  const by = new Map(); for (const a of track.acts) { if (!by.has(a.pid)) by.set(a.pid, []); by.get(a.pid).push(a); } track.actsBy = by;
  for (const l of track.jumps.values()) l.sort((a, b) => a.t0 - b.t0);
  return track;
}

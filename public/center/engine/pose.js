// Поза: из записи движения, шагов, мяча и действий получает положение 16 костей. Руки и ноги тянутся к целям обратной кинематикой.
import * as THREE from '../vendor/three.module.js';
import { BONES, J, REST_H } from './body.js';
import { footAt } from './feet.js';
import { jumpZ, segAt } from './ball.js';
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), clamp = (v, a, b) => Math.min(b, Math.max(a, v)), mix = (a, b, u) => a + (b - a) * u, ss = (a, b, v) => { const u = clamp((v - a) / (b - a), 0, 1); return u * u * (3 - 2 * u); }, wrap = (a) => a - Math.PI * 2 * Math.round(a / (Math.PI * 2));
const bell = (t, a, b, i = 0.15, o = 0.2) => ss(a - i, a, t) * (1 - ss(b, b + o, t));
const UP = V(0, 1, 0);
const frame = (m, dir, fwd) => { const y = dir.clone().normalize(), x = y.clone().cross(fwd); if (x.lengthSq() < 1e-8) x.set(1, 0, 0); x.normalize(); return m.makeBasis(x, y, x.clone().cross(y)); };
// обратные матрицы позы покоя
const REST = BONES.map(([a, b], i) => { const f = [9, 15].includes(i) ? V(0, 1, 0) : V(0, 0, 1), m = new THREE.Matrix4(); return { a, len: a.distanceTo(b), f, inv: frame(m, b.clone().sub(a), f).setPosition(a).clone().invert() }; });
const M1 = new THREE.Matrix4(), S = new THREE.Matrix4();
function setBone(out, i, a, b, fwd, girth, len) { const r = REST[i]; frame(M1, b.clone().sub(a), fwd); S.makeScale(girth, (len ?? a.distanceTo(b)) / r.len, girth); out[i].matrixWorld.copy(M1).multiply(S).setPosition(a).multiply(r.inv); }
function ik(a, t, l1, l2, pole) { // два звена: возвращает средний сустав, цель поджимается к досягаемой
  const d = t.clone().sub(a); let L = d.length(); const mx = (l1 + l2) * 0.997; if (L > mx) { d.multiplyScalar(mx / L); t.copy(a).add(d); L = mx; } L = Math.max(L, Math.abs(l1 - l2) + 0.02); const n = d.clone().normalize(), c = (l1 * l1 + L * L - l2 * l2) / (2 * L), h = Math.sqrt(Math.max(0, l1 * l1 - c * c)), p = pole.clone().addScaledVector(n, -pole.dot(n)); if (p.lengthSq() < 1e-6) p.set(0, 0, 1); return a.clone().addScaledVector(n, c).addScaledVector(p.normalize(), h);
}
const F = [{}, {}];
export const toWorld = (p) => V(p[0], p[2], -p[1]);
export function makePoser(track, feet) {
  return function pose(pid, t, ball, out, sit) {
    const pl = track.game.players.get(pid), H = pl.H, k = H / REST_H, gir = k * clamp(Math.sqrt(pl.kg / (26.2 * H * H)) * 1.06, 0.93, 1.16), a = track.at(pid, t), v = Math.hypot(a.vx, a.vy), hz = jumpZ(track, pid, t);
    const c = Math.cos(a.h), n = Math.sin(a.h), fwd = V(c, 0, -n), right = V(n, 0, c), at = (f, s, u) => V(a.x, 0, -a.y).addScaledVector(fwd, f).addScaledVector(right, s).addScaledVector(UP, u);
    const g = ball.g, B = toWorld(ball.p), mine = (g.k === 'hold' || g.k === 'drib') && g.pid === pid;
    let nextMine = 0; if (!mine) { const i = segAt(track, t + 0.24), z = track.ball[i]; if (z.pid === pid && z.t0 > t) nextMine = z.t0; }
    const acts = []; const l = track.actsBy.get(pid) ?? []; for (let i = lower(l, t - 4); i < l.length && l[i].t0 < t + 0.6; i++) if (l[i].t1 > t - 1) acts.push(l[i]);
    if (sit) return seated(pid, t, at, fwd, right, k, gir, out);
    /* наклоны и присед */
    const b2 = track.at(pid, t + 0.1), b1 = track.at(pid, t - 0.1), acc = V((b2.vx - b1.vx) / 0.2, 0, -(b2.vy - b1.vy) / 0.2); if (acc.length() > 9) acc.setLength(9);
    const accF = acc.dot(fwd), accR = acc.dot(right), vF = (a.vx * c + a.vy * n), play = track.sceneAt(t), def = play?.type === 'play' && pl.team !== play.off, off = play?.type === 'play' && !def;
    const near = Math.hypot(ball.p[0] - a.x, ball.p[1] - a.y), look0 = track.aimAt(pid, t), side = v > 0.6 ? Math.abs(wrap(Math.atan2(a.vy, a.vx) - a.h)) : 0, stance = def && !hz ? (1 - ss(side > 0.95 ? 3.6 : 2.6, side > 0.95 ? 5 : 4.5, v)) * (1 - ss(6, 11, near)) : 0;
    let crouch = 0.022 + 0.035 * ss(1, 5, v) + 0.105 * stance + (off && !mine ? 0.03 : 0) + (mine && g.k === 'drib' ? 0.055 : 0) + clamp(-(a.vx * (acc.x) - a.vy * acc.z), 0, 16) * 0.006 + 0.012 * ss(2, 7, acc.length()); // торможение и смена направления: ниже
    let pitch = clamp(0.05 + 0.016 * v * (vF > 0 ? 1 : -0.3) + accF * 0.062, -0.3, 0.62) + 0.24 * stance + (mine && g.k === 'drib' ? 0.13 : 0), roll = clamp(accR * 0.062, -0.42, 0.42), twist = 0; // тело наклоняется навстречу силе: примерно a/g
    const js = track.jumps.get(pid) ?? []; let air = 0;
    for (const j of js) { if (j.t0 > t + 0.5 || j.t1 < t - 0.5) continue; crouch += (0.06 + 0.11 * j.h) * ss(j.t0 - 0.46, j.t0 - 0.14, t) * (1 - ss(j.t0 - 0.12, j.t0 + 0.02, t)) * 1.5; crouch += (0.06 + 0.1 * j.h) * ss(j.t1 - 0.02, j.t1 + 0.13, t) * (1 - ss(j.t1 + 0.13, j.t1 + 0.5, t)); if (t >= j.t0 && t <= j.t1) air = Math.sin(((t - j.t0) / (j.t1 - j.t0)) * Math.PI); }
    const scr = acts.find((x) => x.k === 'screen' && t > x.t0 - 0.2 && t < x.t1 + 0.2); if (scr) { crouch += 0.05; }
    const shot = acts.find((x) => x.k === 'shot' && t > x.tr - 0.9 && t < x.tr + 1.1);
    if (shot) { const q = bell(t, shot.tr - 0.45, shot.tr + 0.3, 0.25, 0.3); pitch = mix(pitch, shot.style === 'jump' ? (shot.kind === 'fade' || shot.kind === 'stepback' ? -0.16 : 0.0) : shot.style === 'dunk' ? 0.1 : 0.02, q); if (shot.kind === 'ft') crouch += 0.07 * bell(t, shot.tr - 0.42, shot.tr - 0.3, 0.25, 0.25); }
    const cel = track.cheers?.find((x) => x.pid === pid && t > x.t0 && t < x.t1);
    /* ноги */
    const fs = feet.get(pid); footAt(fs[0], t, F[0]); footAt(fs[1], t, F[1]);
    const leg = 0.903 * k * 0.992, bob = F[0].u < 0 && F[1].u < 0 ? 0 : v > 2.6 ? 0.035 * ss(2.6, 5, v) * (F[0].u >= 0 && F[1].u >= 0 ? 1 : -0.2) : 0.008;
    if (crouch > 0.11) crouch = 0.11 + 0.1 * (1 - Math.exp(-(crouch - 0.11) / 0.1)); // приседы от разных причин не складываются без конца
    const lean = clamp(pitch, -0.35, 0.8), hipW = (1.0 * k) - crouch * H + bob * k + hz - 0.012, yawP = twistOf(F, a, n, c, v);
    const fp = fwd.clone().multiplyScalar(Math.cos(yawP)).addScaledVector(right, Math.sin(yawP)), rp = right.clone().multiplyScalar(Math.cos(yawP)).addScaledVector(fwd, -Math.sin(yawP));
    // вес: таз смещается к опорной ноге, а при наклоне уходит в обратную сторону от плеч
    const wt = (f) => (f.air ? 0.5 : f.u < 0 ? 1 : 0.15 + 0.85 * Math.max(1 - ss(0, 0.2, f.u), ss(0.8, 1, f.u))), w0 = wt(F[0]), w1 = wt(F[1]), shift = ((w1 - w0) / (w0 + w1)) * 0.035 * (1 - ss(4, 7, v) * 0.5);
    const pelvis = at((-0.1 * stance - 0.05 * clamp(crouch * 5, 0, 1) - 0.1 * Math.sin(lean) * (1 - stance)) * k, (shift - 0.1 * Math.sin(roll)) * k, 0), foot = [];
    const FL = 0.196 * k, TH = 0.05 * k, TILT = 0.26, off0 = FL * Math.cos(TILT), up0a = TH + FL * Math.sin(TILT); // стопа: лодыжка над полом, носок впереди
    for (const s of [0, 1]) { // стопа вращается вокруг носка: пятка отрывается, носок остаётся на месте
      const f = F[s], dir = V(Math.cos(f.yaw), 0, -Math.sin(f.yaw)), hip = pelvis.clone().addScaledVector(rp, 0.098 * k * (s ? 1 : -1)), fast = Math.min(1, 0.25 + v * 0.13), fwdish = f.out === 'slide' ? 0.35 : f.out === 'back' ? 0.5 : 1, top = 0.95 * fast * fwdish; let e = 0, lift = 0;
      if (f.u < 0) { e = f.left < 0.5 && v > 0.5 ? top * ss(0.45, 1, f.p) : 0; if (f.jump) e = Math.max(e, 0.9 * ss(0.1, 0, f.left)); }
      else if (!f.air) { const q = Math.sin(Math.PI * Math.min(1, f.u ** 0.8)); e = top * (1 - ss(0, 0.55, f.u)) - 0.2 * ss(0.65, 0.9, f.u) * (1 - ss(0.9, 1, f.u)) * ss(1, 3, v) * fwdish; lift = Math.min(0.3, 0.03 + 0.05 * f.len + 0.03 * v) * k * q * (f.out === 'slide' ? 0.55 : 1); }
      foot[s] = { f, dir, hip, e, lift, toe: V(f.x, 0, -f.y).addScaledVector(dir, off0) };
    }
    const ankle = (o, e) => o.toe.clone().addScaledVector(dir0(o), -Math.cos(TILT + e) * FL).setY(TH + Math.sin(TILT + e) * FL + o.lift); function dir0(o) { return o.dir; }
    const hi = clamp(t * track.HZ, 0, fs.hip.length - 2), h0 = Math.floor(hi), room = mix(fs.hip[h0], fs.hip[h0 + 1], hi - h0); let hipY = hz ? hipW : Math.min(hipW, room); if (!hz) for (const o of foot) { if (o.f.air) continue; // таз опускается ровно настолько, чтобы опорная нога достала до пола
      const w = 1; if (o.f.u >= 0) continue; let an = ankle(o, o.e), dh = Math.hypot(an.x - o.hip.x, an.z - o.hip.z), y = an.y + Math.sqrt(Math.max(0, leg * leg - dh * dh)) + 0.03 * k;
      for (let m = 0; m < 10 && y < hipY && o.e < 1; m++) { o.e = Math.min(1, o.e + 0.1); an = ankle(o, o.e); dh = Math.hypot(an.x - o.hip.x, an.z - o.hip.z); y = an.y + Math.sqrt(Math.max(0, leg * leg - dh * dh)) + 0.03 * k; }
      if (y < hipY) hipY = mix(hipY, Math.max(y, 0.6 * k), w); }
    pelvis.y = hipY + 0.03 * k; const tr = V(), knees = [], ank = [];
    for (const s of [0, 1]) {
      const o = foot[s], f = o.f, sg = s ? 1 : -1, hip = pelvis.clone().addScaledVector(rp, 0.098 * k * sg).addScaledVector(UP, -0.03 * k), an = ankle(o, o.e); let toe = null;
      if (f.air) { an.copy(V(f.x, 0.1 * k + hz, -f.y)); const one = shot && (shot.style === 'layup' || shot.style === 'dunk'), e = 0.55 * Math.sin(Math.PI * f.u) + 0.35 * (1 - ss(0, 0.3, f.u)); if (one && (s === 1) === (shot.hand > 0)) { an.y += 0.34 * air * k; an.addScaledVector(fwd, 0.1 * air); } else if (air) { an.y += 0.05 * air * k; an.addScaledVector(fwd, -0.1 * air); } toe = { e }; }
      const pole = o.dir.clone().multiplyScalar(0.8).addScaledVector(fp, 0.6).addScaledVector(rp, sg * (0.16 + stance * 0.4)), kn = ik(hip, an, 0.456 * k, 0.447 * k, pole); knees[s] = kn; ank[s] = an;
      const base = s ? 10 : 4, tp = toe ? an.clone().addScaledVector(o.dir, Math.cos(toe.e + TILT) * FL).addScaledVector(UP, -Math.sin(toe.e + TILT) * FL) : o.toe.clone().setY(TH + o.lift); if (tp.y < TH) tp.y = TH;
      setBone(out, base + 3, hip, kn, pole, gir); setBone(out, base + 4, kn, an, pole, gir); setBone(out, base + 5, an, tp, UP, k);
    }
    /* корпус */
    const aim = shot && t < shot.tr + 0.4 ? 1 : 0; const cy = wrap(look0.chest - a.h); twist = (-yawP * (v > 1.5 ? 0.9 : 0.3) - cy) * (1 - aim); // грудь живёт отдельно от таза
    const up0 = UP.clone().addScaledVector(fwd, Math.sin(lean) * 0.9).addScaledVector(right, roll).normalize(), up1 = UP.clone().addScaledVector(fwd, Math.sin(lean) * 1.15).addScaledVector(right, roll * 1.2).normalize();
    const fc = fwd.clone().multiplyScalar(Math.cos(twist)).addScaledVector(right, Math.sin(twist)), belly = pelvis.clone().addScaledVector(up0, 0.14 * k), chest = belly.clone().addScaledVector(up0, 0.19 * k), neck = chest.clone().addScaledVector(up1, 0.33 * k), breath = Math.sin(t * 2.4 + H * 9) * 0.004 * k; neck.y += breath;
    setBone(out, 0, pelvis, belly, fp, gir); setBone(out, 1, belly, chest, fp.clone().lerp(fc, 0.5), gir); setBone(out, 2, chest, neck, fc, gir);
    const rc = fc.clone().cross(up1).normalize(); // правая сторона груди
    /* голова смотрит на мяч, бросающий на кольцо */
    const look = shot && t < shot.tr + 0.5 ? V(Math.sign(a.x || 1) * 12.72, 3.05, 0).sub(neck) : mine && g.k === 'drib' ? fwd.clone().multiplyScalar(5).addScaledVector(UP, -0.6) : B.clone().sub(neck), gz = wrap(a.h - look0.eyes), toB = wrap(Math.atan2(look.dot(right), look.dot(fwd)) - gz), flat = shot && t < shot.tr + 0.5 ? gz + toB : gz, hy = twist + clamp(wrap(flat - twist), -1.2, 1.2), hp = clamp(Math.atan2(look.y, Math.hypot(look.x, look.z)), -0.5, 0.75) * (Math.abs(toB) < 0.7 ? 1 : 0.15); // взгляд отдельно от груди и таза
    const hf = fwd.clone().multiplyScalar(Math.cos(hy)).addScaledVector(right, Math.sin(hy)), hu = UP.clone().multiplyScalar(Math.cos(hp * 0.8)).addScaledVector(hf, -Math.sin(hp * 0.8)).lerp(up1, 0.3).normalize(), hb = neck.clone().addScaledVector(up1, 0.03 * k); setBone(out, 3, hb, hb.clone().addScaledVector(hu, 0.31 * k), hf, k);
    /* руки */
    const hands = [0, 1].map((s) => {
      const sg = s ? 1 : -1, shd = neck.clone().addScaledVector(up1, -0.065 * k).addScaledVector(rc, 0.2 * k * sg), pt = (f, r, u) => shd.clone().addScaledVector(fc, f * k).addScaledVector(rc, r * k * sg).addScaledVector(UP, u * k);
      const o = F[1 - s], sw = v > 0.3 && !hz ? clamp(((o.x - a.x) * c + (o.y - a.y) * n) / 0.55, -1, 1) : 0, rn = ss(2, 5, v);
      let w = pt(mix(0.06, 0.16, rn) + sw * mix(0.16, 0.3, rn), mix(0.07, -0.02, rn), mix(-0.56, -0.3, rn) + Math.max(0, sw) * mix(0.05, 0.26, rn)), el = rc.clone().multiplyScalar(sg * 0.5).addScaledVector(fc, -1).addScaledVector(UP, -0.3), flex = 0;
      const to = (p, q, pole) => { if (q > 0) { w.lerp(p, q); if (pole) el.lerp(pole, q); } };
      if (stance) { const on = near < 3.2, q = stance; to(on ? pt(0.34, 0.16, s ? -0.02 : -0.26) : pt(0.14, 0.36, s === (near * 3 % 2 | 0) ? -0.02 : -0.22), q * 0.95, rc.clone().multiplyScalar(sg * 0.7).addScaledVector(UP, -0.7)); }
      if (off && !mine && !hz) to(pt(0.3, -0.02, -0.28), 0.45 * (1 - ss(2, 4, v)) * (1 - ss(5, 10, near)), null);
      if (scr) to(pt(0.17, -0.2 + 0.03 * s, -0.4), bell(t, scr.t0, scr.t1, 0.25), null);
      const ctc = acts.find((x) => x.k === 'catch' && t > x.t1 - 0.45 && t < x.t1); if (ctc && !mine) { const q = B.clone().sub(shd), d = q.length(); to(d < 0.75 * k ? B.clone().addScaledVector(rc, sg * 0.11) : shd.clone().addScaledVector(q.normalize(), 0.5 * k).addScaledVector(rc, sg * -0.06), ss(ctc.t1 - 0.45, ctc.t1 - 0.2, t), null); }
      if (!mine && nextMine) { const q = B.clone().sub(shd), d = q.length(), u = ss(nextMine - 0.22, nextMine - 0.02, t); if (d < 1.5 * k) to(d < 0.66 * k ? B.clone().addScaledVector(rc, sg * 0.1) : shd.clone().addScaledVector(q.normalize(), 0.6 * k).addScaledVector(rc, sg * 0.06), u, null); }
      if (mine) {
        const since = 1;
        if (g.k === 'drib') { const hs = B.clone().sub(V(a.x, 0, -a.y)).dot(right) > 0 ? 1 : 0; if (hs === s) { const q = B.clone(); q.y = Math.max(q.y + 0.12, H * 0.38); to(q.addScaledVector(fwd, -0.05), since, rc.clone().multiplyScalar(sg * 0.8).addScaledVector(fc, -0.7)); flex = 0.5; } else to(pt(0.26, 0.14, -0.22), 0.85 * since, rc.clone().multiplyScalar(sg).addScaledVector(UP, -0.5)); }
        else {
          const one = g.shot && g.shot !== 'jump', lead = (g.hand ?? 1) > 0 ? 1 : 0, late = g.shot ? ss(g.t1 - (one ? 0.24 : 0.1), g.t1 - 0.02, t) : 0, q = B.clone();
          if (s === lead) q.addScaledVector(rc, sg * 0.1 * (1 - late)).addScaledVector(fc, -0.1 * Math.max(late, g.shot ? 0.55 : 0.1)).addScaledVector(UP, -0.05 - 0.06 * late); else q.addScaledVector(rc, sg * 0.115).addScaledVector(UP, -0.03 - 0.25 * late * (one ? 1.6 : 0.5)).addScaledVector(fc, -0.03 - 0.08 * late);
          to(q, since, rc.clone().multiplyScalar(sg * (g.shot ? 0.45 : 0.8)).addScaledVector(UP, g.shot ? -0.9 : -0.6).addScaledVector(fc, g.shot ? 0.35 : -0.2));
        }
      }
      if (shot && t > shot.tr) { const lead = (shot.hand > 0 ? 1 : 0) === s, keep = shot.style === 'jump' ? 0.5 : 0.18, rim = V(Math.sign(a.x || 1) * 12.72, 3.3, 0).sub(shd).normalize(), q = 1 - ss(shot.tr + keep, shot.tr + keep + 0.35, t); if (lead) { to(shd.clone().addScaledVector(rim, 0.28 * k).addScaledVector(UP, 0.52 * k), q, fc.clone()); flex = -q * (shot.style === 'jump' ? 1 : 0.4); } else to(pt(0.26, -0.04, shot.style === 'jump' ? 0.34 : 0.05), q * 0.9, rc.clone().multiplyScalar(sg).addScaledVector(UP, -0.4)); }
      const ps = acts.find((x) => x.k === 'pass' && t > x.t1 - 0.25 && t < x.t1 + 0.2); if (ps) { const q = track.at(ps.to, t), d = V(q?.x ?? 0, 1.3, -(q?.y ?? 0)).sub(shd).normalize(); to(shd.clone().addScaledVector(d, 0.58 * k), 1 - ss(ps.t1 - 0.08, ps.t1 + 0.2, t), null); }
      for (const x of acts) {
        if (x.k === 'closeout' && s === 1) to(pt(0.3, 0.12, 0.42), bell(t, x.t0, x.t1 - 0.2, 0.2, 0.3), fc.clone().multiplyScalar(0.3).addScaledVector(rc, sg));
        if (x.k === 'contest' || x.k === 'block' || x.k === 'hand') { const q = bell(t, x.t0 + 0.02, (x.t0 + x.t1) / 2 + 0.12, 0.2, 0.28), d = B.clone().sub(shd); if (s === 1 || x.k === 'contest') { if (d.length() > 2) d.copy(fwd).multiplyScalar(0.3).addScaledVector(UP, 1); d.normalize(); if (d.y < 0.5) d.y = 0.9; to(shd.clone().addScaledVector(d.normalize(), (s ? 0.82 : 0.68) * k), q, fc.clone().multiplyScalar(0.3).addScaledVector(rc, sg)); } else to(pt(0.1, 0.35, 0.1), q * 0.8, null); }
        if (x.k === 'reb' || x.k === 'tipoff') { if (x.k === 'tipoff' && s === 0) to(pt(0.1, 0.25, -0.05), 0.8 * bell(t, x.t0, x.t1, 0.15, 0.2), null); else { const d = B.clone().sub(shd); d.length() > 1.4 ? d.copy(UP).addScaledVector(fwd, 0.25) : 0; to(shd.clone().addScaledVector(d.normalize(), 0.8 * k).addScaledVector(rc, sg * 0.08), bell(t, x.t0, (x.t0 + x.t1) / 2, 0.15, 0.1), fc.clone().multiplyScalar(0.2).addScaledVector(rc, sg)); } }
        if (x.k === 'steal' && s === 1) { const d = B.clone().sub(shd); if (d.length() < 2.2) to(shd.clone().addScaledVector(d.normalize(), 0.76 * k), bell(t, x.t0 + 0.1, x.t1, 0.15), null); }
        if (x.k === 'foul') to(pt(0.5, -0.05, -0.1), bell(t, x.t0, x.t1, 0.1), null);
        if (x.k === 'hang' && (shot?.hand > 0 ? 1 : 0) === s) to(V(Math.sign(a.x) * 12.6, 3.02, -a.y * 0.2), bell(t, x.t0, x.t1, 0.05, 0.2), fc.clone());
      }
      if (cel) { const q = bell(t, cel.t0 + 0.2, cel.t1 - 0.25, 0.25, 0.25), pump = Math.sin((t - cel.t0) * 9) * 0.08; to(cel.style === 'three' ? pt(0.1, s ? 0.05 : 0.35, s ? 0.6 : -0.35) : cel.style === 'flex' ? pt(0.25, 0.3, 0.12 + pump) : s ? pt(0.3, 0, 0.1 + pump * 1.6) : w.clone(), q, rc.clone().multiplyScalar(sg).addScaledVector(UP, -0.3)); }
      const l1 = 0.33 * k, l2 = 0.29 * k, e = ik(shd, w, l1, l2, el), base = s ? 10 : 4, fd = w.clone().sub(e).normalize(), hd = fd.clone(); if (flex) hd.addScaledVector(flex > 0 ? V(0, -1, 0).addScaledVector(fc, 0.5) : fc.clone().multiplyScalar(1).addScaledVector(UP, -0.9), Math.abs(flex) * 1.2).normalize(); else if (mine && g.k === 'hold') hd.lerp(B.clone().sub(w).normalize(), 0.45).normalize();
      const pf = rc.clone().multiplyScalar(-sg * 0.7).addScaledVector(fc, 0.7); setBone(out, base, shd, e, pf, gir); setBone(out, base + 1, e, w, pf, gir); setBone(out, base + 2, w, w.clone().addScaledVector(hd, 0.2 * k), pf, k * 1.08); return w;
    }); void hands; void tr; void ank; void knees;
  };
}
const lower = (l, t) => { let a = 0, b = l.length; while (a < b) { const m = (a + b) >> 1; if (l[m].t0 < t) a = m + 1; else b = m; } return a; };
function twistOf(F, a, n, c, v) { const d = (q) => (q.x - a.x) * c + (q.y - a.y) * n; return clamp((d(F[0]) - d(F[1])) * 0.28, -0.3, 0.3) * ss(0.4, 2, v); } // таз идёт за шагающей ногой, плечи навстречу
function seated(pid, t, at, fwd, right, k, gir, out) {
  const q = (Number(pid) % 97) / 97, ln = 0.22 + q * 0.35 + Math.sin(t * 0.4 + q * 20) * 0.03, pelvis = at(0, 0, 0.5), up = UP.clone().addScaledVector(fwd, ln).normalize(), belly = pelvis.clone().addScaledVector(up, 0.14 * k), chest = belly.clone().addScaledVector(up, 0.19 * k), neck = chest.clone().addScaledVector(up, 0.33 * k);
  setBone(out, 0, pelvis, belly, fwd, gir); setBone(out, 1, belly, chest, fwd, gir); setBone(out, 2, chest, neck, fwd, gir); setBone(out, 3, neck, neck.clone().addScaledVector(UP, 0.31 * k), fwd.clone().addScaledVector(right, Math.sin(t * 0.23 + q * 30) * 0.5), k);
  for (const s of [0, 1]) { const sg = s ? 1 : -1, hip = pelvis.clone().addScaledVector(right, 0.1 * k * sg), kn = at(0.45 * k, (0.14 + q * 0.08) * k * sg, 0.53 * k), an = at(0.42 * k + q * 0.12, 0.13 * k * sg, 0.1 * k), toe = an.clone().addScaledVector(fwd, 0.19 * k); toe.y = 0.05 * k; const base = s ? 10 : 4; setBone(out, base + 3, hip, kn, UP, gir); setBone(out, base + 4, kn, an, fwd, gir); setBone(out, base + 5, an, toe, UP, k);
    const shd = neck.clone().addScaledVector(up, -0.065 * k).addScaledVector(right, 0.2 * k * sg), w = kn.clone().addScaledVector(fwd, -0.06).addScaledVector(right, -0.08 * sg * k).addScaledVector(UP, 0.09 * k), e = ik(shd, w, 0.33 * k, 0.29 * k, right.clone().multiplyScalar(sg).addScaledVector(fwd, -0.5)), pf = fwd; setBone(out, base, shd, e, pf, gir); setBone(out, base + 1, e, w, pf, gir); setBone(out, base + 2, w, w.clone().addScaledVector(fwd, 0.1).addScaledVector(UP, -0.12), pf, k); }
}

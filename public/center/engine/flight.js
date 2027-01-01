// Полёт мяча у кольца: дуга броска, отскок от щита, дужки и паркета. Здесь подбирается траектория, которая ничего не протыкает
// и не получает энергию из ниоткуда.
import { G, R, RIM } from './ball.js';
import { COURT } from './data.js';
const hyp = Math.hypot, mix = (a, b, u) => a + (b - a) * u;
export const GLASS = { x: 13.106, half: 0.915, z0: 2.9, z1: 3.97 }, RING = 0.235;
const at = (a, b, T, u) => [mix(a[0], b[0], u), mix(a[1], b[1], u), mix(a[2], b[2], u) + 0.5 * G * T * T * u * (1 - u)];
const v0 = (a, b, T) => [(b[0] - a[0]) / T, (b[1] - a[1]) / T, (b[2] - a[2]) / T + 0.5 * G * T];
const v1 = (a, b, T) => { const v = v0(a, b, T); return [v[0], v[1], v[2] - G * T]; };
const len = (v) => hyp(v[0], v[1], v[2]);
export function clear(a, b, T, { from = 0, till = 0 } = {}) { // путь не проходит сквозь щит и дужку
  const n = Math.ceil(T / 0.012); for (let i = 1; i < n; i++) {
    const t = (i / n) * T; if (t < from || t > T - till) continue; const [x, y, z] = at(a, b, T, i / n), ax = Math.abs(x);
    if (Math.abs(ax - GLASS.x - 0.02) < R + 0.03 && Math.abs(y) < GLASS.half + 0.05 && z > GLASS.z0 - 0.08 && z < GLASS.z1 + 0.08) return false;
    if (Math.abs(z - RIM) < R && hyp(hyp(ax - COURT.rimX, y) - RING, z - RIM) < R - 0.018) return false;
  } return true;
}
// бросок: [{to, T}…], последний отрезок приходит в кольцо или дужку
export function shotPath(p0, s, made, ang, rnd, wantBank) {
  const rim = [s * COURT.rimX, 0, RIM], d = hyp(p0[0] - rim[0], p0[1]);
  const direct = (to, till) => { const dd = hyp(p0[0] - to[0], p0[1] - to[1]), base = Math.sqrt(Math.max(0.05, (2 * (dd * Math.tan(ang) - (to[2] - p0[2]))) / G)); for (let T = Math.max(0.28, base); T < Math.max(1.75, base + 0.3); T += 0.03) { const v = v1(p0, to, T); if (Math.atan2(-v[2], hyp(v[0], v[1])) > 0.62 && clear(p0, to, T, { till })) return [{ to, T }]; } return null; };
  const bank = () => { // через щит
    const inFront = s * p0[0] < GLASS.x - 0.25; if (!inFront) return null; for (const z of [3.42, 3.55, 3.7]) for (const k of [0.3, 0.18, 0.42]) { const g = [s * (GLASS.x - R - 0.012), Math.max(-0.55, Math.min(0.55, p0[1] * k)), z], T2 = Math.sqrt((2 * (z - RIM)) / G) * 1.02, to = made ? rim : [s * (COURT.rimX - RING * 0.9), 0.06 * Math.sign(p0[1] || 1), RIM + R]; if (!made && !clear(g, to, T2, { from: 0.03, till: 0.05 })) continue; const dd = hyp(p0[0] - g[0], p0[1] - g[1]), base = Math.sqrt(Math.max(0.05, (2 * (dd * Math.tan(ang) - (z - p0[2]))) / G)); for (let T = Math.max(0.24, base * 0.8); T < base + 0.7; T += 0.04) if (clear(p0, g, T, { till: 0.06 })) return [{ to: g, T }, { to, T: T2, bank: true }]; } return null;
  };
  if (wantBank) { const b = bank(); if (b) return b; }
  if (made) return direct(rim, 0) ?? bank();
  const l = []; for (let i = 0; i < 12; i++) { const k = rnd() * Math.PI * 2; l.push([rim[0] + Math.cos(k) * (RING + 0.02), Math.sin(k) * (RING + 0.02), RIM + R - 0.004]); }
  for (const to of l) { const q = direct(to, 0.045); if (q) return q; } void d; return bank();
}
// отскок от c к рукам q ровно за T секунд: сразу, с подскоком на дужке или через паркет. vi: скорость прилёта
export function rebound(c, vi, q, T, s) {
  const lim = 0.76 * vi + 0.35, over = (x, m) => Math.max(0, x - m), opts = [], rimX = s * COURT.rimX;
  const put = (cost, legs) => opts.push({ cost, legs }); const ok = (a, b, t) => clear(a, b, t, { from: 0.045, till: 0.01 });
  put(over(len(v0(c, q, T)), lim) + (ok(c, q, T) ? 0 : 3), [{ to: q, T }]);
  for (let T1 = 0.5; T1 < T - 0.18; T1 += 0.05) for (const f of [0.25, 0.5, 0.65, 0.8]) { const b = [mix(c[0], q[0], f), mix(c[1], q[1], f), R], T2 = T - T1, hit = v1(c, b, T1), up = v0(b, q, T2); put(0.12 + over(len(v0(c, b, T1)), lim) + over(up[2], -hit[2] * 0.82) * 1.2 + over(hyp(up[0], up[1]), hyp(hit[0], hit[1]) + 0.6) + (ok(c, b, T1) ? 0 : 3), [{ to: b, T: T1 }, { to: q, T: T2 }]); }
  if (T > 1.7) for (let T1 = 0.68; T1 < 1.05; T1 += 0.06) { // времени много: мяч успевает удариться об пол дважды
    const h1 = (RIM - R + 0.12) / T1 + 0.5 * G * T1, T2 = (2 * 0.74 * h1) / G, T3 = T - T1 - T2; if (T3 < 0.2 || T3 > 1) continue; const p = (t) => { const u = t / T; return [mix(c[0], q[0], u), mix(c[1], q[1], u), R]; }, b1 = p(T1), b2 = p(T1 + T2), up = v0(b2, q, T3)[2];
    put(0.14 + over(len(v0(c, b1, T1)), lim) + over(up, 0.74 * h1 * 0.82) * 1.2 + (ok(c, b1, T1) ? 0 : 3), [{ to: b1, T: T1 }, { to: b2, T: T2 }, { to: q, T: T3 }]); }
  for (let T1 = 0.16; T1 < Math.min(0.75, T - 0.3); T1 += 0.06) for (const k of [0, 0.8, 1.6, 2.4, 3.14, -0.8, -1.6, -2.4]) { const a0 = Math.atan2(q[1], q[0] - rimX) + k, b = [rimX + Math.cos(a0) * (RING + 0.02), Math.sin(a0) * (RING + 0.02), RIM + R - 0.004], T2 = T - T1, w = v1(c, b, T1); put(0.06 + over(len(v0(c, b, T1)), lim) + over(len(v0(b, q, T2)), len(w) * 0.8 + 0.35) + (ok(c, b, T1) ? 0 : 3) + (ok(b, q, T2) ? 0 : 3), [{ to: b, T: T1 }, { to: q, T: T2 }]); }
  return opts.sort((x, y) => x.cost - y.cost)[0];
}
// другие точки касания дужки, если из выбранной мяч не может отскочить к подбирающему честно
export function contacts(from, T, s) { const l = []; for (let i = 0; i < 8; i++) { const k = (i / 8) * Math.PI * 2, c = [s * COURT.rimX + Math.cos(k) * (RING + 0.02), Math.sin(k) * (RING + 0.02), RIM + R - 0.004], v = v1(from, c, T); if (Math.atan2(-v[2], hyp(v[0], v[1])) > 0.55 && clear(from, c, T, { till: 0.045 })) l.push(c); } return l; }
export const arrive = (a, b, T) => len(v1(a, b, T));

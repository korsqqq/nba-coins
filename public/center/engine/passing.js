// Передача: пас идёт туда, где нет тела. Передающий выносит мяч в сторону, бросает с пола или навесом.
import { G, R } from './ball.js';
const hyp = Math.hypot, mix = (a, b, u) => a + (b - a) * u, clamp = (v, a, b) => Math.min(b, Math.max(a, v));
// a и b: мяч в руках у передающего и у принимающего, D: соперники {x, y, vx, vy, H}. Возвращает {side, legs, room}
export function choosePass(a, b, D, T, extra) {
  const dx = b[0] - a[0], dy = b[1] - a[1], d = hyp(dx, dy) || 1, nx = -dy / d, ny = dx / d, out = [];
  const room = (p, q, t0, T1) => { // насколько далеко мяч пройдёт от тел; выше вытянутой руки тело не мешает
    let m = 9; for (let i = 1; i < 16; i++) { const u = i / 16, t = t0 + T1 * u, x = mix(p[0], q[0], u), y = mix(p[1], q[1], u), z = mix(p[2], q[2], u) + 0.5 * G * T1 * T1 * u * (1 - u); for (const o of D) { if (z > o.H * 1.3) continue; const e = hyp(o.x + o.vx * t - x, o.y + o.vy * t - y) + (z > o.H + 0.12 ? 0.25 : 0); if (e < m) m = e; } } return m; };
  for (const s of [0, 0.3, -0.3, 0.5, -0.5]) for (const e of [0, 0.3, -0.3, 0.45, -0.45]) {
    const p = [a[0] + nx * s, a[1] + ny * s, a[2]], q = [b[0] + nx * e, b[1] + ny * e, b[2]], c0 = Math.abs(s) * 0.25 + Math.abs(e) * 0.25;
    out.push({ s, e, legs: [{ T }], room: room(p, q, 0, T), cost: c0 });
    for (const T2 of [Math.max(T, 0.75), 0.95, 1.15]) if (d > 4 && T2 <= T + extra && T2 > T + 0.05) out.push({ s, e, legs: [{ T: T2 }], room: room(p, q, 0, T2), cost: c0 + 0.12 + (T2 - T) * 0.3 });
    if (d > 2.6 && d < 8) { const f = 0.62, T0 = Math.max(T, 0.42), m = [mix(p[0], q[0], f), mix(p[1], q[1], f), R], Ta = T0 * 0.58, Tb = T0 - Ta, hit = Math.abs((m[2] - p[2]) / Ta - 0.5 * G * Ta), up = (q[2] - R) / Tb + 0.5 * G * Tb; if (T0 <= T + extra && up < hit * 0.85 + 0.3) out.push({ s, e, legs: [{ T: Ta, to: m }, { T: Tb }], room: Math.min(room(p, m, 0, Ta), room(m, q, Ta, Tb)), cost: c0 + 0.08, bounce: true }); }
  }
  const score = (o) => o.cost + clamp(0.62 - o.room, 0, 1) * 4; return { ...out.sort((x, y) => score(x) - score(y))[0], n: [nx, ny] };
}

// Мяч: цепочка отрезков (в руках, ведение, полёт, отскок). Полёт честно баллистический, g = 9,81.
// Положение считается в любой момент t без истории, поэтому перемотка мгновенная.
export const G = 9.81, R = 0.12, RIM = 3.048;
const mix = (a, b, u) => a + (b - a) * u, ease = (u) => (u = Math.min(1, Math.max(0, u)), u * u * (3 - 2 * u));
export const jumpTime = (h) => Math.sqrt((8 * h) / G);
// высота прыжка игрока: из списка его прыжков
export function jumpZ(track, pid, t) {
  const l = track.jumps.get(pid); if (!l) return 0;
  let a = 0, b = l.length; while (a < b) { const m = (a + b) >> 1; if (l[m].t1 < t) a = m + 1; else b = m; }
  const j = l[a]; if (!j || j.t0 > t) return 0;
  const u = (t - j.t0) / (j.t1 - j.t0); return j.h * 4 * u * (1 - u);
}
const POSE = { chest: [0.34, 0, 0.66], low: [0.3, 0.12, 0.5], high: [0.16, 0.06, 1.08], out: [0.3, 0, 0.74] };
function rel(track, pid, t, f, s, u) { // точка в системе игрока: вперёд, вправо, доля роста
  const p = track.at(pid, t), H = track.game.players.get(pid).H, c = Math.cos(p.h), n = Math.sin(p.h);
  return [p.x + c * f + n * s, p.y + n * f - c * s, u * H + jumpZ(track, pid, t)];
}
function held(track, g, t) {
  const b = POSE[g.pose ?? 'chest'];
  if (!g.shot) { const k = Math.sin(t * 2.1 + g.t0) * 0.02; return rel(track, g.pid, t, b[0], b[1] + k, b[2]); }
  const left = g.t1 - t, H = track.game.players.get(g.pid).H, side = (g.hand ?? 1);
  if (g.shot === 'dunk') {
    const u = ease(1 - left / 0.5), p = rel(track, g.pid, t, mix(0.3, 0.42, u), mix(0.1, 0.16, u) * side, mix(0.55, 1.34, u));
    const k = ease(1 - left / (g.t1 - g.t0 < 0.3 ? 0.26 : 0.16)); return [mix(p[0], g.rim[0], k), mix(p[1], g.rim[1], k), mix(p[2], RIM + 0.2, k)];
  }
  if (g.shot === 'layup') { const u = ease(1 - left / 0.42); return rel(track, g.pid, t, mix(0.3, 0.42, u), mix(0.16, 0.2, u) * side, mix(0.56, 1.27, u)); }
  if (g.shot === 'hook') { const u = ease(1 - left / 0.5); return rel(track, g.pid, t, mix(0.26, 0.1, u), mix(0.1, 0.42, u) * side, mix(0.6, 1.26, u)); }
  // бросок: присед, мяч к лбу, выпрямление руки
  const u = 1 - left / (g.load ?? 0.62);
  if (u < 0) return rel(track, g.pid, t, b[0], b[1], b[2]);
  const dip = u < 0.3 ? ease(u / 0.3) : 1, up = ease((u - 0.3) / 0.45), go = ease((u - 0.78) / 0.22);
  return rel(track, g.pid, t, mix(mix(0.32, 0.24, up), 0.36, go), mix(0.02, 0.1, up) * side, mix(mix(b[2], 0.54, dip * (1 - up)), 1.06, up) * (1 - go) + go * (1.24 + 0.02 / H));
}
function dribble(track, g, t) {
  const n = g.hands.length, T = (g.t1 - g.t0) / n, q = Math.min(n - 1e-6, Math.max(0, (t - g.t0) / T)), i = Math.floor(q), f = q - i;
  const p = track.at(g.pid, t), H = track.game.players.get(g.pid).H, v = Math.hypot(p.vx, p.vy), low = g.low ?? 0;
  const top = H * mix(0.52, 0.4, low) * mix(1, 1.08, Math.min(1, v / 6));
  // 0..0.42 мяч идёт с ладонью, дальше удар об пол и возврат
  const s0 = g.hands[i], s1 = g.hands[Math.min(n - 1, i + 1)];
  let z, side = s0;
  if (f < 0.2) z = top - 0.16 * (f / 0.2) ** 2;
  else if (f < 0.5) { const u = (f - 0.2) / 0.3; z = mix(top - 0.16, R, u * (0.75 + 0.25 * u)); side = mix(s0, mix(s0, s1, 0.5), u); }
  else if (f < 0.84) { const u = (f - 0.5) / 0.34; z = mix(R, top - 0.05, 1 - (1 - u) ** 1.7); side = mix(mix(s0, s1, 0.5), s1, u); }
  else { const u = (f - 0.84) / 0.16; z = top - 0.05 + 0.05 * Math.sin(u * Math.PI / 2); side = s1; }
  const fwd = 0.27 + 0.055 * Math.min(6, v), q2 = rel(track, g.pid, t, fwd, 0.36 * side, 0);
  return [Math.max(-14.15, Math.min(14.15, q2[0])), Math.max(-7.45, Math.min(7.45, q2[1])), z + jumpZ(track, g.pid, t)];
}
function seg(track, i, t) {
  const g = track.ball[i];
  if (g.k === 'hold') { const p = held(track, g, t), a = g.tail ? ease((t - g.t1 + 0.24) / 0.24) : 0, b = g.head ? 1 - ease((t - g.t0) / Math.min(0.26, (g.t1 - g.t0) * 0.9)) : 0; if (a) { p[0] += g.tail[0] * a; p[1] += g.tail[1] * a; } if (b) { p[0] += g.head[0] * b; p[1] += g.head[1] * b; } return p; }
  if (g.k === 'drib') return dribble(track, g, t);
  const T = g.t1 - g.t0, u = T > 0 ? Math.min(1, Math.max(0, (t - g.t0) / T)) : 1;
  const a = (g.a ??= g.from ?? seg(track, i - 1, g.t0));
  if (g.still) return [...g.to];
  if (g.k === 'fly') {
    const b = (g.b ??= g.to ?? seg(track, i + 1, g.t1));
    return [mix(a[0], b[0], u), mix(a[1], b[1], u), mix(a[2], b[2], u) + 0.5 * G * T * T * u * (1 - u)];
  }
  if (g.k === 'net') { // сквозь сетку, сетка гасит скорость
    const s = t - g.t0, z = s < 0.16 ? RIM - 2.6 * s : Math.max(R, RIM - 0.42 - 1.6 * (s - 0.16) - 0.5 * G * (s - 0.16) ** 2), k = Math.min(1, s / 0.1);
    return [mix(a[0], g.rim[0], k), mix(a[1], g.rim[1], k), mix(a[2], z, k)];
  }
  // drop: падает и скачет, пока не успокоится
  const s = t - g.t0, e = 0.72, to = g.to ?? a; let fall = Math.sqrt((2 * Math.max(0, a[2] - R)) / G), z;
  if (s < fall) z = a[2] - 0.5 * G * s * s;
  else { let r = s - fall, v = G * fall * e; z = R; while (v > 0.5) { const d = (2 * v) / G; if (r < d) { z = R + v * r - 0.5 * G * r * r; break; } r -= d; v *= e; } }
  const m = 1 - (1 - Math.min(1, s / Math.max(0.6, T))) ** 2;
  return [mix(a[0], to[0], m), mix(a[1], to[1], m), z];
}
export function segAt(track, t) {
  const l = track.ball; let a = 0, b = l.length - 1;
  while (a < b) { const m = (a + b + 1) >> 1; if (l[m].t0 <= t) a = m; else b = m - 1; }
  return a;
}
export function ballAt(track, t) {
  const i = segAt(track, t), g = track.ball[i], p = seg(track, i, t), q = track.ball[i - 1];
  if (q && (g.k === 'hold' || g.k === 'drib') && t - g.t0 < 0.18 && (q.k === 'hold' || q.k === 'drib') && q.pid === g.pid) { // смена хвата без скачка
    const o = seg(track, i - 1, t), k = ease((t - g.t0) / 0.18); return { p: p.map((v, j) => mix(o[j], v, k)), g };
  }
  return { p, g };
}
export const holderAt = (track, t) => { const g = track.ball[segAt(track, t)]; return g.k === 'hold' || g.k === 'drib' ? g.pid : null; };

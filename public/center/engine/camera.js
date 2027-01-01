// Камеры и режиссура. Положение зависит только от времени записи, поэтому повтор и перемотка дают ту же картинку.
import * as THREE from '../vendor/three.module.js';
import { ballAt } from './ball.js';
const V = (x, y, z) => new THREE.Vector3(x, y, z), clamp = (v, a, b) => Math.min(b, Math.max(a, v)), mix = (a, b, u) => a + (b - a) * u, ss = (a, b, v) => { const u = clamp((v - a) / (b - a), 0, 1); return u * u * (3 - 2 * u); };
export function makeCameras(track, tl) {
  const cutR = (t) => { let a = 0, b = Infinity; for (const c of track.cuts) if (c <= t) a = c; else { b = c; break; } return [a, b - 0.05]; };
  const ground = (t) => { const { p, g } = ballAt(track, t); if (g.pid) { const a = track.at(g.pid, t); return [a.x, a.y, p[2]]; } return p; };
  function smooth(t, back, fwd, n = 11) { const [a, b] = cutR(t); let x = 0, y = 0, z = 0, w = 0; for (let i = 0; i < n; i++) { const u = (i + 0.5) / n, q = clamp(mix(t - back, t + fwd, u), a, Math.min(b, tl.T - 0.1)), k = Math.sin(Math.PI * u), p = ground(q); x += p[0] * k; y += p[1] * k; z += p[2] * k; w += k; } return V(x / w, z / w, -y / w); }
  const shotNear = (t) => { let r = null; for (const p of track.plays) { if (p.t0 > t + 2) break; for (const s of p.shots ?? []) if (t > s.tr - 1.6 && t < s.te + 1.2) r = s; } return r; };
  // не загораживает ли кто-то игрока: самое близкое тело к линии взгляда
  function blocked(x, y, pid, t) { const a = track.at(pid, t), dx = a.x - x, dy = a.y - y, l = dx * dx + dy * dy, s = track.sceneAt(t); let m = 9; for (const id of s.five.flat()) { if (id === pid) continue; const q = track.at(id, t), u = clamp(((q.x - x) * dx + (q.y - y) * dy) / l, 0, 1); if (u > 0.93) continue; m = Math.min(m, Math.hypot(x + dx * u - q.x, y + dy * u - q.y)); } return m; }
  const memo = new Map();
  function heroSpot(pid, t0) { const key = pid + t0; if (memo.has(key)) return memo.get(key); const a = track.at(pid, t0 + 1.1); let best = null, bs = 0.55; for (const d of [4.2, 3.2]) for (const k of [25, -25, 50, -50, 80, -80, 0]) { const r = a.h + (k * Math.PI) / 180, x = a.x + Math.cos(r) * d, y = a.y + Math.sin(r) * d; if (Math.abs(y) > 8.6 || Math.abs(x) > 14.6) continue; const m = Math.min(1, ...[0.85, 1.3, 1.8, 2.25].map((q) => blocked(x, y, pid, t0 + q))) - Math.abs(k) * 0.0012; if (m > bs) { bs = m; best = { x, y }; } } memo.set(key, best); return best; }
  const out = { pos: V(0, 0, 0), look: V(0, 0, 0), hfov: 40 };
  const set = (p, l, f) => { out.pos.copy(p); out.look.copy(l); out.hfov = f; return out; };
  const cams = {
    tv(t, n) { const q = smooth(t, 1.3, 1.5, 15), s = shotNear(t), k = s ? ss(s.tr - 1.5, s.tr - 0.2, t) * (1 - ss(s.te + 0.4, s.te + 1.2, t)) : 0, tall = n.aspect < 1, x = clamp(q.x, -8.6, 8.6); return set(V(x * 0.52, 8.4 - k * 0.5, 21.5), V(x * (tall ? 1.12 : 1), 0.25 + k * 0.5, q.z * 0.22 + 0.2), (tall ? 25 : 37) - k * (tall ? 3 : 6)); },
    low(t) { const q = smooth(t, 0.9, 1.1), sd = Math.sign(shotNear(t)?.rim[0] ?? q.x) || 1; return set(V(sd * 6.5, 1.5, 11.8), V(mix(q.x, sd * 11, 0.35), 1.7, q.z * 0.6), 52); },
    base(t) { const s = shotNear(t), q = smooth(t, 0.5, 0.6), sd = Math.sign(s?.rim[0] ?? q.x) || 1, z = s ? -Math.sign(s.from[1] || 1) * -1 : 1; return set(V(sd * 15.1, 1.25, 4.6 * z), V(mix(q.x, sd * 12.5, 0.45), 1.95, q.z * 0.6), 58); },
    rim(t) { const q = smooth(t, 0.4, 0.5), sd = Math.sign(shotNear(t)?.rim[0] ?? q.x) || 1; return set(V(sd * 12.9, 4.9, 3.4), V(mix(q.x, sd * 11.6, 0.45), 1.7, q.z * 0.8), 62); },
    behind(t) { const s = shotNear(t), q = smooth(t, 0.6, 0.6); if (!s) return cams.low(t); const f = V(s.from[0], 0, -s.from[1]), r = V(s.rim[0], 0, 0), d = f.clone().sub(r).normalize(); return set(f.clone().addScaledVector(d, 5.6).add(V(-d.z * 1.9, 2.5, d.x * 1.9)), r.clone().lerp(q, 0.35).setY(1.75), 50); },
    ft(t, n) { const s = tl.scenes[n.scene], sd = s?.s ?? 1; return set(V(sd * 2.6, 2.5, 3.4), V(sd * 11.2, 1.9, -0.25), 48); },
    hero(t, n) { const p = heroSpot(n.pid, n.t0) ?? { x: 0, y: 4 }, a = track.at(n.pid, t); return set(V(p.x, 1.55, -p.y), V(a.x, 1.5, -a.y), 30); },
    top(t, n) { const q = smooth(t, 1.2, 1.4), tall = n.aspect < 1; return set(V(clamp(q.x, -7.5, 7.5) * (tall ? 1 : 0.7), 21, 0.01), V(clamp(q.x, -7.5, 7.5) * (tall ? 1 : 0.7), 0, 0), tall ? 36 : 56); },
    player(t, n) { const a = track.at(n.pid, t), [c0, c1] = cutR(t); let x = 0, y = 0; for (let i = 0; i < 7; i++) { const q = track.at(n.pid, clamp(t - 0.6 + i * 0.2, c0, c1)); x += q.x / 7; y += q.y / 7; } const q = smooth(t, 0.8, 0.8), me = V(x, 1.5, -y), d = q.clone().setY(1.5).sub(me), l = Math.max(0.01, d.length()); d.multiplyScalar(1 / Math.max(l, 2)); const side = V(0, 0, 1); void a; return set(me.clone().addScaledVector(d, -2.6).add(side.multiplyScalar(3.6)).setY(2.5), me.clone().lerp(q.setY(1.3), 0.3), 56); },
  };
  return { cams, out, shotNear, heroSpot, blocked };
}
// Какую камеру взять режиссёру
export function direct(t, clip, tl, story, scene, C) {
  const s = tl.scenes[scene], choice = (C.choice ??= new Map());
  if (clip.replay) { const e = clip.e, l = ['dunk', 'oop', 'tipdunk'].includes(e.kind) ? ['base', 'rim', 'low'] : e.pts === 3 ? ['behind', 'low'] : ['low', 'base', 'rim']; if (!choice.has(e.i)) { const sh = C.shotNear(e.t - 0.05); let best = l[0], bs = -1; if (sh) for (const k of l) { const m = Math.min(1.2, ...[-0.9, -0.4, 0].map((q) => { C.cams[k](sh.tr + q, { aspect: 1.6 }); return C.blocked(C.out.pos.x, -C.out.pos.z, sh.pid, sh.tr + q); })); if (m > bs + 0.15) { bs = m; best = k; } } choice.set(e.i, best); } return { cam: choice.get(e.i) }; }
  if (s?.type === 'ft') return { cam: t > s.evs[0].t + 0.9 ? 'tv' : 'ft' };
  const i = story.idx(t), e = story.ev[i - 1]; if (e?.k === 'shot' && e.made && e.w >= 2.6 && t > e.t + 0.85 && t < e.t + 2.25 && story.cheer(e) && C.heroSpot(e.p, e.t)) return { cam: 'hero', pid: e.p, t0: e.t };
  return { cam: 'tv' };
}

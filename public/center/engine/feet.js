// Шаги. Каждая стопа ставится в точку мира и стоит там до отрыва, поэтому ноги не скользят по паркету.
// Будущий путь уже известен, так что нога ставится туда, где тело будет в середине опоры, и не дальше, чем достаёт нога.
const mix = (a, b, u) => a + (b - a) * u, clamp = (v, a, b) => Math.min(b, Math.max(a, v)), wrap = (a) => a - Math.PI * 2 * Math.round(a / (Math.PI * 2)), hyp = Math.hypot;
const curve = (l, v) => { for (let i = 1; i < l.length; i++) if (v <= l[i][0]) return mix(l[i - 1][1], l[i][1], (v - l[i - 1][0]) / (l[i][0] - l[i - 1][0])); return l.at(-1)[1]; };
// вид движения: вперёд (ходьба, бег, спринт), приставными (боком), спиной
export const modeOf = (v, rel) => (v < 0.5 ? 'stand' : Math.abs(rel) > 2.2 ? 'back' : Math.abs(rel) > 0.95 && v < 4.6 ? 'slide' : v < 2.1 ? 'walk' : v < 5.5 ? 'run' : 'sprint');
// частота полных циклов в секунду и доля цикла, когда стопа на полу
export const gait = (v, mode = 'run') => (mode === 'slide' ? { f: 1.35 + 0.4 * v, duty: clamp(0.62 - 0.05 * v, 0.44, 0.6) } : mode === 'back' ? { f: 1.0 + 0.38 * v, duty: clamp(0.64 - 0.06 * v, 0.42, 0.62) } : { f: curve([[0, 0.75], [1.4, 0.98], [3, 1.36], [5, 1.55], [8, 1.95]], v), duty: curve([[0, 0.64], [1.7, 0.6], [2.4, 0.46], [3.2, 0.37], [5, 0.3], [8, 0.235]], v) });
// насколько стопа может уйти от таза по горизонтали, в долях роста: сзади дальше, потому что пятка отрывается и нога стоит на носке
export const reach = (c) => (c > 0 ? 0.285 + 0.095 * c : 0.285); // c: косинус угла между носком и направлением на тело
export function buildFeet(track) {
  const { ids, HZ, N, P = ids.length } = track, out = new Map(), DT = 1 / HZ, guard = new Map(ids.map((id) => [id, []]));
  for (const s of track.tl.scenes) if (s.type === 'play') for (const id of s.five[1 - s.off]) guard.get(id).push([s.t0, s.t1]);
  for (const id of ids) {
    const H = track.game.players.get(id).H, wide = 0.062 * H, steps = [[], []], foot = [null, null], jumps = (track.jumps.get(id) ?? []).map((j) => ({ ...j })), cuts = new Set(track.cuts.map((c) => Math.round(c * HZ))), i = track.slot.get(id) * 3, gd = guard.get(id);
    let ph = 0, moving = false, ji = 0, rest = 0, gi = 0, mode = 'stand';
    const home = (t, s, w = wide) => { const a = track.at(id, t), k = s ? 1 : -1; return { x: a.x + Math.sin(a.h) * w * k, y: a.y - Math.cos(a.h) * w * k, yaw: a.h - 0.16 * k }; };
    const put = (s, t0, t1, p, air) => { const q = { t0, t1, x: p.x, y: p.y, yaw: p.yaw, air, mode }; steps[s].push(q); foot[s] = q; };
    const lim = (p, a, d) => reach(d > 0.01 ? ((a.x - p.x) * Math.cos(p.yaw) + (a.y - p.y) * Math.sin(p.yaw)) / d : 0) * H;
    const near = (p, a) => { const dx = p.x - a.x, dy = p.y - a.y, d = hyp(dx, dy), L = lim(p, a, d); return d > L ? { ...p, x: a.x + dx * L / d, y: a.y + dy * L / d } : p; };
    // куда поставить: середина опоры, вынос против ускорения (стопа толкает пол), в пределах досягаемости при касании и, если выходит, до конца опоры
    const place = (t1, st, s, w, until) => {
      const mid = Math.min(t1 + st * 0.5, until, (N - 3) * DT), e = Math.min(t1 + st, until, (N - 3) * DT), a0 = track.at(id, Math.max(0, t1 - 0.08)), a1 = track.at(id, Math.min((N - 3) * DT, t1 + 0.12)), ax = (a1.vx - a0.vx) / 0.2, ay = (a1.vy - a0.vy) / 0.2, am = hyp(ax, ay), k = am > 0.5 ? Math.min(0.055, 0.26 / am) : 0;
      let h = home(mid, s, w); { const n = track.at(id, t1), v1 = hyp(n.vx, n.vy), r1 = wrap(Math.atan2(n.vy, n.vx) - n.h); h.yaw = n.h + (v1 > 0.5 && Math.abs(r1) < 1.2 ? r1 * 0.75 : 0) - (s ? 1 : -1) * (mode === 'slide' ? 0.22 : 0.1); } h.x -= ax * k; h.y -= ay * k; const b = track.at(id, t1), c = track.at(id, e); for (let n = 0; n < 3; n++) { h = near(h, c); h = near(h, b); } return h;
    };
    put(0, -1, -1, home(0, 0)); put(1, -1, -1, home(0, 1));
    for (let k = 1; k < N - 1; k++) {
      const t = k * DT, a = k * P * 3 + i, b = a - P * 3;
      while (jumps[ji] && jumps[ji].t1 < t) ji++;
      const j = jumps[ji];
      if (track.pos[a] === track.pos[b] && track.pos[a + 1] === track.pos[b + 1] && track.pos[a + 2] === track.pos[b + 2] && !moving && rest > 20 && !(j && j.t0 < t + 0.3)) continue;
      if (cuts.has(k) || Math.abs(track.pos[a] - track.pos[b]) + Math.abs(track.pos[a + 1] - track.pos[b + 1]) > 700) { mode = 'stand'; put(0, t, t, home(t, 0)); put(1, t, t, home(t, 1)); moving = false; continue; }
      if (j && t >= j.t0 && !j.done) { j.done = true; for (const s of [0, 1]) { const q = foot[s]; if (q.t1 > j.t0) q.t1 = Math.max(q.t0 + 0.02, j.t0); put(s, j.t0, j.t1, home(j.t1, s, wide * 1.45), true); } moving = false; ph = 0; continue; }
      if (j && t >= j.t0 && t <= j.t1) continue;
      while (gd[gi] && gd[gi][1] < t) gi++;
      const def = gd[gi] && t >= gd[gi][0], p = track.at(id, t), v = hyp(p.vx, p.vy), until = j ? j.t0 : Infinity, rel = wrap(Math.atan2(p.vy, p.vx) - p.h); mode = modeOf(v, rel);
      const { f, duty } = gait(v, mode), w0 = mode === 'slide' ? 2.5 : mode === 'back' ? 1.6 : def && v < 2.5 ? 1.6 : 1;
      if (v > (moving ? 0.3 : 0.45)) {
        rest = 0; const dx = p.vx / v, dy = p.vy / v, along = (q) => (q.x - p.x) * dx + (q.y - p.y) * dy;
        if (!moving) { moving = true; const s0 = mode === 'slide' ? (along(foot[0]) > along(foot[1]) ? 0 : 1) : along(foot[0]) < along(foot[1]) ? 0 : 1; ph = (s0 ? duty + 0.5 : duty) - 1e-6; ph %= 1; }
        const q0 = ph; ph = (ph + f * DT) % 1; const nx = track.at(id, Math.min(t + DT * 1.5, (N - 3) * DT));
        for (const s of [0, 1]) {
          const off = (duty + s * 0.5) % 1, d = (off - q0 + 1) % 1, due = d < f * DT, fd = hyp(foot[s].x - nx.x, foot[s].y - nx.y), over = foot[s].t1 <= t && fd > lim(foot[s], nx, fd) * 1.04; if (foot[s].t1 > t || !due && !over) continue;
          if (!due) { const o = foot[1 - s]; if (o.t1 > t + 0.05 && v < 4.6 && !o.air) { o.t1 = Math.max(o.t0 + 0.13, t + 0.04); Object.assign(o, place(o.t1, 0.25, 1 - s, wide * w0, until)); } ph = (off + f * DT) % 1; } // дальше ноге не дотянуться: отрывается раньше, ритм подстраивается
          else if (t - foot[s].t1 < 0.07) continue;
          if (v < 4.6 && mode !== 'run' && foot[1 - s].t0 === t) continue; // приставным и спиной обе ноги разом не отрываются
          const sw = clamp((1 - duty) / f, 0.16, 0.5), t1 = t + sw; if (t1 > until) { if (until - t < 0.14) continue; put(s, t, until - 0.02, near(home(until, s), track.at(id, until))); continue; }
          const n = track.at(id, Math.min(t1, (N - 3) * DT)), v1 = hyp(n.vx, n.vy), r1 = wrap(Math.atan2(n.vy, n.vx) - n.h), g1 = gait(v1, modeOf(v1, r1)), h = place(t1, g1.duty / g1.f, s, wide * mix(w0, w0 * 0.4, mode === 'run' || mode === 'sprint' ? clamp((v - 2) / 3, 0, 1) : 0), until); put(s, t, t1, h);
        }
      } else {
        moving = false; rest++;
        for (const s of [0, 1]) {
          if (foot[s].t1 > t - 0.06 || foot[1 - s].t1 > t - 0.02) continue;
          const h = home(Math.min(t + 0.3, until), s, wide * (def ? 1.9 : 1.3)), d = hyp(h.x - foot[s].x, h.y - foot[s].y), y = Math.abs(wrap(h.yaw - foot[s].yaw)); if (d > 0.15 || y > 0.4) { if (t + 0.26 < until) put(s, t, t + 0.26, h); break; }
        }
      }
    }
    steps.hip = hipRoom(track, id, steps, H / 2); out.set(id, steps);
  }
  return out;
}
// насколько высоко может быть таз, чтобы опорные ноги доставали до пола; сглажено, чтобы тело не дёргалось
function hipRoom(track, id, steps, k) {
  const N = track.N, HZ = track.HZ, h = new Float32Array(N).fill(2), F = {}, leg = 0.896 * k, E = 0.95 + 0.26, back = (Math.cos(0.26) - Math.cos(E)) * 0.196 * k, up = (0.05 + Math.sin(E) * 0.196) * k;
  for (let i = 0; i < N; i++) { const a = track.at(id, i / HZ); if (hyp(a.vx, a.vy) < 0.05 && i && h[i - 1] === 2) continue; for (const s of [0, 1]) { footAt(steps[s], i / HZ, F); if (F.u >= 0) continue; const g = s ? 1 : -1, x = F.x + Math.cos(F.yaw) * 0.0 - a.x - Math.sin(a.h) * 0.098 * k * g, y = F.y - a.y + Math.cos(a.h) * 0.098 * k * g, c = Math.cos(F.yaw), n = Math.sin(F.yaw); const d0 = hyp(x, y), d1 = hyp(x + c * back, y + n * back), y0 = 0.1 * k + Math.sqrt(Math.max(0, leg * leg - d0 * d0)), y1 = up + Math.sqrt(Math.max(0, leg * leg - d1 * d1)); h[i] = Math.min(h[i], Math.max(y0, y1) + 0.03 * k); } }
  const m = new Float32Array(N), o = new Float32Array(N), W = 6; for (let i = 0; i < N; i++) { let q = 2; for (let j = Math.max(0, i - W); j <= Math.min(N - 1, i + W); j++) if (h[j] < q) q = h[j]; m[i] = Math.min(q, 1.1 * k); }
  for (let i = 0; i < N; i++) { let q = 0, c = 0; for (let j = Math.max(0, i - W); j <= Math.min(N - 1, i + W); j++) { q += m[j]; c++; } o[i] = q / c; } return o;
}
const idx = (steps, t) => { let a = 0, b = steps.length - 1; while (a < b) { const m = (a + b + 1) >> 1; if (steps[m].t0 <= t) a = m; else b = m - 1; } return a; };
// u: доля переноса (−1, если стопа стоит), p: доля опоры, left: сколько до отрыва
export function footAt(steps, t, out) {
  const a = idx(steps, t), q = steps[a], p = steps[a - 1], n = steps[a + 1]; out.mode = q.mode;
  if (!p || t >= q.t1) { out.x = q.x; out.y = q.y; out.yaw = q.yaw; out.u = -1; out.air = false; out.len = 0; out.left = n ? n.t0 - t : 9; out.p = n ? clamp((t - q.t1) / Math.max(0.02, n.t0 - q.t1), 0, 1) : 0; out.jump = Boolean(n?.air); out.out = n ? n.mode : 'stand'; out.sw = n ? n.t1 - n.t0 : 1; return out; }
  const u = clamp((t - q.t0) / (q.t1 - q.t0), 0, 1), e = q.air ? u : u * u * (3 - 2 * u) * 0.75 + u * 0.25;
  out.x = mix(p.x, q.x, e); out.y = mix(p.y, q.y, e); out.yaw = p.yaw + wrap(q.yaw - p.yaw) * e; out.u = u; out.air = Boolean(q.air); out.len = hyp(q.x - p.x, q.y - p.y); out.left = 0; out.p = 0; out.jump = false; out.out = q.mode; out.sw = q.t1 - q.t0; return out;
}

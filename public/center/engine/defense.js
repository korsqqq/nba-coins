// Командная защита. Защитник видит мяч, своего, партнёров и кольцо с задержкой 0,17–0,27 с и достраивает движение по скорости,
// которую успел заметить. Плана атаки и исхода из ESPN этот файл не знает: на вход идут только прошлые положения.
import { eta } from './reach.js';
const clamp = (v, a, b) => Math.min(b, Math.max(a, v)), mix = (a, b, u) => a + (b - a) * u, hyp = Math.hypot, wrap = (a) => a - Math.PI * 2 * Math.round(a / (Math.PI * 2));
export const reaction = (id, onBall) => (onBall ? 5 : 6) + (Number(id) % 3); // в кадрах по 1/30 с
export function makeDefense({ A, rimX, DT, track, rng, points }) {
  let S = null, D = null, t = 0;
  const dist = (a, b) => hyp(a.x - b.x, a.y - b.y), face = (a, b) => Math.atan2(b.y - a.y, b.x - a.x), rd = (o) => hyp(o.x - S.rim.x, o.y);
  const note = (k, o = {}) => track.def.push({ k, t, ...o });
  const seen = (m, k) => { const h = m.hist[Math.max(0, m.hist.length - 1 - k)] ?? m, u = Math.min(k, m.hist.length) * DT * 0.8; return { x: h.x + h.vx * u, y: h.y + h.vy * u, vx: h.vx, vy: h.vy }; };
  const ballSeen = (k) => D.see[Math.max(0, D.see.length - 1 - k)];
  const guardOf = (o) => { for (const [d, m] of S.man) if (m === o) return A.get(d); return null; };
  const busy = (a) => Boolean(a.g?.must || a.appts[0]?.touch && a.appts[0].by - t < 1.2);
  const between = (d, o) => { const r = rd(o) || 1, ux = (S.rim.x - o.x) / r, uy = -o.y / r, al = (d.x - o.x) * ux + (d.y - o.y) * uy, side = Math.abs((d.x - o.x) * uy - (d.y - o.y) * ux); return al > 0.15 && side < 0.55 + al * 0.35; };
  function swap(x, y, why) { const a = S.man.get(x.id), b = S.man.get(y.id); S.man.set(x.id, b); S.man.set(y.id, a); D.swapT = t; note('switch', { pid: x.id, with: y.id, why }); }

  function begin(s, seed) { S = s; D = { see: [], on: null, onT: -9, help: null, dbl: null, scr: [], swapT: -9, close: new Map(), heldT: null, rnd: rng(seed) }; }
  function screen(o) { // заслон поставлен и виден: решение примут после задержки
    const g = guardOf(o.on), z = guardOf(o.pid); if (!g || !z) return; const same = Math.abs(g.p.H - z.p.H) < 0.09, k = D.rnd(), star = !o.away && points(o.on, t) >= 12;
    D.scr.push({ ...o, t, g: g.id, z: z.id, how: k < (same ? 0.55 : 0.14) ? 'switch' : star && k > 0.9 ? 'trap' : k > 0.7 ? 'under' : 'over', due: t + reaction(g.id, true) * DT, done: false });
  }
  function step(now, b) { // общие решения пятёрки: кто держит мяч, кто помогает, кто меняется
    t = now; D.see.push(b); if (D.see.length > 20) D.see.shift();
    const P = ballSeen(6), on = P.on; if (!on) return;
    if (on !== D.on) { // мяч перешёл к другому: кто ближе, тот и закрывает
      const first = D.on === null; D.on = on; D.onT = t; if (D.help) { D.help = null; } D.dbl = null; D.heldT = null;
      const g = guardOf(on), m = seen(A.get(on), 6); if (!first && g && dist(g, m) > 4.4) { const z = S.def.map((id) => A.get(id)).filter((x) => x !== g && !busy(x) && dist(x, m) < dist(g, m) - 1.8 && dist(x, seen(A.get(S.man.get(x.id)), 6)) + 1 > dist(x, m)).sort((p, q) => dist(p, m) - dist(q, m))[0]; if (z && !busy(g)) swap(z, g, 'rotate'); }
    }
    const h = seen(A.get(on), 5), g = guardOf(on), r = rd(h), vr = r > 0.3 ? (h.vx * (S.rim.x - h.x) - h.vy * h.y) / r : 0, bd = S.s * (S.rim.x - h.x), back = (a) => S.s * (S.rim.x - a.x); if (!g) return;
    if (P.shot) { D.help = D.dbl = null; return; }
    // отход: своего обогнали, мяч встречает тот, кто уже позади него
    if (bd > 7 && bd < 17 && back(g) > bd + 0.4 && vr > 2 && t - D.swapT > 1.2 && !busy(g)) { const z = S.def.map((id) => A.get(id)).filter((x) => x !== g && !busy(x) && back(x) < bd - 1.5).sort((p, q) => dist(p, h) - dist(q, h))[0]; if (z) swap(z, g, 'stop'); }
    for (const s of D.scr) { if (s.done || t < s.due) continue; s.done = true; s.t = t; if (s.how === 'switch' && S.man.get(s.g) === s.on && S.man.get(s.z) === s.pid && !busy(A.get(s.g)) && !busy(A.get(s.z))) swap(A.get(s.g), A.get(s.z), 'screen'); else if (s.how === 'trap' && !busy(A.get(s.z))) { D.dbl = { id: s.z, on, t, end: t + 1.5 }; note('double', { pid: s.z, on }); } else note(s.how, { pid: s.g, on: s.on }); }
    // помощь на проходе: защитника прошли, навстречу выходит тот, кому ближе и чей игрок менее опасен
    const beat = r < 7.8 && vr > 1.6 && !between(g, h);
    if (beat && !D.help && !D.dbl) {
      const p = { x: h.x + h.vx * 0.5, y: h.y + h.vy * 0.5 }, k = clamp(1.2 / (rd(p) || 1), 0, 0.8), q = { x: mix(p.x, S.rim.x, k), y: mix(p.y, 0, k) };
      const z = S.def.map((id) => A.get(id)).filter((x) => x !== g && !busy(x)).map((x) => { const m = seen(A.get(S.man.get(x.id)), 6); return { x, c: eta(x, q) + clamp(rd(m) - 4, 0, 4) * 0.07 + (dist(m, h) < 4 ? 0.12 : 0) }; }).sort((a, b2) => a.c - b2.c)[0];
      if (z && z.c < 1.35) { D.help = { id: z.x.id, of: g.id, on, t }; note('help', { pid: z.x.id, on }); }
    } else if (D.help) {
      const z = A.get(D.help.id); if (between(z, h) && !between(g, h) && t - D.help.t > 0.55 && dist(z, h) < 2 && dist(g, h) > 1.5 && !busy(z) && !busy(g)) { swap(z, g, 'help'); D.help = null; }
      else if (between(g, h) && vr < 1.2 && t - D.help.t > 0.4 || r > 9) D.help = null;
    }
    // сдваивание у кольца: только против того, кто уже забил, и не каждый раз
    const slow = hyp(h.vx, h.vy) < 1.8; if (r < 5.2 && r > 1.5 && slow) { D.heldT ??= t; if (!D.dbl && !D.tried && t - D.heldT > 0.7) { D.tried = true; if (D.rnd() < clamp(0.1 + points(on, t) * 0.018, 0.1, 0.5)) { const z = S.def.map((id) => A.get(id)).filter((x) => x !== g && !busy(x) && rd(seen(A.get(S.man.get(x.id)), 6)) < 8.2).sort((p, q) => dist(p, h) - dist(q, h))[0]; if (z) { D.dbl = { id: z.id, on, t, end: t + 2 }; note('double', { pid: z.id, on }); } } } } else D.heldT = null;
    if (D.dbl && t > D.dbl.end) D.dbl = null;
  }

  function goal(a) {
    const mid = S.man.get(a.id), M = A.get(mid), kB = reaction(a.id, true), kO = reaction(a.id, false), P = ballSeen(kO), s = S.s, r = S.rim, on = D.on === mid, m = seen(M, on ? kB : kO), b = P.on ? seen(A.get(P.on), kO) : { x: P.x, y: P.y, vx: 0, vy: 0 }, B = { x: P.x, y: P.y };
    const deep = (o) => s * (r.x - o.x), bd = deep(b), md = deep(m), ad = deep(a), rm = rd(m);
    if (P.shot) { // бросок увидел: найти своего, встать между ним и кольцом спиной к нему, потом смотреть на мяч
      if (rm < 6.3) { const near = clamp(0.62 / (rm || 1), 0, 0.6), e = { x: m.x + m.vx * 0.3, y: m.y + m.vy * 0.3 }, k = near, q = { x: mix(e.x, r.x, k), y: mix(e.y, 0, k) }; a.boxT ??= t; return { ...q, v: 6, acc: 7, face: face(a, r), look: B, dead: 0.16, touch: dist(a, m) < 1.1 ? mid : undefined, box: 1, stance: 1 }; }
      return { x: mix(m.x, r.x, 0.42), y: mix(m.y, r.y, 0.42), v: 3, face: face(a, r), look: B, dead: 0.4 };
    }
    a.boxT = null;
    const vb = b.vx * s > 0 ? b.vx * s : 0; // с какой скоростью мяч идёт к нашему кольцу
    if (bd > 10.8 || ad > bd + 0.6 && ad > 5 || ad > md + 2.2 && ad > 7.5) { // отход в защиту: сначала отрезать путь к кольцу, потом разбирать игроков
      if (on && ad < bd - 0.3) { const d = clamp(bd - 3, 6.8, 12), q = { x: s * (rimX - d), y: b.y * 0.65 }, gap = dist(a, q); return { ...q, v: clamp(Math.max(gap / Math.max(0.7, (bd - 9.5) / Math.max(2, vb)) * 1.1, vb * 0.9), 1.4, 7.2), face: face(a, b), look: b, back: gap < 5, dead: 0.4 }; }
      if (on) { const k = clamp(2 / (rd(b) || 1), 0, 0.7); return { x: mix(b.x + b.vx * 0.45, r.x, k), y: mix(b.y + b.vy * 0.45, 0, k), v: 7.8, acc: 7.5, face: face(a, b), look: b, dead: 0.2 }; }
      const ahead = md < ad, d = ahead ? Math.max(1.8, md * 0.72) : clamp(md * 0.52, 2.4, 7.6), q = { x: s * (rimX - d), y: m.y * 0.6 }, gap = dist(a, q), T = Math.max(0.6, (bd - 8) / Math.max(2.4, vb)), need = gap / T * 1.15;
      return { ...q, v: clamp(Math.max(need, Math.max(0, m.vx * s) * 0.85), 1.4, 7.6), acc: need > 4 ? 7 : undefined, face: face(a, b), look: b, back: gap < 6.5, dead: 0.5 };
    }
    if (D.dbl?.id === a.id) { const h = seen(A.get(D.dbl.on), kO), g = guardOf(D.dbl.on), k = Math.atan2(g.y - h.y, g.x - h.x) + (wrap(Math.atan2(a.y - h.y, a.x - h.x) - Math.atan2(g.y - h.y, g.x - h.x)) > 0 ? 1.25 : -1.25); return { x: h.x + Math.cos(k) * 1, y: h.y + Math.sin(k) * 1, v: 6, acc: 7, face: face(a, h), look: h, back: true, dead: 0.15, stance: 1 }; }
    if (D.help?.id === a.id) { const h = seen(A.get(D.help.on), kO), p = { x: h.x + h.vx * 0.3, y: h.y + h.vy * 0.3 }, k = clamp(1.15 / (rd(p) || 1), 0, 0.85); return { x: mix(p.x, r.x, k), y: mix(p.y, 0, k), v: 6.8, acc: 7.5, face: face(a, h), look: h, back: true, dead: 0.12, stance: 1 }; }
    const sc = D.scr.find((q) => q.done && t - q.t < 1.5 && (q.g === a.id || q.z === a.id)), d = dist(a, m);
    if (on) {
      const ux = (r.x - m.x) / (rm || 1), uy = -m.y / (rm || 1), sp = hyp(m.vx, m.vy);
      if (sc && sc.g === a.id && (sc.how === 'over' || sc.how === 'under') && t - sc.t < 0.6) { // протиснуться поверх заслона или пройти под ним
        const z = A.get(sc.pid); if (dist(a, z) < 1.7) { const k = sc.how === 'under' ? 1 : -1, q = { x: z.x + ux * k * 1.05, y: z.y + uy * k * 1.05 }, u = (t - sc.t) / 0.6; return { x: mix(q.x, m.x + ux * 1.1, u), y: mix(q.y, m.y + uy * 1.1, u), v: sc.how === 'under' ? 5 : 3.4, acc: 7, face: face(a, m), look: m, back: true, dead: 0.08, stance: 0.7 }; }
      }
      if (d > 2.5 && rm < 10) { // выход на бросающего: рывок, потом мелкие шаги и рука вверх
        if (!(t - (D.close.get(a.id) ?? -9) < 1.5)) { D.close.set(a.id, t); track.acts.push({ k: 'closeout', pid: a.id, t0: t + Math.max(0, d - 3) / 6, t1: t + d / 5 + 0.55, on: mid }); note('closeout', { pid: a.id, on: mid }); }
        const g = 1.05; return { x: m.x + ux * g + m.vx * 0.1, y: m.y + uy * g + m.vy * 0.1, v: clamp(Math.sqrt(2 * 4.4 * Math.max(0, d - 1.15)) + 0.9, 2, 7.4), acc: 7.5, face: face(a, m), look: m, back: d < 3.4, dead: 0.1, stance: d < 3 ? 1 : 0 };
      }
      const drive = (m.vx * ux + m.vy * uy) > 1.8, gap = Math.min(rm * 0.6, drive ? 1 : rm > 8.5 ? 1.8 : rm > 6.5 ? 1.3 : 1.1);
      if (!between(a, m) && drive) { const q = { x: m.x + m.vx * 0.45, y: m.y + m.vy * 0.45 }, k = clamp(0.9 / (rd(q) || 1), 0, 0.8); return { x: mix(q.x, r.x, k), y: mix(q.y, 0, k), v: 7.6, acc: 7.5, face: face(a, m), look: m, back: d < 1.9, near: 1, dead: 0.08, recover: 1 }; } // обыграли: бежать, а не семенить
      return { x: m.x + ux * gap, y: m.y + uy * gap, v: clamp(sp * 1.15 + 2.2, 2.4, 7), acc: 7.5, face: face(a, m), look: m, back: true, near: d < 2, dead: sp < 0.6 ? 0.3 : 0.1, stance: 1 };
    }
    if (sc && sc.z === a.id && !sc.away && sc.how !== 'switch') { // большой подстраховывает, пока партнёр обходит заслон
      const g = A.get(sc.g), h = seen(A.get(sc.on), kO); if (!(between(g, h) && dist(g, h) < 1.7) && S.man.get(sc.g) === sc.on) { const R0 = rd(h), k = clamp((R0 - Math.min(R0 - 1.3, 4.4)) / (R0 || 1), 0, 0.8); return { x: mix(h.x, r.x, k), y: mix(h.y, 0, k), v: 5, acc: 6.5, face: face(a, h), look: h, back: true, dead: 0.2, stance: 1 }; }
    }
    // без мяча: треугольник «мяч, я, свой». Чем дальше мяч, тем глубже подстраховка
    const db = hyp(m.x - b.x, m.y - b.y), vr = rd(b) > 0.3 ? (b.vx * (r.x - b.x) - b.vy * b.y) / rd(b) : 0, hot = vr > 2 && rd(b) < 8 ? 0.1 : 0, k = 0.16 + 0.36 * clamp((db - 3.8) / 6.5, 0, 1) + hot + (a.p.H > 2.06 && rm < 5 ? 0.08 : 0);
    let x = mix(m.x, r.x, k), y = mix(m.y, r.y, k); const sh = 0.12 + 0.14 * clamp((db - 5) / 5, 0, 1); x = mix(x, b.x, sh * 0.7); y = mix(y, b.y, sh);
    { const q = hyp(x - m.x, y - m.y), mx = 4.5; if (q > mx) { x = m.x + (x - m.x) * mx / q; y = m.y + (y - m.y) * mx / q; } }
    if (rm < 2.2) { const q = clamp(0.75 / (rm || 1), 0, 0.5); x = mix(m.x, r.x, q); y = mix(m.y, r.y, q); }
    const e = hyp(a.x - x, a.y - y), sp = hyp(m.vx, m.vy), fm = face(a, m), fb = face(a, b);
    return { x, y, v: clamp(sp * 1.0 + e * 1.3, 1.2, 6.4), face: wrap(fm + wrap(fb - fm) * (dist(a, b) < 3.6 ? 0.9 : 0.55)), look: Math.sin(t * 3.1 + Number(a.id) % 7) > 0.62 ? m : b, back: true, dead: 0.45, stance: 0.55 };
  }
  return { begin, step, goal, screen, state: () => D };
}

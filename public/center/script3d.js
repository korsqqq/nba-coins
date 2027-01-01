// Сценарий четверти из записи движка. Тот же вид, что у script2d, поэтому контроллеру всё равно, какой режим на экране.
import { gameAt } from './engine/timeline.js';
import { ballAt } from './engine/ball.js';
import { program } from './engine/story.js';
import { lastAt, find } from './script.js';
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export function script3d(seg, feed) {
  const { tl, track, story } = seg, ev = story.ev.map((e) => ({ id: e.id, t: e.t, e })), at = seg.sceneIdx;
  const playOf = (t) => track.plays.findLast((p) => t > p.t0 - 1e-6 && t <= p.t1 + 0.15);
  const startOf = (id) => { const x = ev[find(s, id)]; if (!x) return 0; const sc = tl.scenes[at(x.t - 0.02)], p = playOf(x.t); return Math.max(0, p ? Math.max(p.t0, x.t - 7) : sc.type === 'ft' ? sc.t0 : x.t - 1.2); };
  const tAt = (g) => { const k = tl.knots, i = k.findIndex((q) => q[1] >= g - 0.01); if (i <= 0) return 0; const a = k[i - 1], b = k[i]; return a[0] + (b[0] - a[0]) * clamp((g - a[1]) / Math.max(1e-6, b[1] - a[1]), 0, 1); };
  function clips(show) {
    const end = seg.wait ? tl.scenes.at(-1).t0 : tl.T;
    if (show === 'key') return ev.filter((x) => feed.index.get(x.id)?.key).flatMap((x) => { const p = playOf(x.t), c = { t0: Math.max(p?.t0 ?? 0, x.t - 9), t1: x.t + 1.9, rate: 1, e: x.e }; return [c, ...(feed.index.get(x.id).weight >= 3.6 ? [{ t0: Math.max(p?.t0 ?? 0, x.t - 3.2), t1: x.t + (x.e.blk ? 0.7 : 1.1), rate: 0.5, replay: true, e: x.e }] : [])]; });
    const l = program('full', tl, track, story, true); if (seg.wait) { const k = l.findLastIndex((c) => !c.replay && c.t0 < end); l.length = k + 1; if (k < 0) return [{ t0: 0, t1: tl.T, rate: 1 }]; l[k].t1 = tl.T; } else if (!seg.over) { const k = l.findLastIndex((c) => !c.replay); if (k >= 0) l[k].t1 = Math.min(l[k].t1, tl.scenes.at(-1).t0 + 3.5); } return l;
  }
  const same = (n, t, u) => { // одна и та же картинка в двух расчётах?
    const a = track.sceneAt(t).five.flat(), b = n.seg.track.sceneAt(u).five.flat(); if (a.some((id) => !b.includes(id))) return false;
    for (const d of [0, 0.35]) { const p = ballAt(track, t + d).p, q = ballAt(n.seg.track, u + d).p; if (Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) > 0.3) return false; if (a.some((id) => { const x = track.at(id, t + d), y = n.seg.track.at(id, u + d); return Math.hypot(x.x - y.x, x.y - y.y) > 0.12; })) return false; } return true;
  };
  const s = { kind: '3d', q: seg.q, seg, T: tl.T, edge: seg.edge, wait: seg.wait, ended: seg.ended, ev, gameAt: (t) => gameAt(tl, t), tAt, startOf, clips,
    // лишняя пауза: сколько секунд можно пропустить. Мелкие скачки не делаем, расстановку перед вводом показываем
    skip: (t, over) => { const c = tl.scenes[at(t)]; if (c.type !== 'dead' || c.wait || c.final || t < c.t0 + 1.3) return 0; const d = Math.min(over, c.t1 - 1.4 - t); return d > 0.8 ? d : 0; },
    quiet: (t) => tl.scenes[at(t)].type === 'dead' && t > tl.scenes[at(t)].t0 + 1.2,
    map(next, t) {
      for (let i = lastAt(s, t); i >= 0; i--) { const k = find(next, ev[i].id); if (k < 0) continue; let u = next.ev[k].t + (t - ev[i].t); const b = next.ev[k + 1]; if (b && u > b.t - 0.3) u = Math.max(next.ev[k].t, Math.min(b.t - 0.3, next.startOf(b.id))); u = Math.min(u, next.T - 0.05); return { t: u, smooth: same(next, t, u) }; }
      const u = Math.min(t, next.ev[0]?.t ?? next.T); return { t: u, smooth: same(next, t, u) };
    } };
  return s;
}

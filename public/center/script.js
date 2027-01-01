// Сценарий четверти: когда по времени показа происходит каждое событие. У 2D он свой, у 3D строится из записи движка.
// Общий вид: { q, T, edge, wait, ev: [{ id, t, t0, t1 }], gameAt(t), tAt(g), clips(show) }. Время t в секундах от начала четверти.
import { mark, periodStart, periodLen } from './feed.js';
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
// номер последнего события, которое уже произошло к моменту t (−1: ещё ни одного)
export const lastAt = (s, t) => { let a = 0, b = s.ev.length; while (a < b) { const m = (a + b) >> 1; if (s.ev[m].t <= t + 1e-6) a = m + 1; else b = m; } return a - 1; };
export const find = (s, id) => (s.byId ??= new Map(s.ev.map((x, i) => [x.id, i]))).get(id) ?? -1;

// сколько секунд занимает сцена: [до результата, после]
export const flight = (e) => clamp(0.72 + (e.distance ?? 4) * 0.055, 0.72, 1.5);
function length(e, prev) {
  if (e.type === 'shot') return [(['dunk', 'oop', 'tipdunk', 'tip'].includes(e.subtype) ? 1.15 : 0.95 + flight(e)) + (e.assist ? 0.35 : 0), e.blocked ? 0.9 : e.made ? (e.points === 3 || e.subtype === 'dunk' ? 1.5 : 1.15) : 0.55];
  if (e.type === 'ft') return [1.25, 0.65];
  if (e.type === 'reb') return e.team && prev?.type === 'ft' && prev.n < prev.of ? [0, 0] : [0.45, 0.6];
  if (e.type === 'sub') return prev?.type === 'sub' ? [0.1, 0.6] : [0.2, 0.9];
  return { jump: [0.9, 1.1], to: [0.5, 1.1], foul: [0.3, 1.2], timeout: [0.3, 1.9], end: [0.4, 2.4], over: [0.2, 3], review: [0.3, 1.6] }[e.type] ?? [0.2, 1.1];
}
export function script2d(feed, q) {
  const list = feed.events.filter((e) => e.period === q), g0 = periodStart(q), last = feed.periods.at(-1) === q; let t = 0.6;
  const ev = list.map((e, i) => { const [a, b] = length(e, list[i - 1]), x = { id: e.eventId, e, t0: t, t: t + a, t1: t + a + b }; t = x.t1; return x; });
  const ended = list.some((e) => e.type === 'end' || e.type === 'over'), wait = last && !feed.final && !ended;
  const gameAt = (x) => { const i = lastAt(s, x), a = ev[i], b = ev[i + 1], from = a ? a.e.gameTime : g0; if (!b) return from; const u0 = a?.t ?? 0; return from + Math.max(0, b.e.gameTime - from) * clamp((x - u0) / Math.max(0.05, b.t - u0), 0, 1); };
  const tAt = (g) => { const i = ev.findIndex((x) => x.e.gameTime >= g - 0.05); return i < 0 ? t : ev[i].t0; };
  const s = { kind: '2d', q, T: t + 0.2, edge: t, wait, ended, ev, gameAt, tAt, startOf: (id) => ev[find(s, id)]?.t0 ?? 0, clips: (show) => (show === 'key' ? ev.filter((x) => x.e.key).map((x) => ({ t0: x.t0, t1: x.t1 + 0.25, rate: 1 })) : [{ t0: 0, t1: t + 0.2, rate: 1 }]),
    // куда попадёт момент t в новом сценарии и незаметна ли замена
    map(next, x) { const i = ev.findIndex((y) => x < y.t1), cur = ev[i < 0 ? ev.length - 1 : i]; if (!cur) return { t: 0, smooth: true };
      const k = find(next, cur.id); if (k >= 0) { const n = next.ev[k]; return { t: n.t0 + Math.min(x - cur.t0, n.t1 - n.t0 + (i < 0 ? 0 : -1e-3)), smooth: x >= cur.t1 - 1e-3 || x <= cur.t0 || mark(n.e) === mark(cur.e) }; }
      for (let j = (i < 0 ? ev.length : i) - 1; j >= 0; j--) { const n = next.ev[find(next, ev[j].id)]; if (n) return { t: n.t1, smooth: x >= cur.t1 - 1e-3 }; } return { t: 0, smooth: false }; } };
  return s;
}
// позиция на общей шкале матча и обратно: её видит зритель, она одинакова для 2D и 3D
export const gameSpan = (feed) => { const n = Math.max(4, feed.period, ...feed.periods); return periodStart(n) + periodLen(n); };

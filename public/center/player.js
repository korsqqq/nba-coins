/* Контроллер воспроизведения: один на 2D и 3D. Не знает ни об экране, ни о сети, поэтому проверяется отдельно.
   Трое часов:
   – часы матча: значения ESPN в событиях, никогда не меняются;
   – время сцены t: своё в каждой четверти и у каждого сценария;
   – время зрителя: скорость, пауза, повтор, перемотка.
   Отдельно хранится настоящее время событий (wallTime) и время получения: по ним считается задержка. */
import { lastAt, find } from './script.js';
// запас до последнего события, с которого начинаем догонять, и насколько быстро. 3D: сцене нужно продолжение, 2D показывает сразу
export const LIVE = { '2d': { buffer: 0, slack: 6, push: 0.09, maxRate: 2, hard: 40, back: 9 }, '3d': { buffer: 20, slack: 3, push: 0.02, maxRate: 1.12, hard: 45, back: 20 } };
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

export function makePlayer({ need: request = () => {}, cut = () => {}, now = () => Date.now() } = {}) {
  const P = { mode: '2d', show: 'full', q: null, t: 0, playing: true, speed: 1, live: false, loop: null, want: null, phase: 'load', feed: null, jumps: 0, waits: 0, target: 60 };
  const scripts = { '2d': new Map(), '3d': new Map() }, pending = { '2d': new Map(), '3d': new Map() }; let clip = 0;
  // одну и ту же четверть по одним и тем же данным просим один раз
  let asked = ''; const need = (q, pre) => { const k = `${P.mode}|${q}|${P.feed.events.length}`; if (k !== asked) { asked = k; request(q, pre); } };
  const cur = () => scripts[P.mode].get(P.q) ?? null, L = () => LIVE[P.mode];
  P.script = cur; P.scriptOf = (mode, q) => scripts[mode].get(q) ?? null; P.pending = () => pending[P.mode].has(P.q);
  P.index = () => { const s = cur(); return s ? lastAt(s, P.t) : -1; };
  // последнее событие, которое зритель уже увидел, по номеру в ленте
  P.event = () => { const s = cur(); if (!s) return null; const i = lastAt(s, P.t); return i >= 0 ? P.feed.index.get(s.ev[i].id) ?? null : null; };
  P.shown = () => { const s = cur(), k = s ? lastAt(s, P.t) : -1; if (k >= 0) { s.top ??= s.ev.reduce((l, x) => (l.push(Math.max(l.at(-1) ?? -1, P.feed.index.get(x.id)?.i ?? -1)), l), []); return s.top[k]; } const first = P.feed?.events.findIndex((x) => x.period === P.q) ?? -1; return first < 0 ? -1 : first - 1; };
  P.game = () => { const s = cur(); return s ? s.gameAt(P.t) : 0; };
  P.edge = () => P.feed?.periods.at(-1) ?? 1;

  P.setFeed = (feed) => { P.feed = feed; if (P.q === null && feed.periods.length) P.start(); };
  P.start = () => { const f = P.feed; if (!f.periods.length) return; if (f.final) P.go({ q: f.periods[0], t: 0 }); else P.goLive(); };
  // новый расчёт четверти. Если она сейчас на экране, ждём момента, когда замена не видна
  P.setScript = (s, mode = s.kind) => {
    if (mode === P.mode && s.q === P.q && scripts[mode].has(s.q) && !P.want) { pending[mode].set(s.q, s); adopt(); } else { scripts[mode].set(s.q, s); pending[mode].delete(s.q); }
    settle();
  };
  P.drop = (mode) => { asked = ''; scripts[mode].clear(); pending[mode].clear(); };
  function adopt(force = false) {
    const s = cur(), n = pending[P.mode].get(P.q); if (!s || !n || P.loop) return false;
    let m = s.map(n, P.t); const edge = P.t >= s.edge - 0.02;
    // дошли до края и ждали: продолжаем с места, где остановились, и не раньше, чем наберётся запас. Тогда следующая порция успеет прийти
    if (!m.smooth && edge && s.wait && s.kind === '3d' && P.live) { m = s.map(n, Math.min(P.t, s.edge)); const a = ahead(n, m.t); if (a !== null && a < P.target - 4 && P.idle < 75) return false; } // несовпавшую картинку меняем из паузы в паузу и только когда запас подходит к концу: позже расчёты часто сходятся сами
    if (!m.smooth && !edge && !force && !(s.quiet?.(P.t) && n.quiet?.(m.t) && s.edge - P.t < 20)) return false;
    scripts[P.mode].set(P.q, n); pending[P.mode].delete(P.q); P.t = m.t; clip = clipAt(n, P.t); if (!m.smooth) { P.cuts = (P.cuts ?? 0) + 1; cut('update'); } return true;
  }
  const clipAt = (s, t) => { const l = (s.cl ??= {})[P.show] ??= s.clips(P.show); let k = l.findIndex((c) => !c.replay && t >= c.t0 - 1e-6 && t < c.t1); if (k < 0) k = l.findIndex((c) => !c.replay && c.t0 >= t); return k; };
  const clips = (s) => (s.cl ??= {})[P.show] ??= s.clips(P.show);

  // переход: { q, t | id | g | edge }. Если четверть ещё считается, запоминаем и ждём
  P.go = (to) => { P.loop = null; P.want = to; settle(); if (P.want) { P.q = to.q; P.phase = 'load'; need(to.q); } };
  function settle() {
    const w = P.want; if (!w) return; const s = pending[P.mode].get(w.q) ?? scripts[P.mode].get(w.q); if (!s) return;
    scripts[P.mode].set(w.q, s); pending[P.mode].delete(w.q); P.want = null; P.q = w.q; let t = w.t ?? 0;
    if (w.id) { const i = find(s, w.id); if (i < 0) t = w.g !== undefined ? s.tAt(w.g) : 0; else if (w.lead) t = s.startOf(w.id); else { const a = s.ev[i].t, b = s.ev[i + 1]?.t ?? s.edge; t = clamp(w.g !== undefined ? s.tAt(w.g) : a, a, Math.max(a, b - 0.05)); } }
    else if (w.g !== undefined) t = s.tAt(w.g);
    if (w.edge || P.live && s.wait) { const e = Math.max(0, s.edge - L().back); t = w.edge ? (join(s) ?? e) : Math.min(t, Math.max(join(s) ?? e, 0)); }
    P.t = clamp(t, 0, s.T); clip = clipAt(s, P.t); if (P.show === 'key' && !P.live && clip < 0) clip = clips(s).length; P.phase = 'play'; cut('seek');
  }
  P.canLive = () => Boolean(P.feed && !P.feed.final && P.feed.periods.length);
  P.goLive = () => { if (!P.canLive()) return; P.live = true; P.playing = true; P.speed = 1; P.go({ q: P.edge(), edge: true }); };
  const manual = () => { P.live = false; };
  P.seek = (to) => { manual(); P.go(to); };
  P.seekGame = (g) => { const f = P.feed, q = f.periods.findLast((n) => g >= (n <= 4 ? (n - 1) * 720 : 2880 + (n - 5) * 300)) ?? f.periods[0]; P.seek({ q, g }); };
  P.seekEvent = (id) => { const e = P.feed.index.get(id); if (e) { P.seek({ q: e.period, id, lead: true, g: e.gameTime }); P.playing = true; } };
  const SCENE = new Set(['shot', 'to', 'jump', 'end', 'over', 'timeout']), stop = (e) => SCENE.has(e.type) || e.type === 'ft' && e.n === 1;
  P.step = (d) => {
    const l = P.feed.events, s = cur(), k = P.shown(); let i;
    if (d > 0) i = l.findIndex((e) => e.i > k && stop(e)); else { const e = l.findLast((x) => x.i <= k && stop(x)), x = e && s?.ev[find(s, e.eventId)], fresh = x && e.period === P.q && P.t - x.t < 2.2; i = l.findLast((y) => y.i < (fresh ? e.i : (e?.i ?? 0) + 1) && stop(y))?.i ?? 0; }
    if (i >= 0 && l[i]) P.seekEvent(l[i].eventId); else if (d > 0 && P.canLive()) P.goLive();
  };
  // повтор последнего эпизода: один раз замедленно, затем возврат туда, где были
  P.replay = () => {
    if (P.loop) return back(); const s = cur(); if (!s) return; const k = P.shown(), e = P.feed.events.findLast((x) => x.i <= k && x.period === P.q && (x.type === 'shot' || x.type === 'ft' || x.type === 'to')); if (!e) return;
    const x = s.ev[find(s, e.eventId)]; if (!x) return; P.loop = { t0: Math.max(0, s.startOf(e.eventId), x.t - 7), t1: Math.min(s.T, (s.kind === '3d' ? x.t + 1.1 : x.t1)), rate: 0.6, id: e.eventId, back: { t: P.t, playing: P.playing }, since: now() }; P.t = P.loop.t0; P.playing = true; cut('replay');
  };
  function back() { const l = P.loop; P.loop = null; P.t = l.back.t; P.playing = l.back.playing; cut('seek'); }
  P.setShow = (v) => { P.show = v; if (v === 'key') manual(); const s = cur(); if (s) { clip = clipAt(s, P.t); if (v === 'key') { if (clip < 0) nextQuarter(); else P.t = Math.max(P.t, clips(s)[clip].t0); } } };
  P.setMode = (mode) => { // событие, игровое время, скорость и пауза сохраняются
    if (mode === P.mode) return; const e = P.event(), g = P.game(), q = P.q; P.loop = null; P.mode = mode; P.go(e ? { q, id: e.eventId, g } : { q, g });
  };
  P.setSpeed = (v) => { P.speed = v; if (v < 1) manual(); };
  P.toggle = () => { if (P.phase === 'end' && !P.playing) { P.go({ q: P.feed.periods[0], t: 0 }); P.playing = true; return; } P.playing = !P.playing; if (!P.playing) manual(); };

  function nextQuarter() {
    const n = P.feed.periods.find((x) => x > P.q);
    if (n) { const s = P.show === 'key' && scripts[P.mode].get(n); P.go(s ? { q: n, t: clips(s)[0]?.t0 ?? s.T } : { q: n, t: 0 }); return true; }
    P.phase = P.feed.final ? 'end' : 'wait'; if (P.feed.final) P.playing = false; return false;
  }
  const wall = (s, i) => P.feed.index.get(s.ev[i]?.id)?.wallTime ?? null;
  // 3D: с какой задержкой от жизни покажем следующее событие, если идти без остановок
  const ahead = (s, t) => { const i = lastAt(s, t) + 1, w = wall(s, i); return w === null ? null : (now() - w) / 1000 + s.ev[i].t - t; };
  // 3D: место в четверти, с которого задержка сразу будет нужной. 2D показывает последнее сразу
  function join(s) {
    if (s.kind !== '3d' || !s.ev.length || wall(s, s.ev.length - 1) === null) return null;
    for (let i = s.ev.length - 1; i >= 0; i--) { const a = (now() - wall(s, i)) / 1000, prev = s.ev[i - 1]?.t ?? -1e9; if (a >= P.target) return clamp(s.ev[i].t + Math.min(a - P.target, (s.ev[i + 1]?.t ?? s.T) - s.ev[i].t - 0.05), 0, s.T - 0.05); if (s.ev[i].t - (P.target - a) >= prev) return s.ev[i].t - (P.target - a); } return 0;
  }
  // задержка складывается из задержки ESPN, времени расчёта и запаса на следующую порцию. Вместе 45–90 секунд
  P.setSource = (lag, calc = 0) => { P.target = clamp(lag + calc + 24, 45, 90); };
  P.lag = () => { const s = cur(); return s ? s.edge - P.t : 0; };
  // когда это случилось на самом деле: между событиями ESPN считаем плавно
  P.wallAt = () => { const s = cur(); if (!s) return null; const i = lastAt(s, P.t), w = (k) => P.feed.index.get(s.ev[k]?.id)?.wallTime ?? null, a = w(i), b = w(i + 1); if (a === null) return b; if (b === null) return a + (P.t - s.ev[i].t) * 1000; return a + (b - a) * clamp((P.t - s.ev[i].t) / Math.max(0.05, s.ev[i + 1].t - s.ev[i].t), 0, 1); };
  P.delay = () => { if (!P.live || P.phase !== 'play') return null; const w = P.wallAt(); if (w === null) return null; const d = (now() - w) / 1000; return d >= 0 && d < 900 ? d : null; };

  P.tick = (dt) => { P.idle = P.phase === 'wait' ? (P.idle ?? 0) + dt : 0; step(dt); };
  const step = (dt) => {
    if (!P.feed || P.q === null) return; if (P.want) { P.phase = 'load'; settle(); return; }
    let s = cur(); if (!s) return; if (!P.playing) { if (pending[P.mode].has(P.q)) adopt(); return; }
    if (P.loop) { P.t += dt * P.loop.rate * P.speed; if (P.t >= P.loop.t1) back(); return; }
    if (pending[P.mode].has(P.q)) { adopt(); s = cur(); }
    if (s.T - P.t < 40 && s.ended) { const n = P.feed.periods.find((x) => x > P.q); if (n && !scripts[P.mode].has(n)) need(n, true); }
    const live = P.live || s.wait && s.edge - P.t < 2, o = L();
    if (!P.live && s.wait && P.t >= s.edge - 0.05 && P.show === 'full') P.live = P.speed >= 1 || P.live; // догнали сами
    if (live && P.show === 'full') {
      const next = P.feed.periods.at(-1) > P.q;
      if (P.live && s.kind === '3d') { // держим постоянную задержку по настоящим часам
        const a = ahead(s, P.t), end = P.t >= s.T - 0.06, n = P.q + 1;
        if (end && !s.wait) { if (!next) return void nextQuarter(); const z = scripts['3d'].get(n); P.phase = 'wait'; if (!z) return need(n, true); if (z.ev.length && (now() - wall(z, 0)) / 1000 + z.ev[0].t >= P.target) P.go({ q: n, edge: true }); return; }
        if (a !== null) { const over = a - P.target; if (over > o.hard) { const t = join(s); if (t > P.t + 5) { P.t = t; P.jumps++; cut('skip'); return; } } const d = over > 1.5 ? s.skip(P.t, over) : 0; if (d > 0) { P.t += d; cut('skip'); return; }
          P.t += dt * (over > o.slack ? Math.min(o.maxRate, 1 + (over - o.slack) * o.push) : over < -3 && (s.quiet(P.t) || P.t < 1.3) ? (over < -10 ? 0.12 : 0.3) : 1); P.phase = 'play'; return; }
        P.t = Math.min(P.t + dt, lastAt(s, P.t) < 0 ? Math.max(P.t, Math.min(1.2, s.T - 0.02)) : s.T - 0.02); P.phase = s.wait && P.t >= s.edge - 1e-6 ? 'wait' : 'play'; if (P.phase === 'wait') { P.waits += dt; if (pending['3d'].has(P.q)) adopt(true); } return;
      }
      const lag = s.edge - P.t;
      if (P.live && lag > o.hard && !next && s.wait) { const t = s.edge - o.back; if (t > P.t) { P.t = t; P.jumps++; cut('skip'); return; } }
      const over = lag - o.buffer, rate = P.live ? Math.max(P.speed, clamp(1 + (over - o.slack) * o.push, 1, next ? 2 : o.maxRate)) : P.speed, t = P.t + dt * rate;
      if (!s.wait) { P.t = Math.min(t, s.T); P.phase = 'play'; if (t >= s.T) nextQuarter(); return; }
      P.t = Math.min(t, s.T - 0.02); const idle = P.t >= s.edge - 1e-6; P.phase = idle ? 'wait' : 'play'; if (idle) { P.waits += dt; if (pending[P.mode].has(P.q)) adopt(true); } return;
    }
    /* запись: идём по программе показа */
    const l = clips(s), c = l[clip]; if (!c) { if (!nextQuarter() && s.wait) P.phase = 'wait'; return; }
    P.phase = 'play'; P.clip = c; P.t += dt * c.rate * P.speed; if (P.t < c.t1) return;
    const n = l[++clip]; if (n) { if (n.replay) cut('replay'); else if (c.replay || n.t0 - c.t1 > 1) cut('skip'); P.t = n.t0; } else { P.t = Math.min(c.t1, s.T); nextQuarter(); }
  };
  P.replaying = () => Boolean(P.loop || !P.live && P.clip?.replay && P.t >= P.clip.t0 && P.t <= P.clip.t1 && P.phase === 'play');
  return P;
}

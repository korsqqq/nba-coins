// 2D Arena: площадка сверху на Canvas. Картинка зависит только от сценария и времени t, поэтому перемотка и повтор точны.
// Точки бросков настоящие (ESPN). Всё, чего ESPN не даёт (место паса, подбора без точки), рисуется пунктиром: это условно.
import { lastAt, flight, find } from './script.js';
import { attacks, COURT } from './engine/data.js';
const { L, W, rimX } = COURT, TAU = Math.PI * 2, LIFT = 0.34, FTM = 0.3048, PX = 34, PY = 19.6;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v)), mix = (a, b, u) => a + (b - a) * u, ss = (a, b, v) => { const u = clamp((v - a) / (b - a), 0, 1); return u * u * (3 - 2 * u); }, out = (u) => 1 - (1 - clamp(u, 0, 1)) ** 3;
const hash = (s) => { let h = 2166136261; for (const c of String(s)) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return ((h >>> 0) % 1e4) / 1e4; };
const rgb = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)), lum = (c) => { const [r, g, b] = rgb(c); return (0.3 * r + 0.6 * g + 0.1 * b) / 255; }, rgba = (c, a) => `rgba(${rgb(c).join()},${a})`;
const far = (a, b) => { const p = rgb(a), q = rgb(b); return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]); };
// цвет команды на тёмном: яркий из двух, у гостей другой, если команды похожи
export function accents(teams) {
  const pick = (t) => { const l = [t.color, t.alt].filter((c) => lum(c) > 0.16 && lum(c) < 0.93); return l.length ? l : ['#7f9cff']; }, h = pick(teams[0]), a = pick(teams[1]); let best = [h[0], a[0]], s = -1;
  h.forEach((x, i) => a.forEach((y, k) => { const v = Math.min(far(x, y), 150) - (i + k) * 22; if (v > s) { s = v; best = [x, y]; } })); if (far(...best) < 70) best[1] = '#eef1fb'; return best;
}
export const pos = (e) => (e.coordinates ? { x: attacks(e.side, e.period) * (rimX - e.coordinates.y * FTM), y: attacks(e.side, e.period) * (e.coordinates.x - 25) * FTM } : null);

/* ---------- паркет: рисуется один раз ---------- */
function floor(team, accent, S) {
  const c = document.createElement('canvas'); c.width = PX * S; c.height = PY * S; const x = c.getContext('2d'); let a = 7; const r = () => { a = (a * 1664525 + 1013904223) >>> 0; return a / 4294967296; };
  x.fillStyle = '#b98449'; x.fillRect(0, 0, c.width, c.height); const ph = 0.1 * S;
  for (let j = 0; j * ph < c.height; j++) for (let p = -r() * 2 * S; p < c.width;) { const w = (1 + r() * 1.8) * S; x.fillStyle = `hsl(${29 + r() * 6} ${44 + r() * 12}% ${53 + (r() - 0.5) * 9}%)`; x.fillRect(p, j * ph, w - 0.9, ph - 0.8); x.fillStyle = `rgba(70,38,10,${0.03 + r() * 0.06})`; for (let q = 0; q < 3; q++) x.fillRect(p + r() * w * 0.4, (j + r()) * ph, w * 0.6 * r(), 1); p += w; }
  x.translate(c.width / 2, c.height / 2); x.scale(S, S); const line = '#fdf8ee', arc = Math.acos(2.72 / 7.24), three = (s) => { x.moveTo(s * L / 2, -6.71); x.lineTo(s * (rimX - 2.72), -6.71); x.arc(s * rimX, 0, 7.24, s > 0 ? Math.PI + arc : -arc, s > 0 ? Math.PI - arc : arc, s > 0); x.lineTo(s * L / 2, 6.71); };
  x.globalAlpha = 0.95; x.fillStyle = team.color; x.beginPath(); x.rect(-PX / 2, -PY / 2, PX, PY); x.rect(L / 2, -W / 2, -L, W); x.fill('evenodd');
  for (const s of [1, -1]) { x.globalAlpha = 0.13; x.fillStyle = '#3a1c05'; x.beginPath(); three(s); x.fill(); x.globalAlpha = 0.88; x.fillStyle = team.color; x.fillRect(s > 0 ? L / 2 - 5.79 : -L / 2, -2.44, 5.79, 4.88); }
  x.globalAlpha = 1; x.strokeStyle = line; x.lineWidth = 0.07; x.strokeRect(-L / 2, -W / 2, L, W); x.beginPath(); x.moveTo(0, -W / 2); x.lineTo(0, W / 2); x.stroke(); for (const q of [1.83, 0.61]) { x.beginPath(); x.arc(0, 0, q, 0, 7); x.stroke(); }
  for (const s of [1, -1]) { const e = s > 0 ? L / 2 - 5.79 : -L / 2 + 5.79; x.strokeRect(s > 0 ? e : -L / 2, -2.44, 5.79, 4.88); x.beginPath(); three(s); x.stroke(); x.beginPath(); x.arc(e, 0, 1.83, s > 0 ? Math.PI / 2 : -Math.PI / 2, s > 0 ? Math.PI * 1.5 : Math.PI / 2); x.stroke(); x.save(); x.setLineDash([0.28, 0.22]); x.beginPath(); x.arc(e, 0, 1.83, s > 0 ? -Math.PI / 2 : Math.PI / 2, s > 0 ? Math.PI / 2 : Math.PI * 1.5); x.stroke(); x.restore();
    x.beginPath(); x.arc(s * rimX, 0, 1.22, s > 0 ? Math.PI / 2 : -Math.PI / 2, s > 0 ? Math.PI * 1.5 : Math.PI / 2); x.stroke(); for (const q of [2.13, 2.44, 3.35, 4.27, 5.18]) for (const y of [1, -1]) { x.beginPath(); x.moveTo(s * (L / 2 - q), y * 2.44); x.lineTo(s * (L / 2 - q), y * 2.62); x.stroke(); } for (const y of [1, -1]) { x.beginPath(); x.moveTo(s * (L / 2 - 8.53), (y * W) / 2); x.lineTo(s * (L / 2 - 8.53), y * (W / 2 - 0.9)); x.stroke(); } }
  const word = (t, px, py, rot, h) => { x.save(); x.translate(px, py); x.rotate(rot); x.scale(0.01, 0.01); x.font = `900 ${h * 100}px "Arial Black", Arial, sans-serif`; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillStyle = lum(team.color) > 0.6 ? '#1b2145' : accent; x.fillText(t, 0, 0); x.restore(); };
  x.globalAlpha = 0.9; word(String(team.name).toUpperCase(), L / 2 + 0.95, 0, -Math.PI / 2, 1); word(String(team.name).toUpperCase(), -L / 2 - 0.95, 0, Math.PI / 2, 1); x.globalAlpha = 1;
  const g = x.createRadialGradient(0, 0, 4, 0, 0, 19); g.addColorStop(0, 'rgba(255,240,210,.16)'); g.addColorStop(0.55, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(6,8,24,.5)'); x.fillStyle = g; x.fillRect(-PX / 2, -PY / 2, PX, PY); return c;
}

/* ---------- геометрия эпизодов ---------- */
function plan(script) { // у каждого события: где мяч был, куда летит, кто рядом
  if (script.geo) return script.geo; let at = { x: 0, y: 0 }, poss = 0; const G = [], ev = script.ev, near = (i) => { for (let k = i + 1; k < Math.min(ev.length, i + 5); k++) if (ev[k].e.type === 'reb') return ev[k]; else if (ev[k].e.type === 'shot') return null; return null; };
  ev.forEach((x, i) => {
    const e = x.e, h = hash(e.eventId), dir = e.side >= 0 ? attacks(e.side, e.period) : 1, rim = { x: dir * rimX, y: 0 }, g = { from: at, rim, dir, known: Boolean(e.coordinates) };
    if (e.type === 'shot') {
      g.at = pos(e) ?? { x: dir * (rimX - 5), y: dir * (h - 0.5) * 6 }; poss = dir;
      if (e.assist) { const k = Math.atan2(g.at.y, g.at.x - rim.x) + (h < 0.5 ? 1 : -1) * (0.7 + h * 0.5), d = clamp(Math.hypot(g.at.x - rim.x, g.at.y) * 0.5 + 4.2, 4.5, 8.2); g.pass = { x: clamp(rim.x + Math.cos(k) * d, -13, 13), y: clamp(Math.sin(k) * d, -6.8, 6.8) }; }
      if (!e.made) { const r = near(i), rp = r?.e.coordinates ? pos({ ...r.e, side: e.side }) : null, k = Math.atan2(g.at.y, rim.x - g.at.x) + (h - 0.5) * 2.2; g.land = rp && Math.hypot(rp.x - rim.x, rp.y) < 9 ? rp : { x: rim.x - dir * Math.cos(k) * (1.2 + h * 1.6), y: -Math.sin(k) * (1.2 + h) }; g.landKnown = Boolean(rp); at = g.land; } else at = { x: rim.x - dir * 0.2, y: 0 };
      if (e.blocked) { const d = Math.hypot(rim.x - g.at.x, g.at.y) || 1, s = Math.min(0.8, d * 0.5), ux = (rim.x - g.at.x) / d, uy = -g.at.y / d, q = d < 2.5 ? Math.sign(g.at.y || h - 0.5) * -1 : 0; g.hit = { x: g.at.x + ux * s, y: g.at.y + uy * s }; g.side = q ? { x: g.at.x - dir * 0.3, y: g.at.y + q * 2 } : { x: g.at.x + ux * 1.9, y: g.at.y + uy * 1.9 }; } // блокирующий рядом, не поверх
    } else if (e.type === 'ft') { g.at = { x: dir * (rimX - 4.19), y: 0 }; const k = h * 3 - 1.5; g.land = { x: rim.x - dir * (1.1 + h), y: k }; at = e.made ? { x: rim.x - dir * 0.2, y: 0 } : g.land; }
    else if (e.type === 'reb') { const p = ev[i - 1], own = p?.e.type === 'shot' || p?.e.type === 'ft' ? G[i - 1] : null; g.at = own?.land ?? at; g.known = Boolean(own?.landKnown); at = g.at; }
    else if (e.type === 'jump') { g.at = { x: 0, y: 0 }; at = g.at; }
    else if (e.type === 'to' || e.type === 'foul') { const shotSide = e.type === 'foul' && !['offensive'].includes(e.subtype) ? 1 - e.side : e.side, d = e.side >= 0 ? attacks(shotSide, e.period) : poss || 1; g.at = e.coordinates ? { x: d * (rimX - e.coordinates.y * FTM), y: d * (e.coordinates.x - 25) * FTM } : { ...at }; g.dir = d; if (e.type === 'to') at = g.at; }
    else { g.at = at; g.dir = poss || 1; if (e.type === 'end' || e.type === 'timeout') at = { x: 0, y: 0 }; }
    G.push(g);
  }); return (script.geo = G);
}
// мяч в сцене: место, высота, оборот
function ballIn(x, g, t) {
  const e = x.e, dur = x.t1 - x.t0, u = t - x.t0;
  if (e.type === 'shot' || e.type === 'ft') {
    const quick = ['dunk', 'oop', 'tipdunk', 'tip'].includes(e.subtype), F = e.type === 'ft' ? 0.85 : quick ? 0.42 : flight(e), rel = x.t - F, d = Math.hypot(g.rim.x - g.at.x, g.rim.y - g.at.y), set = g.pass ? 0.5 : 0.32;
    if (t < rel) { const src = g.pass ?? g.from, k = ss(0, set, u), hop = Math.sin(Math.PI * k) * (g.pass ? 0.9 : 0.35); if (u < set) return { x: mix(src.x, g.at.x, k), y: mix(src.y, g.at.y, k), z: 1.1 + hop, r: u * 5 }; const w = ss(rel - 0.34, rel, t), hold = e.type === 'ft' ? Math.abs(Math.sin((t - x.t0 - set) * 7)) * (1 - w) : 0; return { x: g.at.x, y: g.at.y, z: mix(1.1 - hold * 0.9, 2.25, w), r: 0, held: true }; }
    if (e.blocked) { if (t < x.t) { const k = (t - rel) / F; return { x: mix(g.at.x, g.hit.x, k), y: mix(g.at.y, g.hit.y, k), z: 2.25 + k * 0.75, r: k * 3, fly: true }; } const k = clamp((t - x.t) / (x.t1 - x.t), 0, 1); return { x: mix(g.hit.x, g.land.x, out(k)), y: mix(g.hit.y, g.land.y, out(k)), z: Math.max(0.12, 3 - 2.9 * k * k), r: 3 - k * 9 }; }
    if (t < x.t) { const k = (t - rel) / F, top = quick ? 0.35 : clamp(0.9 + d * 0.17, 0.9, 2.6), tip = e.made ? g.rim : { x: g.rim.x + (hash(e.eventId + 'r') - 0.5) * 0.44, y: (hash(e.eventId + 'q') - 0.5) * 0.44 }; return { x: mix(g.at.x, tip.x, k), y: mix(g.at.y, tip.y, k), z: mix(2.25, 3.1, k) + 4 * top * k * (1 - k), r: -k * (5 + d), fly: true, quick }; }
    const v = t - x.t; if (e.made) { const slam = quick && e.subtype !== 'tip', z = 3.05 - (slam ? 4 : 1.2) * v - 4.9 * v * v, fl = 0.12, t1 = slam ? 0.47 : 0.66; return { x: g.rim.x - g.dir * 0.2 * Math.min(1, v), y: g.rim.y, z: v < t1 ? Math.max(fl, z) : fl + Math.abs(Math.sin((v - t1) * 5.2)) * Math.exp(-(v - t1) * 2.2) * 1.1, r: v * 2, in: v < 0.25 }; }
    const k = clamp(v / Math.max(0.3, x.t1 - x.t), 0, 1), f = { x: g.rim.x, y: g.rim.y }; return { x: mix(f.x, g.land.x, k), y: mix(f.y, g.land.y, k), z: mix(3.1, 1.9, k) + 4 * 0.55 * k * (1 - k), r: v * 6, off: v < 0.25 };
  }
  if (e.type === 'reb') { const k = ss(x.t0, x.t, t); return { x: g.at.x, y: g.at.y, z: mix(1.9, 1.1, k), r: 0, held: t > x.t - 0.1 }; }
  if (e.type === 'jump') { const v = t - x.t0; return { x: 0, y: 0, z: 1.2 + 2.6 * Math.sin(Math.PI * clamp(v / 1.5, 0, 1)), r: v }; }
  if (e.type === 'to') { const k = ss(x.t - 0.3, x.t + 0.5, t), d = e.subtype === 'steal' ? 1.1 : 2.4, a = hash(e.eventId) * TAU; const m = { x: g.at.x + Math.cos(a) * d * k, y: g.at.y + Math.sin(a) * d * k }, q = ss(x.t0, x.t0 + 0.3, t); return { x: mix(g.from.x, m.x, q), y: mix(g.from.y, m.y, q), z: 0.5 + 0.5 * Math.abs(Math.cos(v0(t) * 6)), r: t * 4 }; }
  const q = ss(0, Math.min(0.6, dur), u); return { x: mix(g.from.x, g.at.x, e.type === 'foul' ? 0 : q), y: mix(g.from.y, g.at.y, e.type === 'foul' ? 0 : q), z: 0.12, r: 0 };
}
const v0 = (t) => t;

export function createArena2D(canvas, { photo, calm = () => false } = {}) {
  const x = canvas.getContext('2d', { alpha: false }), photos = new Map(); let feed = null, base = null, col = ['#86b3ff', '#ee7430'], w = 1, h = 1, dpr = 1, dots = [], dead = false, S = 64;
  const cam = { x: 0, y: 0, s: 20, r: 0, flip: 0, side: 1, ready: false }; let M = null;
  const pic = (id) => { if (!photo || !id) return null; let p = photos.get(id); if (!p) { p = new Image(); p.decoding = 'async'; p.onerror = () => { p.bad = true; }; p.src = photo(id, 120); photos.set(id, p); } return p.complete && !p.bad && p.naturalWidth ? p : null; };
  function resize(W1, H1, ratio = Math.min(devicePixelRatio || 1, 2)) { w = Math.max(1, W1); h = Math.max(1, H1); dpr = ratio; canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); cam.ready = false; }
  function setFeed(f) { const same = feed && feed.gameId === f.gameId && feed.teams[0].color === f.teams[0].color; feed = f; if (same && base) return; col = accents(f.teams); S = Math.min(w, h) * dpr > 900 ? 72 : 54; base = floor(f.teams[0], col[0], S); }
  // мир → экран. Высота поднимает предмет вверх по экрану: так видна дуга полёта
  const P = (px, py, z = 0) => { const a = px - cam.x, b = py - cam.y, c = Math.cos(cam.r), n = Math.sin(cam.r); return [w / 2 + (a * c - b * n) * cam.s, h / 2 + (a * n + b * c) * cam.s - z * LIFT * cam.s]; };

  function camera(dir, view, dt, busy) {
    const tall = w / h < 1.08, half = tall || view === 'half', full = view === 'full' || !tall && view === 'auto' && !busy; let to;
    if (tall && view === 'full') to = { x: 27 / Math.min(w / (W + 1.2), (h - 54) / (L + 1.2)), y: 0, r: -Math.PI / 2, s: Math.min(w / (W + 1.2), (h - 54) / (L + 1.2)) }; 
    else if (half) { const s = tall ? Math.min(w / (W + 1.9), h / 15.6) : Math.min(w / 17, h / 17.4); to = { x: dir * (L / 2 + (tall ? 0.5 + 54 / s : 1.15) - (tall ? h : w) / s / 2), y: 0, r: tall ? (dir > 0 ? -Math.PI / 2 : Math.PI / 2) : 0, s }; }
    else { const s = Math.min(w / 30.6, h / 17.6), z = full ? 1 : 1.13, lim = Math.max(0, 16.4 - w / (s * z) / 2); to = { x: full ? 0 : clamp(dir * 4, -lim, lim), y: 0, r: 0, s: s * z }; }
    if (!cam.ready) { Object.assign(cam, to); cam.ready = true; cam.flip = 0; } else if (Math.abs(to.r - cam.r) > 0.1) { cam.flip += dt * 5; if (cam.flip >= 1) { Object.assign(cam, to); cam.flip = 1; } return; } // сторона меняется через короткое затемнение
    else { cam.flip = Math.max(0, cam.flip - dt * 4); const k = 1 - Math.exp(-dt * 3.2); cam.x += (to.x - cam.x) * k; cam.y += (to.y - cam.y) * k; cam.s += (to.s - cam.s) * k; }
  }
  const txt = (s, px, py, size, fill, { weight = 700, align = 'center', edge, alpha = 1 } = {}) => { x.globalAlpha = alpha; x.font = `${weight} ${size}px system-ui, "Segoe UI", sans-serif`; x.textAlign = align; x.textBaseline = 'middle'; if (edge) { x.lineWidth = Math.max(3, size * 0.2); x.lineJoin = 'round'; x.strokeStyle = edge; x.strokeText(s, px, py); } x.fillStyle = fill; x.fillText(s, px, py); x.globalAlpha = 1; };
  const shade = (px, py, r, a = 0.35) => { const [sx, sy] = P(px, py); const g = x.createRadialGradient(sx, sy, 0, sx, sy, r); g.addColorStop(0, `rgba(8,6,20,${a})`); g.addColorStop(1, 'rgba(8,6,20,0)'); x.fillStyle = g; x.beginPath(); x.ellipse(sx, sy, r, r * 0.8, 0, 0, TAU); x.fill(); };
  // игрок: фото или номер в круге цвета команды. dash: место условное
  function token(id, side, px, py, { a = 1, k = 1, z = 0, dash = false, label = true, hot = false, sub = '' } = {}) {
    if (a <= 0.01) return; const p = feed.players.get(id), c = col[side] ?? '#9aa6d8', r = Math.max(15, 0.78 * cam.s) * k, [sx, sy] = P(px, py, z), im = pic(id); x.globalAlpha = a; shade(px, py, r * 1.35, 0.4 * a); x.globalAlpha = a;
    if (hot) { const g = x.createRadialGradient(sx, sy, r * 0.8, sx, sy, r * 1.9); g.addColorStop(0, 'rgba(255,140,40,.7)'); g.addColorStop(1, 'rgba(255,90,20,0)'); x.fillStyle = g; x.beginPath(); x.arc(sx, sy, r * 1.9, 0, TAU); x.fill(); }
    const g = x.createLinearGradient(sx, sy - r, sx, sy + r); g.addColorStop(0, c); g.addColorStop(1, '#141a42'); x.fillStyle = g; x.beginPath(); x.arc(sx, sy, r, 0, TAU); x.fill();
    if (im) { x.save(); x.beginPath(); x.arc(sx, sy, r - 1, 0, TAU); x.clip(); const iw = r * 2.55, ih = iw * 0.73; x.drawImage(im, sx - iw / 2, sy + r - ih, iw, ih); x.restore(); } else txt(p?.num || '•', sx, sy + 1, r * 0.95, '#fff', { weight: 800, alpha: a });
    x.globalAlpha = a; x.lineWidth = Math.max(2, r * 0.11); x.strokeStyle = dash ? rgba('#ffffff', 0.85) : c; if (dash) x.setLineDash([r * 0.3, r * 0.24]); x.beginPath(); x.arc(sx, sy, r, 0, TAU); x.stroke(); x.setLineDash([]);
    if (im && p?.num) { const q = r * 0.42; x.fillStyle = c; x.beginPath(); x.arc(sx + r * 0.74, sy + r * 0.66, q, 0, TAU); x.fill(); txt(p.num, sx + r * 0.74, sy + r * 0.68, q * 1.1, lum(c) > 0.6 ? '#141a42' : '#fff', { weight: 800, alpha: a }); }
    if (label && p) { const name = p.name.split(' ').slice(1).join(' ') || p.name; txt(sub ? `${name} · ${sub}` : name, clamp(sx, 48, w - 48), sy + r + Math.max(11, r * 0.42), Math.max(12, Math.min(15, r * 0.5)), '#fff', { edge: 'rgba(12,14,40,.82)', alpha: a }); } x.globalAlpha = 1;
  }
  function ballDraw(b, glow) {
    const r = Math.max(6.5, 0.2 * cam.s) * (1 + Math.max(0, b.z - 1) * 0.1); let [sx, sy] = P(b.x, b.y, b.z); if (b.held) { const R = Math.max(15, 0.78 * cam.s), up = ss(1.3, 2.2, b.z); sx += R * 0.92 * (1 - up); sy += (b.z - 0.2) * LIFT * cam.s * (1 - up) - R * 0.95 * up; } // в руках: рядом с игроком, лица не закрывает
 shade(b.x, b.y, r * (1.5 + b.z * 0.16), clamp(0.62 - b.z * 0.07, 0.2, 0.6));
    if (glow) { x.save(); x.globalCompositeOperation = 'lighter'; const g = x.createRadialGradient(sx, sy, r * 0.6, sx, sy, r * 2.6); g.addColorStop(0, rgba(glow, 0.5)); g.addColorStop(1, rgba(glow, 0)); x.fillStyle = g; x.beginPath(); x.arc(sx, sy, r * 2.6, 0, TAU); x.fill(); x.restore(); }
    const g = x.createRadialGradient(sx - r * 0.35, sy - r * 0.42, r * 0.1, sx, sy, r * 1.05); g.addColorStop(0, '#ffb066'); g.addColorStop(0.55, '#e2762c'); g.addColorStop(1, '#8a3a10'); x.fillStyle = g; x.beginPath(); x.arc(sx, sy, r, 0, TAU); x.fill();
    x.save(); x.beginPath(); x.arc(sx, sy, r, 0, TAU); x.clip(); x.translate(sx, sy); x.rotate(0.5); x.strokeStyle = 'rgba(45,18,6,.8)'; x.lineWidth = Math.max(1, r * 0.11); const q = b.r ?? 0; x.beginPath(); x.ellipse(0, 0, r, Math.abs(Math.cos(q)) * r, 0, 0, TAU); x.stroke(); x.beginPath(); x.moveTo(0, -r); x.lineTo(0, r); x.stroke(); x.beginPath(); x.ellipse(0, 0, Math.abs(Math.sin(q * 0.5 + 0.6)) * r * 0.75, r, 0, 0, TAU); x.stroke(); x.restore();
  }
  function hoop(s, since, lit) { // щит, кольцо и сетка. since: секунд после попадания
    const bx = s * (rimX + 0.4), v = since >= 0 && since < 1.1, sw = v ? Math.exp(-since * 4.5) * Math.min(1, since / 0.06) : 0, H = 3.05, R = 0.34;
    const q = [P(bx, -0.92, 2.9), P(bx, 0.92, 2.9), P(bx, 0.92, 3.95), P(bx, -0.92, 3.95)]; shade(s * rimX, 0, cam.s * 0.7, 0.28); x.fillStyle = 'rgba(226,236,255,.28)'; x.strokeStyle = '#f5f8ff'; x.lineWidth = Math.max(1.6, cam.s * 0.07); x.beginPath(); q.forEach((p, i) => (i ? x.lineTo(...p) : x.moveTo(...p))); x.closePath(); x.fill(); x.stroke();
    x.strokeStyle = 'rgba(255,255,255,.78)'; x.lineWidth = Math.max(0.8, cam.s * 0.025); const ring = (r, z, n = 12, o = 0) => Array.from({ length: n }, (_, i) => { const a = ((i + o) / n) * TAU; return P(s * rimX + Math.cos(a) * r, Math.sin(a) * r, z); }); const k = sw * 0.09; x.beginPath(); let prev = ring(R, H); for (let i = 1; i <= 4; i++) { const nx = ring(R * (1 - 0.13 * i) + Math.sin(i) * k, H - 0.3 * i * (1 - sw * 0.35), 12, i * 0.5); nx.forEach((p, j) => { for (const d of [0, 1]) { const a = prev[(j + d) % 12]; x.moveTo(...a); x.lineTo(...p); } }); prev = nx; } x.stroke();
    const [rx, ry] = P(s * rimX, 0, H); if (lit) { x.save(); x.globalCompositeOperation = 'lighter'; const g = x.createRadialGradient(rx, ry, 0, rx, ry, cam.s * 1.5); g.addColorStop(0, rgba(lit[0], 0.75 * lit[1])); g.addColorStop(1, rgba(lit[0], 0)); x.fillStyle = g; x.beginPath(); x.arc(rx, ry, cam.s * 1.5, 0, TAU); x.fill(); x.restore(); }
    x.strokeStyle = '#ff6a2b'; x.lineWidth = Math.max(2.2, cam.s * 0.085); x.beginPath(); x.arc(rx, ry, R * cam.s, 0, TAU); x.stroke(); const m = P(s * (rimX + R), 0, H), n = P(bx, 0, H); x.beginPath(); x.moveTo(...m); x.lineTo(...n); x.stroke();
  }
  const arc3 = (s, a) => { const k = Math.acos(2.72 / 7.24), pts = [[s * L / 2, -6.71], ...Array.from({ length: 41 }, (_, i) => { const q = mix(-k, k, i / 40); return [s * (rimX - Math.cos(q) * 7.24), Math.sin(q) * 7.24]; }), [s * L / 2, 6.71]], n = Math.ceil(pts.length * clamp(a, 0, 1)), m = (pts.length - 1) / 2; x.beginPath(); let on = false; pts.forEach((p, i) => { if (Math.abs(i - m) > n / 2) { on = false; return; } const q = P(...p); on ? x.lineTo(...q) : x.moveTo(...q); on = true; }); };

  /* ---------- кадр ---------- */
  function draw({ script, t, now = 0, dt = 0.016, view = 'auto', marks = null, upto = -1, idle = false, fx = true }) {
    if (dead || !feed || !base) return; const soft = calm(); M = null; x.setTransform(dpr, 0, 0, dpr, 0, 0); x.globalAlpha = 1; x.fillStyle = '#0c1030'; x.fillRect(0, 0, w, h);
    const ev = script?.ev ?? [], G = script ? plan(script) : []; let i = ev.findIndex((y) => t < y.t1); if (i < 0) i = ev.length - 1; const it = ev[i], g = G[i], e = it?.e, on = it && t >= it.t0, act = e && ['shot', 'ft', 'reb', 'to', 'foul'].includes(e.type); let dir = g?.dir ?? 1; if (e && !act) dir = G.slice(0, i).findLast((q, k) => ['shot', 'ft'].includes(ev[k].e.type))?.dir ?? dir;
    camera(dir, view, dt, act); const since = it ? t - it.t : -1, big = e?.made && since >= 0, team = e && e.side >= 0 ? col[e.side] : '#86b3ff', dunk = big && ['dunk', 'oop', 'tipdunk'].includes(e.subtype);
    if (dunk && fx && !soft && since < 0.45) { const k = Math.exp(-since * 8) * 5; x.translate(Math.sin(since * 70) * k, Math.cos(since * 61) * k); }
    x.save(); x.translate(w / 2, h / 2); x.rotate(cam.r); x.scale(cam.s, cam.s); x.translate(-cam.x, -cam.y); x.imageSmoothingQuality = 'high'; x.drawImage(base, -PX / 2, -PY / 2, PX, PY); x.restore();
    const b = it ? ballIn(it, g, Math.max(t, it.t0)) : { x: 0, y: 0, z: 0.12, r: 0 };
    { const f = e?.type === 'shot' || e?.type === 'ft' ? g.at : b, [lx, ly] = P(mix(f.x, g?.rim?.x ?? 0, act ? 0.4 : 0), f.y * 0.6), R = Math.max(w, h) * (act ? 0.62 : 0.85), q = x.createRadialGradient(lx, ly, R * 0.12, lx, ly, R); q.addColorStop(0, 'rgba(255,236,200,.10)'); q.addColorStop(0.4, 'rgba(10,12,40,.12)'); q.addColorStop(1, `rgba(10,12,40,${act ? 0.62 : 0.5})`); x.fillStyle = q; x.fillRect(-9, -9, w + 18, h + 18); }
    /* прошлые броски */
    dots = []; if (marks) for (const s of marks) { if (s.i > upto || s.eventId === e?.eventId || !s.coordinates) continue; const p = pos(s), [sx, sy] = P(p.x, p.y); if (sx < -5 || sy < -5 || sx > w + 5 || sy > h + 5) continue; const r = Math.max(4, cam.s * 0.17); dots.push({ id: s.eventId, sx, sy }); if (s.made) { x.fillStyle = col[s.side]; x.strokeStyle = 'rgba(255,255,255,.9)'; x.lineWidth = 1.3; x.beginPath(); x.arc(sx, sy, r, 0, TAU); x.fill(); x.stroke(); } else { x.lineCap = 'round'; for (const [cw, cs] of [[4, 'rgba(12,14,40,.55)'], [2, rgba(col[s.side], 0.95)]]) { x.lineWidth = cw; x.strokeStyle = cs; x.beginPath(); x.moveTo(sx - r * 0.75, sy - r * 0.75); x.lineTo(sx + r * 0.75, sy + r * 0.75); x.moveTo(sx + r * 0.75, sy - r * 0.75); x.lineTo(sx - r * 0.75, sy + r * 0.75); x.stroke(); } x.lineCap = 'butt'; } }
    const tail = it ? 1 - ss(it.t1 - 0.22, it.t1, idle ? it.t0 : t) : 1, head = it ? ss(it.t0, it.t0 + 0.25, t) : 0, a = head * tail;
    /* дуга трёхочкового и точка ESPN */
    if (e?.type === 'shot' && on) {
      if (big && e.points === 3 && fx) { const k = ss(0, 0.5, since) , f = 1 - ss(0.9, 1.5, since); x.save(); x.globalCompositeOperation = 'lighter'; x.strokeStyle = rgba(team, 0.85 * f); x.lineWidth = Math.max(4, cam.s * 0.22); x.shadowColor = team; x.shadowBlur = 18; arc3(g.dir, k); x.stroke(); x.restore(); }
      const [sx, sy] = P(g.at.x, g.at.y), pulse = soft ? 0.5 : (now * 1.4) % 1, R = Math.max(18, cam.s); x.lineWidth = 2.5; if (!g.known) x.setLineDash([6, 6]); x.strokeStyle = rgba('#ffffff', 0.85 * a); x.beginPath(); x.arc(sx, sy, R * 1.05, 0, TAU); x.stroke(); if (t < it.t && g.known) { x.strokeStyle = rgba(team, (1 - pulse) * a); x.beginPath(); x.arc(sx, sy, R * (1.05 + pulse * 0.8), 0, TAU); x.stroke(); } x.setLineDash([]);
      if (g.pass) { const k = head * (1 - ss(0.75, 1.15, t - it.t0)), p = P(g.pass.x, g.pass.y), q = P(g.at.x, g.at.y); x.strokeStyle = `rgba(255,255,255,${0.75 * k})`; x.lineWidth = 2; x.setLineDash([7, 7]); x.beginPath(); x.moveTo(...p); x.lineTo(...q); x.stroke(); x.setLineDash([]); }
    }
    const rs = e && (e.type === 'shot' || e.type === 'ft') && e.made ? since : -1, lit = rs >= 0 && rs < 1 && fx ? [team, Math.exp(-rs * 3)] : null, sides = [1, -1];
    for (const s of sides) if (s !== g?.dir) hoop(s, -1, null);
    /* игроки */
    if (e && on) {
      if (e.type === 'shot') {
        if (g.pass) token(e.assist, e.side, g.pass.x, g.pass.y, { a: head * (1 - ss(1, 1.5, t - it.t0)), k: 0.82, dash: true });
        const slam = ['dunk', 'oop', 'tipdunk'].includes(e.subtype), k = slam ? ss(it.t - 0.5, it.t, t) * 0.82 : 0, jump = Math.max(0, Math.sin(Math.PI * clamp((t - (it.t - (slam ? 0.55 : flight(e) + 0.25))) / 0.7, 0, 1))) * (slam ? 0.9 : 0.5);
        token(e.shooter, e.side, mix(g.at.x, g.rim.x, k), mix(g.at.y, g.rim.y, k), { a, z: jump, hot: fx && e.hot >= 3 && big }); if (e.blocked) token(e.blocker, 1 - e.side, g.side.x, g.side.y, { a: a * ss(it.t - 0.45, it.t - 0.1, t), k: 0.95, z: 0.5, dash: true });
      } else if (e.type === 'ft') {
        token(e.shooter, e.side, g.at.x, g.at.y, { a }); const [sx, sy] = P(g.at.x, g.at.y), R = Math.max(18, cam.s), n = e.of; for (let q = 0; q < n; q++) { const px = sx + (q - (n - 1) / 2) * 20, py = sy - R * 1.55, done = q < e.n - 1 || q === e.n - 1 && since >= 0, prior = q < e.n - 1 ? ev.slice(0, i).findLast((y) => y.e.type === 'ft' && y.e.n === q + 1)?.e.made : e.made; x.globalAlpha = a; x.fillStyle = done ? (prior ? '#62dd9a' : '#ff8e8e') : 'rgba(12,14,40,.7)'; x.strokeStyle = '#fff'; x.lineWidth = q === e.n - 1 ? 2.5 : 1.2; x.beginPath(); x.arc(px, py, 7, 0, TAU); x.fill(); x.stroke(); x.globalAlpha = 1; }
      } else if (e.type === 'reb' && e.playerIds[0]) token(e.playerIds[0], e.side, g.at.x, g.at.y, { a, dash: !g.known, z: 0.4 * Math.sin(Math.PI * clamp((t - it.t0) / 0.8, 0, 1)) });
      else if (e.type === 'to') { if (e.playerIds[0]) token(e.playerIds[0], e.side, g.at.x, g.at.y, { a: a * (e.stealer ? 1 - 0.55 * ss(it.t, it.t + 0.4, t) : 1), dash: !g.known }); if (e.stealer) token(e.stealer, 1 - e.side, b.x + 0.9, b.y + 0.5, { a: a * ss(it.t - 0.2, it.t + 0.1, t), dash: true }); }
      else if (e.type === 'foul' && e.playerIds[0]) { token(e.playerIds[0], e.side, g.at.x, g.at.y, { a, dash: !g.known }); const [sx, sy] = P(g.at.x, g.at.y), R = Math.max(18, cam.s); for (let q = 0; q < 3; q++) { const u = clamp((t - it.t) / 0.7 - q * 0.14, 0, 1); if (u <= 0 || u >= 1) continue; x.strokeStyle = `rgba(255,200,118,${(1 - u) * 0.9})`; x.lineWidth = 3; x.beginPath(); x.arc(sx, sy, R * (1 + u * 1.1), 0, TAU); x.stroke(); } }
      else if (e.type === 'jump') e.playerIds.slice(0, 2).forEach((id, q) => token(id, feed.players.get(id)?.side ?? q, q ? 1.25 : -1.25, 0, { a, z: 0.6 * Math.max(0, Math.sin(Math.PI * clamp((t - it.t0 - 0.3) / 0.8, 0, 1))) }));
      else if (e.type === 'sub') { const k = ss(it.t0, it.t0 + 0.5, t), cx = cam.x, cy = 0, v = cam.r ? [0, 1] : [1, 0]; e.playerIds.slice(0, 2).forEach((id, q) => { const d = (q ? -1 : 1) * 2.3, s = q ? 1 - 0.35 * k : 0.8 + 0.2 * k; token(id, e.side, cx + v[0] * d, cy + v[1] * d, { a: a * (q ? 1 - 0.45 * k : 1), k: s, dash: true, sub: q ? '↓' : '↑' }); }); }
    }
    /* след, кольцо, мяч */
    const trail = e?.type === 'shot' && on && fx && !e.blocked ? ss(it.t + 0.75, it.t, t) : 0; if (trail > 0 && t > it.t - flight(e)) { x.save(); x.globalCompositeOperation = 'lighter'; x.lineCap = 'round'; const hotC = e.hot >= 3 && e.made ? '#ff8a2a' : team, end = Math.min(t, it.t), st = Math.max(it.t - (['dunk', 'oop', 'tipdunk', 'tip'].includes(e.subtype) ? 0.42 : flight(e)), end - 0.75); let p = null; for (let q = 0; q <= 22; q++) { const u = q / 22, c = ballIn(it, g, mix(st, end - 1e-3, u)), n = P(c.x, c.y, c.z); if (p) { x.strokeStyle = rgba(hotC, u * u * 0.85 * trail); x.lineWidth = Math.max(3, cam.s * 0.3) * u + 0.6; x.beginPath(); x.moveTo(...p); x.lineTo(...n); x.stroke(); } p = n; } x.restore(); }
    const under = b.in || b.z < 2.9 || since > 0.05 && e?.made; if (under) ballDraw(b); if (g) hoop(g.dir, rs, lit); if (!under) ballDraw(b, b.fly && fx ? team : null);
    if (lit && !soft) { const [rx, ry] = P(g.rim.x, 0, 3.05), n = dunk ? 16 : 10; x.save(); x.globalCompositeOperation = 'lighter'; x.strokeStyle = rgba(team, 0.8 * (1 - rs)); x.lineWidth = 2.5; x.beginPath(); x.arc(rx, ry, cam.s * (0.5 + out(rs) * (e.points === 3 ? 3.2 : 2)), 0, TAU); x.stroke(); if (dunk || e.points === 3) for (let q = 0; q < n; q++) { const k = (q / n) * TAU + 0.2, r0 = cam.s * (0.6 + out(rs) * 1.4), r1 = r0 + cam.s * 0.5 * (1 - rs); x.beginPath(); x.moveTo(rx + Math.cos(k) * r0, ry + Math.sin(k) * r0); x.lineTo(rx + Math.cos(k) * r1, ry + Math.sin(k) * r1); x.stroke(); } x.restore(); }
    if (e && (e.type === 'shot' || e.type === 'ft') && since >= 0 && on) { const [rx, ry] = P(g.rim.x, 0, 3.05), k = ss(0, 0.28, since), f = 1 - ss(0.85, 1.3, since), up = Math.max(20, cam.s * 1.3) * (0.7 + 0.5 * out(since)), sy = ry - up < 26 ? ry + up + 14 : ry - up; if (e.made) txt(`+${e.points}`, rx, sy, Math.max(24, cam.s * (e.points === 3 ? 1.9 : 1.45)) * (0.6 + 0.4 * k), '#fff', { weight: 900, edge: rgba(team, 0.95), alpha: f }); }
    if (!it || idle) { const [sx, sy] = P(b.x, b.y), k = soft ? 0.5 : (now * 0.45) % 1; x.strokeStyle = `rgba(200,215,255,${0.5 * (1 - k)})`; x.lineWidth = 2; x.beginPath(); x.arc(sx, sy, cam.s * (0.4 + k * 1.1), 0, TAU); x.stroke(); }
    if (cam.flip > 0) { x.fillStyle = `rgba(12,16,48,${Math.min(1, cam.flip)})`; x.fillRect(-9, -9, w + 18, h + 18); }
  }
  return { resize, setFeed, draw, colors: () => col, cut: () => { cam.ready = false; }, pick: (px, py) => { let b = null, m = 18; for (const d of dots) { const q = Math.hypot(d.sx - px, d.sy - py); if (q < m) { m = q; b = d.id; } } return b; }, dispose() { dead = true; photos.clear(); base = null; canvas.width = canvas.height = 1; }, find };
}

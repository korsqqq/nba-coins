import { $, esc, euro, date, time, dot, colorOf } from './format.js';
import { tr } from './i18n.js';

// Ступенчатый график накопленной прибыли: одна линия на игрока, подсказка при наведении
export function drawChart(el, S, users) {
  const W = el.clientWidth, H = 230, L = 50, R = 8, T = 10, B = 26;
  const times = [...new Set(users.flatMap((u) => u.curve.map((p) => p.at)))].sort((a, b) => a - b);
  const span = Math.max(times.at(-1) - times[0], 36e5), t0 = times[0] - span * 0.05, t1 = times.at(-1) + span * 0.03;
  const vals = [0, ...users.flatMap((u) => u.curve.map((p) => p.profit / 100))];
  let lo = Math.min(...vals), hi = Math.max(...vals);
  const raw = (hi - lo || 10) / 4, mag = 10 ** Math.floor(Math.log10(raw));
  const step = Math.max(1, [1, 2, 5, 10].find((k) => k * mag >= raw) * mag);
  lo = Math.floor(lo / step) * step; hi = Math.ceil(hi / step) * step; if (lo === hi) hi += step;
  const x = (t) => L + (t - t0) / (t1 - t0) * (W - L - R), y = (v) => T + (hi - v) / (hi - lo) * (H - T - B);
  const at = (u, t) => u.curve.findLast((p) => p.at <= t)?.profit ?? 0;
  let g = '';
  for (let v = lo; v <= hi + step / 2; v += step)
    g += `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" style="stroke:${Math.abs(v) < 1e-9 ? 'var(--edge)' : 'var(--line)'}"/><text x="${L - 8}" y="${y(v) + 4}" text-anchor="end">${v < 0 ? '−' : ''}${Math.abs(Math.round(v))}</text>`;
  const first = date(times[0]), last = date(times.at(-1));
  g += `<text x="${L}" y="${H - 6}">${first}</text>${first !== last ? `<text x="${W - R}" y="${H - 6}" text-anchor="end">${last}</text>` : ''}`;
  for (const u of users) {
    let d = `M${x(t0)},${y(0)}`;
    for (const t of new Set(u.curve.map((p) => p.at))) d += `H${x(t)}V${y(at(u, t) / 100)}`;
    g += `<path d="${d}H${x(t1)}" fill="none" stroke="${colorOf(S, u.id)}" stroke-width="2" stroke-linejoin="round"/>`;
  }
  el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${tr('График прибыли. Точные числа есть в списке игроков выше')}">${g}<line class="cross" y1="${T}" y2="${H - B}" stroke="#b4bfec" visibility="hidden"/></svg><div class="tip" hidden></div>`;
  const tip = $('.tip', el), cross = $('.cross', el);
  el.onpointermove = el.onpointerdown = (e) => {
    const px = e.clientX - el.getBoundingClientRect().left;
    const t = times.reduce((a, b) => (Math.abs(x(b) - px) < Math.abs(x(a) - px) ? b : a));
    cross.setAttribute('x1', x(t)); cross.setAttribute('x2', x(t)); cross.setAttribute('visibility', 'visible');
    tip.hidden = false;
    tip.innerHTML = `<div>${date(t)}, ${time(t)}</div>${users.map((u) => `<div>${dot(S, u.id)}${esc(u.name)} <b class="num">${euro(at(u, t), true)}</b></div>`).join('')}`;
    tip.style.left = `${Math.max(0, Math.min(W - tip.offsetWidth, x(t) + (x(t) > W / 2 ? -tip.offsetWidth - 10 : 10)))}px`;
  };
  el.onpointerleave = () => { tip.hidden = true; cross.setAttribute('visibility', 'hidden'); };
}

// Ход матча: выше середины ведут хозяева, ниже гости. val возвращает число со знаком или null
const SIDE = { home: '#3d97f5', away: '#ee7430' }; // те же цвета в style.css
// o.at: секунда матча, которую отметить; o.pick(событие): нажали на график
export function drawFlow(el, m, val, kind, o = {}) {
  const W = el.clientWidth, H = 210, L = 36, R = 8, T = 8, B = 24;
  if (!W) return;
  const pts = m.plays.map((p) => ({ p, at: p.at, v: val(p) })).filter((d) => d.v !== null).sort((a, b) => a.at - b.at);
  if (!pts.length) return;
  const max = kind === 'wp' ? 50 : Math.max(5, Math.ceil(Math.max(...pts.map((d) => Math.abs(d.v))) / 5) * 5), step = kind === 'wp' ? 25 : max > 20 ? Math.ceil(max / 10) * 5 : 5;
  const x = (t) => L + (t / m.length) * (W - L - R), y = (v) => T + ((max - v) / (2 * max)) * (H - T - B), mid = y(0), end = pts.at(-1);
  let g = '';
  for (let v = -Math.floor(max / step) * step; v <= max; v += step) g += `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" style="stroke:${v ? 'var(--line)' : 'var(--edge)'}"/><text x="${L - 8}" y="${y(v) + 4}" text-anchor="end">${kind === 'wp' ? 50 + Math.abs(v) : Math.abs(v)}</text>`;
  for (let i = 0, t = 0; t < m.length; i++) { const len = i < 4 ? 720 : 300; g += `${i ? `<line x1="${x(t)}" x2="${x(t)}" y1="${T}" y2="${H - B}" style="stroke:var(--line)"/>` : ''}<text x="${x(t + len / 2)}" y="${H - 6}" text-anchor="middle">${i < 4 ? tr`${i + 1}-я` : tr('ОТ')}</text>`; t += len; }
  let d = `M${x(0)},${mid}`;
  for (const q of pts) d += kind === 'wp' ? `L${x(q.at)},${y(q.v)}` : `H${x(q.at)}V${y(q.v)}`;
  const area = `${d}V${mid}Z`, half = (w, top, h) => `<clipPath id="${kind}-${w}"><rect x="0" y="${top}" width="${W}" height="${h}"/></clipPath><g clip-path="url(#${kind}-${w})"><path d="${area}" fill="${SIDE[w]}" fill-opacity=".28"/><path d="${d}" fill="none" stroke="${SIDE[w]}" stroke-width="2" stroke-linejoin="round"/></g>`;
  const say = (v) => (!v ? tr('поровну') : `${v > 0 ? m.home.name : m.away.name}: ${kind === 'wp' ? `${Math.round(50 + Math.abs(v))}%` : `+${Math.abs(v)}`}`);
  el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${tr`${kind === 'wp' ? tr('Вероятность победы') : tr('Отрыв в счёте')} по ходу матча. Сейчас ${esc(say(end.v))}`}">${g}${half('home', 0, mid)}${half('away', mid, H - mid)}${o.at !== undefined ? `<line x1="${x(o.at)}" x2="${x(o.at)}" y1="${T}" y2="${H - B}" style="stroke:var(--text)" stroke-width="2"/>` : ''}<line class="cross" y1="${T}" y2="${H - B}" stroke="#b4bfec" visibility="hidden"/></svg><div class="tip" hidden></div>`;
  const tip = $('.tip', el), cross = $('.cross', el);
  const near = (e) => { const px = e.clientX - el.getBoundingClientRect().left; return pts.reduce((a, b) => (Math.abs(x(b.at) - px) <= Math.abs(x(a.at) - px) ? b : a)); };
  if (o.pick) { el.style.cursor = 'pointer'; el.onclick = (e) => o.pick(near(e).p); }
  el.onpointermove = el.onpointerdown = (e) => {
    const q = near(e);
    cross.setAttribute('x1', x(q.at)); cross.setAttribute('x2', x(q.at)); cross.setAttribute('visibility', 'visible');
    tip.hidden = false;
    tip.innerHTML = `<div>${q.p.period <= 4 ? tr`${q.p.period}-я четверть` : tr('Овертайм')}, ${esc(q.p.clock)}</div><div><b>${esc(say(q.v))}</b></div><div class="num">${tr`счёт ${q.p.home}:${q.p.away}`}</div>`;
    tip.style.left = `${Math.max(0, Math.min(W - tip.offsetWidth, x(q.at) + (x(q.at) > W / 2 ? -tip.offsetWidth - 10 : 10)))}px`;
  };
  el.onpointerleave = () => { tip.hidden = true; cross.setAttribute('visibility', 'hidden'); };
}
// Половина площадки в футах, кольцо в точке (25, 0), щит внизу. Броски со своей половины не помещаются
// o.active: выделить бросок, o.color: цвет попаданий. С ними отметки можно нажимать (data-ev)
export function court(shots, who, o = null) {
  const Y = (v) => 36 - v, dots = shots.filter((p) => p.shot.y <= 34);
  const mark = (p) => { const cx = Math.min(49, Math.max(1, p.shot.x)), cy = Y(p.shot.y), title = `<title>${esc(p.text)}</title>`, tap = (s) => (o ? `<g data-ev="${esc(p.id)}" style="cursor:pointer"><circle cx="${cx}" cy="${cy}" r="${p.id === o.active ? 1.7 : 1.3}" fill="${p.id === o.active ? 'var(--text)' : 'transparent'}" fill-opacity=".35"/>${s}</g>` : s);
    return tap(p.scored ? `<circle cx="${cx}" cy="${cy}" r=".85" fill="${o?.color ?? SIDE[who]}" style="stroke:var(--card)" stroke-width=".25">${title}</circle>` : `<path d="M${cx - 0.6},${cy - 0.6}l1.2,1.2m0,-1.2l-1.2,1.2" style="stroke:var(--muted)" stroke-width=".3" stroke-linecap="round" fill="none">${title}</path>`); };
  return `<svg class="court" viewBox="-.5 1 51 41" role="img" aria-label="${tr`Карта бросков: ${shots.filter((p) => p.scored).length} попаданий из ${shots.length}`}"><g fill="none" style="stroke:var(--edge)" stroke-width=".25">
    <path d="M0,1.5V41.25H50V1.5M17,41.25V${Y(13.75)}H33V41.25M3,41.25V${Y(8.95)}A23.75,23.75 0 0 1 47,${Y(8.95)}V41.25M22,40H28"/><circle cx="25" cy="${Y(13.75)}" r="6"/><circle cx="25" cy="36" r=".75"/></g>
    ${dots.filter((p) => !p.scored).map(mark).join('')}${dots.filter((p) => p.scored).map(mark).join('')}</svg>`;
}

import { $, esc, euro, date, time, dot, colorOf } from './format.js';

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
    g += `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" stroke="${Math.abs(v) < 1e-9 ? '#7780b0' : '#2c3466'}"/><text x="${L - 8}" y="${y(v) + 4}" text-anchor="end">${v < 0 ? '−' : ''}${Math.abs(Math.round(v))}</text>`;
  const first = date(times[0]), last = date(times.at(-1));
  g += `<text x="${L}" y="${H - 6}">${first}</text>${first !== last ? `<text x="${W - R}" y="${H - 6}" text-anchor="end">${last}</text>` : ''}`;
  for (const u of users) {
    let d = `M${x(t0)},${y(0)}`;
    for (const t of new Set(u.curve.map((p) => p.at))) d += `H${x(t)}V${y(at(u, t) / 100)}`;
    g += `<path d="${d}H${x(t1)}" fill="none" stroke="${colorOf(S, u.id)}" stroke-width="2" stroke-linejoin="round"/>`;
  }
  el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="График прибыли. Точные числа есть в списке игроков выше">${g}<line class="cross" y1="${T}" y2="${H - B}" stroke="#a9b0d0" visibility="hidden"/></svg><div class="tip" hidden></div>`;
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

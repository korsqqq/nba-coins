import { nba } from '../nba.js';
import { esc } from '../format.js';
import { matchStatus, periodName, TEAM_STATS } from '../live.js';
import { drawFlow, court } from '../chart.js';

// Карточка матча: ход игры, статистика, графики. Пока матч идёт и карточка открыта, данные обновляются сами.
const EVERY = 10e3;
let id = null, m = null, stale = false, timer = null, ui = {};
const box = () => document.querySelector('#match');
const segment = (key, now, items, label) => `<div class="segment" role="group" aria-label="${label}">${items.map(([k, n]) => `<button data-ui="${key}:${k}" aria-pressed="${String(now) === String(k)}">${n}</button>`).join('')}</div>`;
const logo = (t, w) => (t?.logo ? `<img src="${esc(t.logo)}" alt="" width="${w}" height="${w}" decoding="sync">` : '');
const teams = () => [['home', esc(m.home.name)], ['away', esc(m.away.name)]];
const none = (t) => `<p class="note">${t}</p>`;

function head() {
  const team = (t) => `<div class="team">${logo(t, 56)}<span>${esc(t.name)}</span></div>`;
  const parts = Math.max(m.home.parts.length, m.away.parts.length);
  const row = (t) => `<tr><th scope="row">${esc(t.abbr)}</th>${Array.from({ length: parts }, (_, i) => `<td>${t.parts[i] ?? ''}</td>`).join('')}<td>${t.score}</td></tr>`;
  return `<div class="face">${team(m.home)}<div class="mid"><b class="num">${m.state === 'pre' ? '–' : `${m.home.score}:${m.away.score}`}</b><span>${m.state === 'in' ? '<span class="live">Идёт</span>' : ''}${esc(matchStatus(m))}</span></div>${team(m.away)}</div>
    ${parts ? `<table class="quarters"><thead><tr><th>Четверти</th>${Array.from({ length: parts }, (_, i) => `<th>${i < 4 ? i + 1 : parts > 5 ? `ОТ${i - 3}` : 'ОТ'}</th>`).join('')}<th>Всего</th></tr></thead><tbody>${row(m.home)}${row(m.away)}</tbody></table>` : ''}`;
}
function feed() {
  if (!m.plays.length) return none('Записей пока нет, они появятся с началом матча.');
  const periods = [...new Set(m.plays.map((p) => p.period))], now = periods.includes(ui.period) ? ui.period : periods.at(-1);
  const list = m.plays.filter((p) => p.period === now && (ui.what === 'all' || p.scored)).reverse();
  const by = { [m.home.id]: m.home, [m.away.id]: m.away };
  return `<div class="filters">${segment('period', now, periods.map((n) => [n, n <= 4 ? `${n}-я` : periodName(n)]), 'Четверть')}${segment('what', ui.what, [['all', 'Все события'], ['score', 'Только очки']], 'Какие события')}</div>
    ${list.length ? `<ol class="rows plays">${list.map((p) => `<li${p.scored ? ' class="scored"' : ''}><span class="num">${esc(p.clock)}</span>${logo(by[p.team], 24) || '<i></i>'}<span>${esc(p.text)}</span>${p.scored ? `<b class="num">${p.home}:${p.away}</b>` : ''}</li>`).join('')}</ol>` : none('В этой четверти очков пока нет.')}`;
}
const COLS = ['Мин', 'Очки', 'Подб', 'Пер', 'С игры', '3-очк', 'Штраф', 'Перехв', 'Блок', 'Потери', 'Фолы', '+/−'];
function players(t) {
  const played = t.players.filter((p) => p.stats), rest = t.players.filter((p) => !p.stats);
  if (!played.length) return none('Статистика игроков появится с началом матча.');
  const rows = (list, title) => (list.length ? `<tr class="cut"><th scope="rowgroup" colspan="${COLS.length + 1}"><span>${title}</span></th></tr>${list.map((p) => `<tr><th scope="row"${p.on ? ' class="on"' : ''}>${esc(p.name)}${p.on ? '<span class="sr"> на площадке</span>' : ''}</th>${p.stats.map((v, i) => `<td${i === 1 ? ' class="pts"' : ''}>${esc(v)}</td>`).join('')}</tr>`).join('')}` : '');
  return `<div class="scroll box"><table><thead><tr><th>Игрок</th>${COLS.map((c) => `<th>${c}</th>`).join('')}</tr></thead><tbody>${rows(played.filter((p) => p.starter), 'Старт')}${rows(played.filter((p) => !p.starter), 'Скамейка')}</tbody></table></div>
    ${played.some((p) => p.on) ? none('Точка у имени: сейчас на площадке.') : ''}${rest.length ? none(`Не играли: ${esc(rest.map((p) => p.name).join(', '))}`) : ''}`;
}
function compare() {
  const rows = TEAM_STATS.filter(([k]) => m.home.stats[k] !== undefined && m.away.stats[k] !== undefined);
  if (!rows.length) return none('Статистика команд появится с началом матча.');
  return `<div class="legend versus"><span><i class="key home"></i>${esc(m.home.name)}</span><span>${esc(m.away.name)}<i class="key away"></i></span></div>
    <ul class="versus">${rows.map(([k, n, unit = '']) => { const a = parseFloat(m.home.stats[k]) || 0, b = parseFloat(m.away.stats[k]) || 0, w = a + b ? (a / (a + b)) * 100 : 50;
    return `<li><b class="num">${esc(m.home.stats[k])}${unit}</b><span>${n}</span><b class="num">${esc(m.away.stats[k])}${unit}</b><div class="bar" aria-hidden="true"><i style="width:${w}%"></i><i></i></div></li>`; }).join('')}</ul>`;
}
const stats = () => `<div class="filters">${segment('side', ui.side, [...teams(), ['both', 'Сравнение']], 'Чья статистика')}</div>${ui.side === 'both' ? compare() : players(m[ui.side])}`;

function charts() {
  if (m.plays.length < 2) return none('Графики появятся с началом матча.');
  const t = m[ui.shots], shots = m.plays.filter((p) => p.shot && p.team === t.id), made = (l) => `${l.filter((p) => p.scored).length} из ${l.length}`;
  const legend = `<div class="legend"><span><i class="key home"></i>${esc(m.home.name)}</span><span><i class="key away"></i>${esc(m.away.name)}</span></div>`;
  return `<section class="card"><h3>Кто вёл в счёте и на сколько</h3>${legend}<div class="chart" data-chart="lead"></div></section>
    ${m.plays.some((p) => p.wp !== null) ? `<section class="card"><h3>Вероятность победы, %</h3>${legend}<div class="chart" data-chart="wp"></div><p class="note">Оценка ESPN. Кэфы на сайте считаются отдельно.</p></section>` : ''}
    <section class="card"><h3>Карта бросков</h3><div class="filters">${segment('shots', ui.shots, teams(), 'Чьи броски')}</div>
      ${shots.length ? `<div class="chart">${court(shots, ui.shots)}</div><div class="legend shots"><span><i class="key ${ui.shots}"></i>Попал</span><span><i class="key miss"></i>Мимо</span></div>
      <p class="note">Двухочковые ${made(shots.filter((p) => !p.shot.three))}, трёхочковые ${made(shots.filter((p) => p.shot.three))}. Кольцо внизу, штрафные не показаны.</p>` : none('Бросков пока не было.')}</section>`;
}
const PARTS = { plays: ['Ход игры', feed], stats: ['Статистика', stats], charts: ['Графики', charts] };

function show(top = false) {
  const el = box(), y = el.scrollTop, h = el.scrollHeight, x = el.querySelector('.scroll')?.scrollLeft ?? 0, reading = ui.part === 'plays' && y > 320;
  el.innerHTML = `<div class="page"><button class="link close" data-close aria-label="Закрыть">✕</button>${!m ? `<h2 id="match-name" class="sr">Матч</h2><p class="empty">${stale ? 'Не получилось загрузить матч. Скоро попробуем ещё раз.' : 'Загружаем…'}</p>`
    : `<h2 id="match-name" class="sr">${esc(m.home.name)} – ${esc(m.away.name)}</h2>${head()}${stale ? none('Связь с ESPN пропала, данные могли устареть.') : ''}
      ${segment('part', ui.part, Object.entries(PARTS).map(([k, [n]]) => [k, n]), 'Что показать о матче')}<div class="match-part">${PARTS[ui.part][1]()}</div><p class="note">Данные ESPN${m.state === 'in' ? ', обновляются сами' : ''}.</p>`}</div>`;
  const scroll = el.querySelector('.scroll'); if (scroll) scroll.scrollLeft = x;
  if (m && ui.part === 'charts') drawAll();
  el.scrollTop = top ? 0 : reading ? y + el.scrollHeight - h : y; // новые события сверху не сдвигают то, что читают
}
function drawAll() {
  const [a, b] = [box().querySelector('[data-chart=lead]'), box().querySelector('[data-chart=wp]')];
  if (a) drawFlow(a, m, (p) => p.home - p.away, 'lead');
  if (b) drawFlow(b, m, (p) => (p.wp === null ? null : p.wp * 100 - 50), 'wp');
}
async function load() {
  clearTimeout(timer);
  const key = id;
  if (!document.hidden || !m) {
    const before = JSON.stringify([m, stale]);
    try { const r = await nba.match(key); if (id !== key) return; m = r; stale = false; } catch { if (id !== key) return; stale = true; }
    if (JSON.stringify([m, stale]) !== before) show();
  }
  if (id === key && m?.state !== 'post') timer = setTimeout(load, m?.state === 'pre' ? 60e3 : EVERY);
}
export function openMatch(gameId) {
  if (!/^\d+$/.test(gameId)) return;
  id = gameId; m = null; stale = false;
  ui = { part: 'plays', period: null, what: 'all', side: 'home', shots: 'home' };
  show(true);
  if (!box().open) box().showModal();
  load();
}
box().addEventListener('close', () => { id = null; clearTimeout(timer); });
box().addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (e.target === box() || b && 'close' in b.dataset) return box().close();
  if (!b?.dataset.ui || !m) return;
  const [k, v] = b.dataset.ui.split(':');
  // последняя четверть выбирается как «текущая»: когда начнётся новая, лента перейдёт на неё
  ui[k] = k === 'period' ? (Number(v) === Math.max(...m.plays.map((p) => p.period)) ? null : Number(v)) : v;
  show();
});
let resize;
addEventListener('resize', () => { clearTimeout(resize); resize = setTimeout(() => { if (id && m && ui.part === 'charts') drawAll(); }, 150); });

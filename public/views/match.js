import { nba } from '../nba.js';
import { esc } from '../format.js';
import { matchStatus, periodName, TEAM_STATS } from '../live.js';
import { drawFlow, court } from '../chart.js';
import { playersUi, playersView, playersList, needLog } from './players.js';
import { createClips, KEEP } from './clips.js';
import { tr } from '../i18n.js';

// Карточка матча: ход игры, статистика, графики. Пока матч идёт и карточка открыта, данные обновляются сами.
const EVERY = 10e3;
let id = null, m = null, stale = false, timer = null, ui = {}, P, slip = null; // P: ставки на игроков, slip: связь с купоном из app.js
const box = () => document.querySelector('#match');
const segment = (key, now, items, label) => `<div class="segment" role="group" aria-label="${label}">${items.map(([k, n]) => `<button data-ui="${key}:${k}" aria-pressed="${String(now) === String(k)}">${n}</button>`).join('')}</div>`;
const logo = (t, w) => (t?.logo ? `<img src="${esc(t.logo)}" alt="" width="${w}" height="${w}" decoding="sync">` : '');
const teams = () => [['home', esc(m.home.name)], ['away', esc(m.away.name)]];
const none = (t) => `<p class="note">${t}</p>`;

function head() {
  const team = (t) => `<div class="team">${logo(t, 56)}<span>${esc(t.name)}</span></div>`;
  const parts = Math.max(m.home.parts.length, m.away.parts.length);
  const row = (t) => `<tr><th scope="row">${esc(t.abbr)}</th>${Array.from({ length: parts }, (_, i) => `<td>${t.parts[i] ?? ''}</td>`).join('')}<td>${t.score}</td></tr>`;
  return `<div class="face">${team(m.home)}<div class="mid"><b class="num">${m.state === 'pre' ? '–' : `${m.home.score}:${m.away.score}`}</b><span>${m.state === 'in' ? `<span class="live">${tr('Идёт')}</span>` : ''}${esc(matchStatus(m))}</span></div>${team(m.away)}</div>
    ${parts ? `<table class="quarters"><thead><tr><th>${tr('Четверти')}</th>${Array.from({ length: parts }, (_, i) => `<th>${i < 4 ? i + 1 : parts > 5 ? tr`ОТ${i - 3}` : tr('ОТ')}</th>`).join('')}<th>${tr('Всего')}</th></tr></thead><tbody>${row(m.home)}${row(m.away)}</tbody></table>` : ''}`;
}
function feed() {
  if (!m.plays.length) return none(tr('Записей пока нет, они появятся с началом матча.'));
  const periods = [...new Set(m.plays.map((p) => p.period))], now = periods.includes(ui.period) ? ui.period : periods.at(-1);
  const list = m.plays.filter((p) => p.period === now && (ui.what === 'all' || p.scored)).reverse();
  const by = { [m.home.id]: m.home, [m.away.id]: m.away };
  return `<div class="filters">${segment('period', now, periods.map((n) => [n, n <= 4 ? tr`${n}-я` : periodName(n)]), tr('Четверть'))}${segment('what', ui.what, [['all', tr('Все события')], ['score', tr('Только очки')]], tr('Какие события'))}</div>
    ${list.length ? `<ol class="rows plays">${list.map((p) => `<li${p.scored ? ' class="scored"' : ''}><span class="num">${esc(p.clock)}</span>${logo(by[p.team], 24) || '<i></i>'}<span>${esc(p.text)}</span>${p.scored ? `<b class="num">${p.home}:${p.away}</b>` : '<b></b>'}<button class="see" data-watch="${esc(p.id)}" aria-label="${tr('Показать эпизод')}" title="${tr('Показать эпизод')}"><svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M8 5.5v13l11-6.5z" fill="currentColor"/></svg></button></li>`).join('')}</ol>` : none(tr('В этой четверти очков пока нет.'))}`;
}
const COLS = [tr('Мин'), tr('Очки'), tr('Подб'), tr('Пер'), tr('С игры'), tr('3-очк'), tr('Штраф'), tr('Перехв'), tr('Блок'), tr('Потери'), tr('Фолы'), '+/−'];
function players(t) {
  const played = t.players.filter((p) => p.stats), rest = t.players.filter((p) => !p.stats);
  if (!played.length) return none(tr('Статистика игроков появится с началом матча.'));
  const rows = (list, title) => (list.length ? `<tr class="cut"><th scope="rowgroup" colspan="${COLS.length + 1}"><span>${title}</span></th></tr>${list.map((p) => `<tr><th scope="row"${p.on ? ' class="on"' : ''}>${esc(p.name)}${p.on ? `<span class="sr"> ${tr('на площадке')}</span>` : ''}</th>${p.stats.map((v, i) => `<td${i === 1 ? ' class="pts"' : ''}>${esc(v)}</td>`).join('')}</tr>`).join('')}` : '');
  return `<div class="scroll box"><table><thead><tr><th>${tr('Игрок')}</th>${COLS.map((c) => `<th>${c}</th>`).join('')}</tr></thead><tbody>${rows(played.filter((p) => p.starter), tr('Старт'))}${rows(played.filter((p) => !p.starter), tr('Скамейка'))}</tbody></table></div>
    ${played.some((p) => p.on) ? none(tr('Точка у имени: сейчас на площадке.')) : ''}${rest.length ? none(tr`Не играли: ${esc(rest.map((p) => p.name).join(', '))}`) : ''}`;
}
function compare() {
  const rows = TEAM_STATS.filter(([k]) => m.home.stats[k] !== undefined && m.away.stats[k] !== undefined);
  if (!rows.length) return none(tr('Статистика команд появится с началом матча.'));
  return `<div class="legend versus"><span><i class="key home"></i>${esc(m.home.name)}</span><span>${esc(m.away.name)}<i class="key away"></i></span></div>
    <ul class="versus">${rows.map(([k, n, unit = '']) => { const a = parseFloat(m.home.stats[k]) || 0, b = parseFloat(m.away.stats[k]) || 0, w = a + b ? (a / (a + b)) * 100 : 50;
    return `<li><b class="num">${esc(m.home.stats[k])}${unit}</b><span>${n}</span><b class="num">${esc(m.away.stats[k])}${unit}</b><div class="bar" aria-hidden="true"><i style="width:${w}%"></i><i></i></div></li>`; }).join('')}</ul>`;
}
const stats = () => `<div class="filters">${segment('side', ui.side, [...teams(), ['both', tr('Сравнение')]], tr('Чья статистика'))}</div>${ui.side === 'both' ? compare() : players(m[ui.side])}`;

function charts() {
  if (m.plays.length < 2) return none(tr('Графики появятся с началом матча.'));
  const t = m[ui.shots], shots = m.plays.filter((p) => p.shot && p.team === t.id), made = (l) => tr`${l.filter((p) => p.scored).length} из ${l.length}`;
  const legend = `<div class="legend"><span><i class="key home"></i>${esc(m.home.name)}</span><span><i class="key away"></i>${esc(m.away.name)}</span></div>`;
  return `<section class="card"><h3>${tr('Кто вёл в счёте и на сколько')}</h3>${legend}<div class="chart" data-chart="lead"></div></section>
    ${m.plays.some((p) => p.wp !== null) ? `<section class="card"><h3>${tr('Вероятность победы, %')}</h3>${legend}<div class="chart" data-chart="wp"></div><p class="note">${tr('Оценка ESPN. Кэфы на сайте считаются отдельно.')}</p></section>` : ''}
    <section class="card"><h3>${tr('Карта бросков')}</h3><div class="filters">${segment('shots', ui.shots, teams(), tr('Чьи броски'))}</div>
      ${shots.length ? `<div class="chart">${court(shots, ui.shots)}</div><div class="legend shots"><span><i class="key ${ui.shots}"></i>${tr('Попал')}</span><span><i class="key miss"></i>${tr('Мимо')}</span></div>
      <p class="note">${tr`Двухочковые ${made(shots.filter((p) => !p.shot.three))}, трёхочковые ${made(shots.filter((p) => p.shot.three))}. Кольцо внизу, штрафные не показаны.`}</p>` : none(tr('Бросков пока не было.'))}</section>`;
}
const ctx = () => ({ P, ui: ui.props, picks: slip.picks(), game: id, home: m.home, away: m.away });
const PARTS = { watch: [tr('Смотреть'), () => ''], clips: [tr('Видео'), () => ''], players: [tr('Игроки'), () => playersView(ctx())], plays: [tr('Ход игры'), feed], stats: [tr('Статистика'), stats], charts: [tr('Графики'), charts] };

// видео хранится двое суток после матча, потом вкладки нет
const fresh = () => slip.videos && Date.now() - Date.parse(m.raw?.header.competitions[0].date) < KEEP;
// до матча есть только ставки на игроков, после начала они закрыты
const partsNow = () => Object.entries(PARTS).filter(([k]) => (k === 'players') === (m.state === 'pre') && (k !== 'clips' || fresh()));
const bar = () => { const b = m?.state === 'pre' ? slip.bar() : ''; return b ? `<div class="slip-bar">${b}</div>` : ''; };
// Просмотр матча живёт в своём контейнере рядом с карточкой: её перерисовка не трогает площадку. Код загружается при первом открытии
let center = null, opening = 0;
async function watch(play) {
  const key = id, n = ++opening; if (center) { center.update(m, stale); center.resume(); if (play) center.seek(play); return; }
  box().querySelector('#center').innerHTML = `<p class="empty">${tr('Загружаем…')}</p>`;
  const lib = await import('../center/center.js').catch(() => null);
  if (id !== key || n !== opening || center) return; const host = box().querySelector('#center'); if (!host) return;
  if (!lib) { host.innerHTML = `<p class="empty">${tr('Не получилось загрузить просмотр. Обнови страницу.')}</p>`; return; }
  host.innerHTML = ''; center = lib.createCenter(host); center.onSpoil = () => show(); center.update(m, stale); if (ui.part === 'watch') center.resume(); if (play) center.seek(play); show();
}
const unwatch = () => { opening++; center?.close(); center = null; };
let clips = null; // видео: тоже рядом с карточкой, чтобы обновление счёта не прерывало ролик
const unclip = () => { clips?.close(); clips = null; };
function show(top = false) {
  if (m && !partsNow().some(([k]) => k === ui.part)) ui.part = partsNow().find(([k]) => k !== 'watch')[0];
  const live = m && ui.part === 'watch'; box().classList.toggle('watch', Boolean(live));
  if (!box().querySelector('#center')) box().innerHTML = '<div id="face"></div><div id="center" hidden></div><div id="clips" hidden></div>';
  box().querySelector('#center').hidden = !live; if (!live) center?.pause();
  const film = Boolean(m) && ui.part === 'clips'; box().querySelector('#clips').hidden = !film;
  if (film) { const key = id, load = slip.videos; clips ??= createClips(box().querySelector('#clips'), () => load(key)); clips.open(); } else clips?.hide();
  const wrap = box(), el = wrap.querySelector('#face'), y = wrap.scrollTop, h = wrap.scrollHeight, x = el.querySelector('.scroll')?.scrollLeft ?? 0, typing = document.activeElement?.id === 'prop-query', reading = ui.part === 'plays' && y > 320;
  el.innerHTML = `<div class="page"><button class="link close" data-close aria-label="${tr('Закрыть')}">✕</button>${!m ? `<h2 id="match-name" class="sr">${tr('Матч')}</h2><p class="empty">${stale ? tr('Не получилось загрузить матч. Скоро попробуем ещё раз.') : tr('Загружаем…')}</p>`
    : `<h2 id="match-name" class="sr">${esc(m.home.name)} – ${esc(m.away.name)}</h2>${live ? `<p class="mc-names">${logo(m.home, 26)}${esc(m.home.name)} – ${esc(m.away.name)}${logo(m.away, 26)}</p>` : head()}${stale && !live ? none(tr('Связь с ESPN пропала, данные могли устареть.')) : ''}
      ${partsNow().length > 1 ? segment('part', ui.part, partsNow().map(([k, [n]]) => [k, n]), tr('Что показать о матче')) : `<h3 class="solo">${tr('Ставки на игроков')}</h3>`}${live || film ? '' : `<div class="match-part">${PARTS[ui.part][1]()}</div><p class="note">${tr`Данные ESPN${m.state === 'in' ? tr(', обновляются сами') : ''}.`}</p>${bar()}`}`}</div>`;
  const scroll = el.querySelector('.scroll'); if (scroll) scroll.scrollLeft = x;
  if (m && ui.part === 'charts') drawAll();
  if (typing) { const q = el.querySelector('#prop-query'); q?.focus(); q?.setSelectionRange(q.value.length, q.value.length); }
  wrap.scrollTop = top ? 0 : reading ? y + wrap.scrollHeight - h : y; // новые события сверху не сдвигают то, что читают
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
    const before = JSON.stringify([m, stale, P]);
    const first = !m;
    try { const r = await nba.match(key); if (id !== key) return; m = r; stale = false; if (first && m.state === 'in') ui.part = 'watch'; } catch { if (id !== key) return; stale = true; }
    if (m?.state === 'pre') { const r = await slip.props(key).catch(() => null); if (id !== key) return; P = r ?? P ?? null; }
    if (JSON.stringify([m, stale, P]) !== before) show();
    if (ui.part === 'watch' && m && m.state !== 'pre') watch(); else center?.update(m, stale);
  }
  if (id === key && m?.state !== 'post') timer = setTimeout(load, m?.state === 'pre' ? 60e3 : EVERY);
}
export function refreshMatch() { if (id) show(); }
export const closeMatch = () => box().close();
export function openMatch(gameId, hooks) {
  if (!/^\d+$/.test(gameId)) return;
  unwatch(); unclip(); id = gameId; m = null; stale = false; P = undefined; slip = hooks;
  ui = { part: 'plays', props: playersUi(), period: null, what: 'all', side: 'home', shots: 'home' };
  show(true);
  if (!box().open) box().showModal();
  load();
}
box().addEventListener('close', () => { id = null; clearTimeout(timer); unwatch(); unclip(); box().classList.remove('watch'); });
box().addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (e.target === box() || b && 'close' in b.dataset) return box().close();
  if (!b || !m || b.closest('#center, #clips')) return;
  const d = b.dataset, u = ui.props;
  if (d.watch) { ui.part = 'watch'; show(true); watch(d.watch); return; }
  if (d.prop && P) {
    const [player, market, side, line] = d.prop.split('|'), l = P.lines.find((x) => x.player === player && x.market === market && x.side === side && String(x.line ?? '') === line);
    if (l) slip.choose({ gameId: id, player, name: P.players.find((x) => x.id === player)?.name, market, side, line: l.line, odds: l.odds, live: false });
    return;
  }
  if ('swap' in d) return slip.swap(); if ('keep' in d) return slip.keep(); if ('slip' in d) return slip.open();
  if (d.view) { u.view = d.view; return show(); }
  if (d.lines) { if (!u.open.delete(d.lines)) { u.open.add(d.lines); needLog(d.lines.split(':')[0], refreshMatch); } return show(); }
  if ('openPlayer' in d) { // назад возвращает на то же место списка
    if (d.openPlayer) u.back = box().scrollTop;
    u.player = d.openPlayer || null; needLog(u.player, refreshMatch); show();
    if (u.player) box().querySelector('.match-part').scrollIntoView(); else box().scrollTop = u.back ?? 0;
    return;
  }
  if (!d.ui) return;
  const [k, v] = b.dataset.ui.split(':');
  // последняя четверть выбирается как «текущая»: когда начнётся новая, лента перейдёт на неё
  ui[k] = k === 'period' ? (Number(v) === Math.max(...m.plays.map((p) => p.period)) ? null : Number(v)) : v;
  show();
  if (k === 'part' && v === 'watch') watch();
});
box().addEventListener('input', (e) => { if (e.target.id === 'prop-query') { ui.props.query = e.target.value; box().querySelector('#prop-list').innerHTML = playersList(ctx()); } });
box().addEventListener('change', (e) => { if (e.target.id === 'prop-market') { ui.props.market = e.target.value; show(); } });
box().addEventListener('error', (e) => { if (e.target.closest?.('.face-pic')) e.target.remove(); }, true); // нет фото: остаются инициалы
let resize;
addEventListener('resize', () => { clearTimeout(resize); resize = setTimeout(() => { if (id && m && ui.part === 'charts') drawAll(); }, 150); });

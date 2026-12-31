import { nba, photo } from '../nba.js';
import { esc, odd, time } from '../format.js';
import { MARKETS, BASIC, linesOf, samePick } from '../props.js';
import { tr, fixed } from '../i18n.js';

// Вкладка «Игроки» в карточке матча. Список показывает только основную линию, остальное раскрывается.
export const playersUi = () => ({ view: 'market', market: 'pts', query: '', player: null, open: new Set() });
const logs = new Map(); // игрок: журнал игр, null: не загрузился, 'wait': загружается
export const face = (p, w) => `<span class="face-pic" style="--w:${w}px"><i aria-hidden="true">${esc(p.name.split(' ').map((x) => x[0]).join('').slice(0, 2))}</i><img src="${esc(photo(p.id, w * 2))}" alt="" width="${w}" height="${Math.round(w * 0.73)}" loading="lazy"></span>`;
const POS = { G: tr('защитник'), F: tr('форвард'), C: tr('центровой') };
const SIDE = { over: (l) => tr`Больше ${l.line}`, under: (l) => tr`Меньше ${l.line}`, atleast: (l) => `${l.line}+`, yes: () => tr('Да') };

function button(ctx, l) {
  const on = ctx.picks.some((p) => samePick(p, { ...l, gameId: ctx.game }));
  return `<button class="odd" aria-pressed="${on}" data-prop="${esc([l.player, l.market, l.side, l.line ?? ''].join('|'))}"${ctx.P.open ? '' : ' disabled'}><span>${SIDE[l.side](l)}</span><b>${odd(l.odds)}</b></button>`;
}
function history(id, market) {
  const g = logs.get(id);
  if (g === 'wait' || g === undefined) return `<p class="hint">${tr('Загружаем статистику…')}</p>`;
  if (!g?.count) return `<p class="hint">${g ? tr('В этом сезоне ещё не играл.') : tr('Статистика игрока не загрузилась.')}</p>`;
  if (market === 'dd' || market === 'td') return `<p class="hint">${tr('В этом сезоне:')} <b>${Math.round(g.avg(market) * g.count)}</b> ${tr`за ${g.count} игр. Последние 5:`} <b>${g.last.map((x) => (x[market] ? tr('да') : tr('нет'))).join(', ')}</b></p>`;
  return `<p class="hint">${tr('В среднем за сезон')} <b>${fixed(g.avg(market))}</b>${tr('. Последние 5 игр:')} <b class="num">${g.last.map((x) => x[market]).join(', ')}</b></p>`;
}
function extra(ctx, id, market, more, stats) {
  const key = `${id}:${market}`, on = ctx.ui.open.has(key);
  if (!more.length && !stats) return '';
  return `<button class="link more-lines" data-lines="${esc(key)}" aria-expanded="${on}">${on ? tr('Свернуть') : more.length ? tr`Ещё линии${stats ? ` ${tr('и статистика')}` : ''}` : tr('Статистика')}</button>
    ${on ? `<div class="extra">${stats ? history(id, market) : ''}${more.length ? `<div class="odds">${more.map((l) => button(ctx, l)).join('')}</div>` : ''}</div>` : ''}`;
}
const found = (ctx) => { const q = ctx.ui.query.trim().toLowerCase(); return ctx.P.players.filter((p) => p.name.toLowerCase().includes(q)); };
function byTeam(ctx, list, row) {
  const html = [ctx.home, ctx.away].map((t) => [t, list.filter((p) => p.team === t.id)]).filter(([, l]) => l.length)
    .map(([t, l]) => `<section><h3 class="team-head">${t.logo ? `<img src="${esc(t.logo)}" alt="" width="26" height="26">` : ''}${esc(t.name)}</h3><ul class="rows props">${l.map(row).join('')}</ul></section>`).join('');
  return html || `<p class="note">${ctx.ui.query ? tr('Такого игрока в линии нет.') : tr('На этот показатель сейчас ставок нет.')}</p>`;
}
const strength = (ctx, id) => ctx.P.lines.find((l) => l.player === id && l.market === ctx.ui.market && l.main)?.line ?? 0;

export function playersList(ctx) {
  const { P, ui } = ctx;
  if (ui.view === 'player') return byTeam(ctx, found(ctx), (p) => `<li><button class="person" data-open-player="${esc(p.id)}">${face(p, 52)}<span><b>${esc(p.name)}</b><small>${POS[p.pos] ?? ''}</small></span></button><i class="arrow" aria-hidden="true">›</i></li>`);
  const list = found(ctx).filter((p) => P.lines.some((l) => l.player === p.id && l.market === ui.market)).sort((a, b) => strength(ctx, b.id) - strength(ctx, a.id));
  return byTeam(ctx, list, (p) => { const { main, more } = linesOf(P, p.id, ui.market);
    return `<li><div class="prop"><button class="person" data-open-player="${esc(p.id)}">${face(p, 48)}<span><b>${esc(p.name)}</b><small>${POS[p.pos] ?? ''}</small></span></button><div class="odds">${main.map((l) => button(ctx, l)).join('')}</div></div>${extra(ctx, p.id, ui.market, more, true)}</li>`; });
}
function page(ctx, p) {
  const { P } = ctx, g = logs.get(p.id), team = p.team === ctx.home.id ? ctx.home : ctx.away;
  const table = g?.count ? `<div class="tiles">${[['pts', tr('Очки')], ['reb', tr('Подборы')], ['ast', tr('Передачи')]].map(([k, n]) => `<div><span>${n}</span><b class="num">${fixed(g.avg(k))}</b><small>${tr('в среднем за сезон')}</small></div>`).join('')}</div>
    <h3>${tr('Последние 5 игр')}</h3><div class="scroll"><table><thead><tr><th>${tr('Соперник')}</th><th>${tr('Мин')}</th><th>${tr('Очки')}</th><th>${tr('Подб')}</th><th>${tr('Пер')}</th><th>${tr('3-очк')}</th><th>${tr('Перехв')}</th><th>${tr('Блок')}</th></tr></thead><tbody>${g.last.map((x) => `<tr><th scope="row">${x.home ? '' : '@ '}${esc(x.opp)}</th>${['min', 'pts', 'reb', 'ast', 'tpm', 'stl', 'blk'].map((k) => `<td>${x[k]}</td>`).join('')}</tr>`).join('')}</tbody></table></div>` : `<p class="note">${g === null ? tr('Статистика игрока не загрузилась.') : g?.count === 0 ? tr('В этом сезоне ещё не играл.') : tr('Загружаем статистику…')}</p>`;
  return `<button class="link" data-open-player="">${tr('‹ Все игроки')}</button><div class="who-prop">${face(p, 110)}<div><b>${esc(p.name)}</b><small>${esc([team.name, POS[p.pos]].filter(Boolean).join(', '))}</small></div></div>${table}
    <h3>${tr('Ставки')}</h3><ul class="rows props">${P.markets.map(([k, n]) => { const { main, more } = linesOf(P, p.id, k); return main.length + more.length ? `<li><div class="prop"><b>${n}</b><div class="odds">${main.map((l) => button(ctx, l)).join('')}</div></div>${extra(ctx, p.id, k, more, false)}</li>` : ''; }).join('')}</ul>`;
}
export function playersView(ctx) {
  const { P, ui } = ctx;
  if (P === undefined) return `<p class="empty">${tr('Загружаем ставки…')}</p>`;
  if (P === null) return `<p class="note">${tr('Ставки на игроков не загрузились. Скоро попробуем ещё раз.')}</p>`;
  if (!P.lines.length) return `<p class="note">${tr('Ставок на игроков пока нет. Обычно они появляются в день матча.')}</p>`;
  const p = ui.player && P.players.find((x) => x.id === ui.player);
  const closed = P.open ? '' : `<p class="note">${tr('Приём ставок на игроков сейчас закрыт: матч начался или линия давно не обновлялась.')}</p>`;
  if (p) return closed + page(ctx, p);
  if (!P.markets.some(([k]) => k === ui.market)) ui.market = P.markets[0][0];
  const seg = [['market', tr('По показателю')], ['player', tr('По игроку')]], opt = ([k, n]) => `<option value="${k}"${k === ui.market ? ' selected' : ''}>${n}</option>`;
  const basic = P.markets.filter(([k]) => MARKETS.slice(0, BASIC).some(([m]) => m === k)), rest = P.markets.filter((x) => !basic.includes(x));
  return `${closed}<div class="filters"><div class="segment" role="group" aria-label="${tr('Как показать')}">${seg.map(([k, n]) => `<button data-view="${k}" aria-pressed="${ui.view === k}">${n}</button>`).join('')}</div></div>
    <div class="row pick-row">${ui.view === 'market' ? `<select id="prop-market" aria-label="${tr('Показатель')}"><optgroup label="${tr('Основные')}">${basic.map(opt).join('')}</optgroup>${rest.length ? `<optgroup label="${tr('Комбинации')}">${rest.map(opt).join('')}</optgroup>` : ''}</select>` : ''}<input id="prop-query" type="search" placeholder="${tr('Найти игрока')}" aria-label="${tr('Найти игрока')}" autocomplete="off" value="${esc(ui.query)}"></div>
    <div id="prop-list">${playersList(ctx)}</div>
    <p class="note">${tr`Если игрок не выйдет на площадку, деньги вернутся. Овертайм считается. Кэфы DraftKings${P.fetched ? tr`, обновлены в ${time(P.fetched)}` : ''}.`}</p>`;
}
// подгрузить статистику игрока, done вызывается, когда она готова
export function needLog(id, done) {
  if (!/^\d+$/.test(id ?? '') || (logs.has(id) && logs.get(id) !== null)) return;
  logs.set(id, 'wait');
  nba.log(id).then((g) => logs.set(id, g), () => logs.set(id, null)).then(done);
}

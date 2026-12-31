import { esc, line, odd, time, day, pickLabel, betResult, legMark, dot, canBet } from '../format.js';
import { teamId } from '../nba.js';
import { money, betCount } from './bets.js';
import { tr } from '../i18n.js';

const soon = (g) => g.state === 'pre' && g.start > Date.now() && g.status === 'STATUS_SCHEDULED';
// Время начала прошло, а ESPN ещё не отметил старт: до матча уже нельзя, лайва ещё нет
const starting = (g) => g.state === 'pre' && g.start <= Date.now() && g.status === 'STATUS_SCHEDULED' && Boolean(g.odds);

function button(g, picks, market, side, label) {
  const on = picks.some((p) => !p.player && p.gameId === g.id && p.market === market && p.side === side);
  return `<button class="odd" aria-pressed="${Boolean(on)}" data-pick="${esc([g.id, market, side].join('|'))}"><span>${esc(label)}</span><b>${odd(g.odds[market][side].odds)}</b></button>`;
}
function markets(g, picks) {
  const o = g.odds, m = [];
  if (o.ml) m.push([tr('Победитель'), button(g, picks, 'ml', 'home', g.home.abbr) + button(g, picks, 'ml', 'away', g.away.abbr)]);
  if (o.spread) m.push([tr('Фора'), button(g, picks, 'spread', 'home', `${g.home.abbr} ${line(o.spread.home.line)}`) + button(g, picks, 'spread', 'away', `${g.away.abbr} ${line(o.spread.away.line)}`)]);
  if (o.total) m.push([tr('Тотал'), button(g, picks, 'total', 'over', tr`Б ${o.total.over.line}`) + button(g, picks, 'total', 'under', tr`М ${o.total.under.line}`)]);
  return `<div class="markets" style="--n:${m.length}">${m.map(([t, h]) => `<div><h3>${t}</h3>${h}</div>`).join('')}</div>`;
}
// Ставки на матч по игрокам: свои первые, дальше у кого больше. Сумма экспресса относится не только
// к этому матчу, поэтому в итог она не входит
export function matchGroups(S, g) {
  const by = new Map();
  for (const b of S.bets) for (const l of b.legs) if (l.game_id === g.id) by.set(b.user_id, [...(by.get(b.user_id) ?? []), { b, l }]);
  const wait = ({ b, l }) => (b.legs.length > 1 ? l.status === 'pending' : b.status === 'pending' || b.status === 'check');
  return [...by].map(([id, rows]) => {
    const single = rows.filter((r) => r.b.legs.length === 1), done = single.filter((r) => !wait(r));
    return { id, name: rows[0].b.user, rows, waiting: rows.filter(wait).length, settled: done.length,
      inPlay: single.filter(wait).reduce((s, { b }) => s + b.stake, 0),
      profit: done.reduce((s, { b }) => s + (b.status === 'won' ? b.payout - b.stake * 100 : b.status === 'lost' ? -b.stake * 100 : 0), 0) };
  }).sort((a, b) => (b.id === S.me.id) - (a.id === S.me.id) || b.rows.length - a.rows.length);
}
function betLine(g, { b, l }, who = '') {
  const pay = `${b.stake} € × ${odd(b.odds)}`;
  const end = b.legs.length > 1 ? `${l.status === 'pending' ? '' : legMark(l)}<small>${tr('в экспрессе')}</small>`
    : b.status === 'pending' ? `<span class="num">${pay}</span>` : `${betResult(b)}<small class="num">${pay}</small>`;
  return `<li><span>${who}${esc(pickLabel(l, g))}</span><span class="end">${end}</span></li>`;
}
export function matchBets(S, g, open) {
  const groups = matchGroups(S, g), n = groups.reduce((s, x) => s + x.rows.length, 0), inPlay = groups.reduce((s, x) => s + x.inPlay, 0);
  if (!n) return '';
  const head = `<h3>${tr`Ставки на матч: ${n}`}${inPlay ? `<span>${g.completed ? tr('ждём расчёт') : tr('в игре')} ${inPlay} €</span>` : ''}</h3>`;
  if (n <= 3) return `<div class="wagers">${head}<ul class="lines">${groups.flatMap((x) => x.rows.map((r) => betLine(g, r, `${dot(S, x.id)}${esc(x.name)}: `))).join('')}</ul></div>`;
  return `<div class="wagers">${head}<ul>${groups.map((x) => {
    const shown = x.id === S.me.id, key = `match-${g.id}-${x.id}${shown ? '-shown' : ''}`, on = open.has(key) !== shown;
    const sum = x.settled ? money(x.profit) : x.inPlay ? `<b class="num">${x.inPlay} €</b>` : `<small>${tr('в экспрессе')}</small>`;
    return `<li class="fold"><button data-fold="${esc(key)}" aria-expanded="${on}">${dot(S, x.id)}<span class="who"><b>${esc(x.name)}</b><small>${betCount(x.rows.length)}${x.settled && x.waiting ? tr`, ждём ${x.waiting}` : ''}</small></span><span class="end">${sum}</span><i class="arrow" aria-hidden="true">›</i></button>
      ${on ? `<ul class="lines inside">${x.rows.map((r) => betLine(g, r)).join('')}</ul>` : ''}</li>`;
  }).join('')}</ul></div>`;
}
function card(S, g, picks, open) {
  const played = g.state !== 'pre' && g.home.score !== null;
  const team = (w, o) => { const id = teamId(g[w].abbr), tag = id ? 'button' : 'div'; return `<${tag} class="team${g.completed && g[w].score < g[o].score ? ' lose' : ''}"${id ? ` data-team="${id}" title="${tr('Травмы и последние матчи')}"` : ''}>
    ${g[w].logo ? `<img src="${esc(g[w].logo)}" alt="" width="48" height="48" decoding="sync">` : ''}<span>${esc(g[w].name)}${id ? '<i aria-hidden="true"> ›</i>' : ''}</span></${tag}>`; };
  const label = g.state === 'in' ? `<span class="live">${tr('Идёт')}</span>${esc(g.detail)}` : g.completed ? tr('Завершён')
    : g.status === 'STATUS_POSTPONED' ? tr('Перенесён') : g.status.startsWith('STATUS_CANCEL') ? tr('Отменён') : tr('Начало');
  return `<article class="card game">
    <div class="face">${team('home', 'away')}<div class="mid"><b class="num">${played ? `${g.home.score}:${g.away.score}` : time(g.start)}</b><span>${label}</span></div>${team('away', 'home')}</div>
    ${played ? `<button class="chip more" data-match="${esc(g.id)}">${tr('Ход игры, статистика, графики')}</button>` : soon(g) && g.props ? `<button class="chip more" data-match="${esc(g.id)}">${tr('Ставки на игроков')}</button>` : ''}
    ${canBet(g) ? markets(g, picks) + (g.odds.live ? `<p class="note">${tr('Расчётные кэфы по счёту и времени, не букмекерские')}</p>` : '')
      : soon(g) ? `<p class="note">${tr('Коэффициенты появятся ближе к матчу')}</p>` : starting(g) ? `<p class="note">${tr('Приём до матча закрыт, лайв откроется с началом игры')}</p>` : g.state === 'in' ? `<p class="note">${tr('Приём лайва закрыт')}</p>` : ''}
    ${matchBets(S, g, open)}</article>`;
}
function byDay(S, list, picks, open) {
  const days = new Map();
  for (const g of list) days.set(day(g.start), [...(days.get(day(g.start)) ?? []), g]);
  return [...days].map(([d, gs]) => `<h2>${d}</h2><div class="grid">${gs.map((g) => card(S, g, picks, open)).join('')}</div>`).join('');
}
export function gamesView(S, ui) {
  const past = ui.games === 'past';
  const live = past ? [] : S.games.filter((g) => g.state === 'in');
  const list = past ? S.games.filter((g) => g.state === 'post').reverse() : S.games.filter((g) => g.state === 'pre');
  const seg = [['next', tr('Ближайшие')], ['past', tr('Сыгранные')]];
  return `<div class="segment" role="group" aria-label="${tr('Какие матчи показать')}">${seg.map(([k, n]) => `<button data-set="games:${k}" aria-pressed="${ui.games === k}">${n}</button>`).join('')}</div>
    ${live.length ? `<h2>${tr('Идут сейчас')}</h2><div class="grid">${live.map((g) => card(S, g, ui.picks, ui.open)).join('')}</div>` : ''}
    ${list.length || live.length ? byDay(S, list, ui.picks, ui.open) : `<p class="empty">${past ? tr('За последние полтора дня матчей не было.') : tr('Ближайших матчей пока нет.')}</p>`}`;
}

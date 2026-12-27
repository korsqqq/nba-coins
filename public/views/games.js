import { esc, line, odd, time, day, pickLabel, betResult, legMark, dot, canBet } from '../format.js';
import { teamId } from '../nba.js';

const soon = (g) => g.state === 'pre' && g.start > Date.now() && g.status === 'STATUS_SCHEDULED';

function button(g, picks, market, side, label) {
  const on = picks.some((p) => !p.player && p.gameId === g.id && p.market === market && p.side === side);
  return `<button class="odd" aria-pressed="${Boolean(on)}" data-pick="${esc([g.id, market, side].join('|'))}"><span>${esc(label)}</span><b>${odd(g.odds[market][side].odds)}</b></button>`;
}
function markets(g, picks) {
  const o = g.odds, m = [];
  if (o.ml) m.push(['Победитель', button(g, picks, 'ml', 'home', g.home.abbr) + button(g, picks, 'ml', 'away', g.away.abbr)]);
  if (o.spread) m.push(['Фора', button(g, picks, 'spread', 'home', `${g.home.abbr} ${line(o.spread.home.line)}`) + button(g, picks, 'spread', 'away', `${g.away.abbr} ${line(o.spread.away.line)}`)]);
  if (o.total) m.push(['Тотал', button(g, picks, 'total', 'over', `Б ${o.total.over.line}`) + button(g, picks, 'total', 'under', `М ${o.total.under.line}`)]);
  return `<div class="markets" style="--n:${m.length}">${m.map(([t, h]) => `<div><h3>${t}</h3>${h}</div>`).join('')}</div>`;
}
function card(S, g, picks) {
  const played = g.state !== 'pre' && g.home.score !== null;
  const team = (w, o) => { const id = teamId(g[w].abbr), tag = id ? 'button' : 'div'; return `<${tag} class="team${g.completed && g[w].score < g[o].score ? ' lose' : ''}"${id ? ` data-team="${id}" title="Травмы и последние матчи"` : ''}>
    ${g[w].logo ? `<img src="${esc(g[w].logo)}" alt="" width="48" height="48" decoding="sync">` : ''}<span>${esc(g[w].name)}${id ? '<i aria-hidden="true"> ›</i>' : ''}</span></${tag}>`; };
  const label = g.state === 'in' ? `<span class="live">Идёт</span>${esc(g.detail)}` : g.completed ? 'Завершён'
    : g.status === 'STATUS_POSTPONED' ? 'Перенесён' : g.status.startsWith('STATUS_CANCEL') ? 'Отменён' : 'Начало';
  const bets = S.bets.flatMap((b) => b.legs.filter((l) => l.game_id === g.id).map((l) => ({ b, l })));
  return `<article class="card game">
    <div class="face">${team('home', 'away')}<div class="mid"><b class="num">${played ? `${g.home.score}:${g.away.score}` : time(g.start)}</b><span>${label}</span></div>${team('away', 'home')}</div>
    ${played ? `<button class="chip more" data-match="${esc(g.id)}">Ход игры, статистика, графики</button>` : soon(g) && g.props ? `<button class="chip more" data-match="${esc(g.id)}">Ставки на игроков</button>` : ''}
    ${canBet(g) ? markets(g, picks) + (g.odds.live ? '<p class="note">Расчётные кэфы по счёту и времени, не букмекерские</p>' : '')
      : soon(g) ? '<p class="note">Коэффициенты появятся ближе к матчу</p>' : g.state === 'in' ? '<p class="note">Приём лайва закрыт</p>' : ''}
    ${bets.length ? `<ul class="mini">${bets.map(({ b, l }) => `<li>${dot(S, b.user_id)}<span>${esc(b.user)}: ${esc(pickLabel(l, g))}, ${b.legs.length > 1 ? 'в экспрессе' : `${b.stake} € × ${odd(b.odds)}`}</span>${b.legs.length > 1 ? legMark(l) : betResult(b)}</li>`).join('')}</ul>` : ''}</article>`;
}
function byDay(S, list, picks) {
  const days = new Map();
  for (const g of list) days.set(day(g.start), [...(days.get(day(g.start)) ?? []), g]);
  return [...days].map(([d, gs]) => `<h2>${d}</h2><div class="grid">${gs.map((g) => card(S, g, picks)).join('')}</div>`).join('');
}
export function gamesView(S, ui) {
  const past = ui.games === 'past';
  const live = past ? [] : S.games.filter((g) => g.state === 'in');
  const list = past ? S.games.filter((g) => g.state === 'post').reverse() : S.games.filter((g) => g.state === 'pre');
  const seg = [['next', 'Ближайшие'], ['past', 'Сыгранные']];
  return `<div class="segment" role="group" aria-label="Какие матчи показать">${seg.map(([k, n]) => `<button data-set="games:${k}" aria-pressed="${ui.games === k}">${n}</button>`).join('')}</div>
    ${live.length ? `<h2>Идут сейчас</h2><div class="grid">${live.map((g) => card(S, g, ui.picks)).join('')}</div>` : ''}
    ${byDay(S, list, ui.picks) || live.length ? byDay(S, list, ui.picks) : `<p class="empty">${past ? 'За последние полтора дня матчей не было.' : 'Ближайших матчей пока нет.'}</p>`}`;
}

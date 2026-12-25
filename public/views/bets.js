import { esc, euro, odd, time, date, pickLabel, betLabel, betResult, legMark, dot, liveTag } from '../format.js';

const match = (g) => `${esc(g.home.name)} – ${esc(g.away.name)}, ${g.state === 'pre' ? `${date(g.start)}, ${time(g.start)}` : `<span class="num">${g.home.score}:${g.away.score}</span>`}`;

// foot: в личном кабинете вместо имени игрока кнопки
export const betRow = (S, b, foot = `<span>${dot(S, b.user_id)}${esc(b.user)}</span>`) => `<li><div class="what-bet"><b>${esc(betLabel(b))}${b.live ? liveTag : ''}</b>
      ${b.legs.length > 1 ? `<ol class="legs">${b.legs.map((l) => `<li>${legMark(l)}<div>${esc(pickLabel(l, l.game))} <b class="num">${odd(l.odds)}</b><small>${match(l.game)}</small></div></li>`).join('')}</ol>` : `<span>${match(b.legs[0].game)}</span>`}
      ${foot}</div>
      <div class="end">${betResult(b)}<span class="num">${b.stake} € × ${odd(b.odds)}</span>${b.status === 'pending' ? `<span class="num">выплата ${euro(b.stake * b.odds)}</span>` : ''}</div></li>`;

export function betsView(S, ui) {
  const tabs = [['all', 'Все'], ['open', 'Активные'], ['express', 'Экспрессы'], ['live', 'Лайв'], ...S.users.map((u) => [String(u.id), u.name])];
  const show = { all: () => true, open: (b) => b.status === 'pending' || b.status === 'check', express: (b) => b.legs.length > 1, live: (b) => b.live }[ui.bets] ?? ((b) => String(b.user_id) === ui.bets);
  const list = S.bets.filter(show);
  return `<div class="segment" role="group" aria-label="Какие ставки показать">${tabs.map(([k, n]) => `<button data-set="bets:${k}" aria-pressed="${ui.bets === k}">${esc(n)}</button>`).join('')}</div>
    ${list.length ? `<ul class="card list">${list.map((b) => betRow(S, b)).join('')}</ul>` : '<p class="empty">Здесь пока нет ставок. Выбери коэффициент на вкладке «Матчи», а для экспресса сразу несколько.</p>'}`;
}

import { esc, euro, odd, time, date, pickLabel, betResult, dot } from '../format.js';

export function betsView(S, ui) {
  const tabs = [['all', 'Все'], ['open', 'Активные'], ...S.users.map((u) => [String(u.id), u.name])];
  const list = S.bets.filter((b) => ui.bets === 'all' || (ui.bets === 'open' ? b.status === 'pending' : String(b.user_id) === ui.bets));
  const row = (b) => {
    const g = b.game;
    return `<li><div><b>${esc(pickLabel(b, g))}</b>
      <span>${esc(g.home.name)} – ${esc(g.away.name)}, ${g.state === 'pre' ? `${date(g.start)}, ${time(g.start)}` : `<span class="num">${g.home.score}:${g.away.score}</span>`}</span>
      <span>${dot(S, b.user_id)}${esc(b.user)}</span></div>
      <div class="end">${betResult(b)}<span class="num">${b.stake} € × ${odd(b.odds)}</span>${b.status === 'pending' ? `<span class="num">выплата ${euro(b.stake * b.odds)}</span>` : ''}</div></li>`;
  };
  return `<div class="segment" role="group" aria-label="Чьи ставки показать">${tabs.map(([k, n]) => `<button data-set="bets:${k}" aria-pressed="${ui.bets === k}">${esc(n)}</button>`).join('')}</div>
    ${list.length ? `<ul class="card list">${list.map(row).join('')}</ul>` : '<p class="empty">Здесь пока нет ставок. Выбери коэффициент на вкладке «Матчи».</p>'}`;
}

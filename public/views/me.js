import { esc, euro, odd, avatar } from '../format.js';
import { betRow } from './bets.js';

// почему ставку нельзя удалить или изменить. Окончательно решает база, здесь только подсказка
export function lockReason(b, now = Date.now()) {
  if (b.live) return 'Лайв-ставку изменить нельзя';
  if (b.status !== 'pending') return 'Ставка уже рассчитана';
  if (b.legs.some((l) => l.status !== 'pending' || l.game.state !== 'pre' || l.game.start <= now)) return 'Матч начался, изменить уже нельзя';
  if (b.topped) return 'После неё было пополнение, изменить уже нельзя';
  return null;
}

const isOpen = (b) => b.status === 'pending' || b.status === 'check';
function actions(b) {
  if (!isOpen(b)) return '';
  const why = lockReason(b);
  return why ? `<small class="why">${why}</small>`
    : `<div class="acts"><button class="chip" data-change="${b.id}">Изменить</button><button class="chip bad" data-remove="${b.id}">Удалить</button></div>`;
}
// видит только админ, права всё равно проверяет база
const names = (S) => (S.me.admin ? `<h2>Имена игроков</h2><ul class="card list">${S.users.map((u) => `<li><div><b>${esc(u.official ?? 'Имя не задано')}</b><span>${u.nicked ? 'Ник' : 'Логин'}: ${esc(u.nick)}</span></div><button class="chip" data-official="${u.id}" aria-label="Изменить имя: ${esc(u.name)}">Изменить</button></li>`).join('')}</ul>` : '');
export function meView(S, ui) {
  const mine = S.bets.filter((b) => b.user_id === S.me.id), open = mine.filter(isOpen), done = mine.filter((b) => !isOpen(b));
  const list = ui.mine === 'done' ? done : open;
  const sum = (f) => open.reduce((s, b) => s + f(b), 0);
  const tiles = [['На балансе', euro(S.me.balance)], ['В игре', euro(sum((b) => b.stake * 100))], ['Выплата до', euro(sum((b) => b.stake * b.odds))]];
  return `<section><div class="profile">${avatar(S, S.me, 96)}<h1>${esc(S.me.name)}${S.me.name !== S.me.login ? `<small>вход: ${esc(S.me.login)}</small>` : ''}</h1><div class="acts"><button class="primary" data-profile>Ник и фото</button><button class="chip" data-out>Выйти</button></div></div>
    <div class="tiles">${tiles.map(([k, v]) => `<div><span>${k}</span><b class="num">${v}</b></div>`).join('')}</div></section>
    <div class="segment" role="group" aria-label="Какие ставки показать">${[['open', `Активные (${open.length})`], ['done', `История (${done.length})`]].map(([k, n]) => `<button data-set="mine:${k}" aria-pressed="${ui.mine === k}">${n}</button>`).join('')}</div>
    ${list.length ? `<ul class="card list">${list.map((b) => betRow(S, b, actions(b))).join('')}</ul>` : `<p class="empty">${ui.mine === 'done' ? 'Рассчитанных ставок пока нет.' : 'Активных ставок нет. Выбери коэффициент на вкладке «Матчи».'}</p>`}
    ${open.length ? '<p class="note">Изменить или удалить ставку можно до начала первого матча в ней. Новая ставка принимается по текущим кэфам.</p>' : ''}${names(S)}`;
}

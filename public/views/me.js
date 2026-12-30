import { esc, euro, odd, avatar } from '../format.js';
import { betRow } from './bets.js';
import { TEAMS, emblem, fan } from '../teams.js';
import { quota, rulesText } from '../props.js';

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
// голоса всех: у кого команда в тройке, та и выше
export function votes(S) {
  const by = new Map();
  for (const u of S.users) for (const t of u.teams ?? []) if (TEAMS[t]) by.set(t, [...(by.get(t) ?? []), u.name]);
  return [...by].map(([team, who]) => ({ team, who })).sort((a, b) => b.who.length - a.who.length || TEAMS[a.team][0].localeCompare(TEAMS[b.team][0]));
}
const crest = (t, w) => `<img src="${emblem(t)}" alt="${TEAMS[t][0]}" title="${TEAMS[t][0]}" width="${w}" height="${w}">`;
function fans(S) {
  const list = votes(S), mine = (S.me.teams ?? []).filter((t) => TEAMS[t]);
  return `<h2>Любимые команды</h2><section class="card solo">${mine.length ? `<div class="trio">${mine.map((t) => crest(t, 64)).join('')}</div>` : '<p>Выбери три команды, и сайт будет в их цветах.</p>'}<button class="chip more" data-teams>${mine.length ? 'Изменить выбор' : 'Выбрать топ-3'}</button></section>
    ${list.length ? `<ul class="card list fans">${list.map(({ team, who }) => `<li>${crest(team, 36)}<div><b>${TEAMS[team][0]}</b><span>${who.map(esc).join(', ')}</span></div><b class="num">${who.length}</b></li>`).join('')}</ul>` : ''}`;
}
function rules(S) {
  const q = quota(S);
  return S.me.limits ? `<p class="note">Твои правила: ${rulesText(S.me.limits)}.${q ? ` Осталось сейчас: ${q.left}.` : ''}</p>` : '';
}
export function meView(S, ui) {
  const mine = S.bets.filter((b) => b.user_id === S.me.id), open = mine.filter(isOpen), done = mine.filter((b) => !isOpen(b));
  const list = ui.mine === 'done' ? done : open;
  const sum = (f) => open.reduce((s, b) => s + f(b), 0);
  const tiles = [['На балансе', euro(S.me.balance)], ['В игре', euro(sum((b) => b.stake * 100))], ['Выплата до', euro(sum((b) => b.stake * b.odds))]];
  return `<section><div class="profile">${avatar(S, S.me, 96)}<h1>${esc(S.me.name)}${S.me.name !== S.me.login ? `<small>вход: ${esc(S.me.login)}</small>` : ''}</h1><div class="acts"><button class="primary" data-profile>Ник и фото</button><button class="chip" data-out>Выйти</button></div><button class="chip" data-calm>${fan.off() ? 'Включить' : 'Выключить'} анимированный дизайн</button></div>
    <div class="tiles">${tiles.map(([k, v]) => `<div><span>${k}</span><b class="num">${v}</b></div>`).join('')}</div>${rules(S)}</section>
    <div class="segment" role="group" aria-label="Какие ставки показать">${[['open', `Активные (${open.length})`], ['done', `История (${done.length})`]].map(([k, n]) => `<button data-set="mine:${k}" aria-pressed="${ui.mine === k}">${n}</button>`).join('')}</div>
    ${list.length ? `<ul class="card list">${list.map((b) => betRow(S, b, actions(b))).join('')}</ul>` : `<p class="empty">${ui.mine === 'done' ? 'Рассчитанных ставок пока нет.' : 'Активных ставок нет. Выбери коэффициент на вкладке «Матчи».'}</p>`}
    ${open.length ? '<p class="note">Изменить или удалить ставку можно до начала первого матча в ней. Новая ставка принимается по текущим кэфам.</p>' : ''}${fans(S)}${names(S)}`;
}

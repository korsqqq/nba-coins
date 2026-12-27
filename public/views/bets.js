import { esc, euro, odd, time, date, day, tone, plural, pickLabel, betLabel, betResult, legMark, dot, liveTag, avatar } from '../format.js';
import { groupBets, isOpen } from '../stats.js';

const match = (g) => `${esc(g.home.name)} – ${esc(g.away.name)}, ${g.state === 'pre' ? `${date(g.start)}, ${time(g.start)}` : `<span class="num">${g.home.score}:${g.away.score}</span>`}`;

// сколько игрок набрал на самом деле
const fact = (l) => (!l.player_id || l.status === 'pending' ? '' : l.actual === null ? ', игрок не вышел или матч отменён' : l.market === 'dd' || l.market === 'td' ? '' : `, набрано ${l.actual}`);
// foot: в личном кабинете вместо имени игрока кнопки
export const betRow = (S, b, foot = `<span>${dot(S, b.user_id)}${esc(b.user)}</span>`) => `<li><div class="what-bet"><b>${esc(betLabel(b))}${b.live ? liveTag : ''}</b>
      ${b.legs.length > 1 ? `<ol class="legs">${b.legs.map((l) => `<li>${legMark(l)}<div>${esc(pickLabel(l, l.game))} <b class="num">${odd(l.odds)}</b><small>${match(l.game)}${fact(l)}</small></div></li>`).join('')}</ol>` : `<span>${match(b.legs[0].game)}${fact(b.legs[0])}</span>`}
      ${foot}</div>
      <div class="end">${betResult(b)}<span class="num">${b.stake} € × ${odd(b.odds)}</span>${b.status === 'pending' ? `<span class="num">выплата ${euro(b.stake * b.odds)}</span>` : ''}</div></li>`;

// общие для «Ставок» и «Статистики»: переключатель и строка, которая раскрывается до самих ставок
export const segment = (key, now, items, label) => `<div class="segment" role="group" aria-label="${label}">${items.map(([k, n]) => `<button data-set="${key}:${k}" aria-pressed="${now === String(k)}">${n}</button>`).join('')}</div>`;
export const money = (v) => `<b class="num ${tone(v)}">${euro(v, true)}</b>`;
export const score = (x) => [`${x.won}–${x.lost}`, x.push && `${x.push} ${plural(x.push, 'возврат', 'возврата', 'возвратов')}`].filter(Boolean).join(', ');
export const betCount = (n) => `${n} ${plural(n, 'ставка', 'ставки', 'ставок')}`;
// shown: раскрыта ли строка, пока игрок её не трогал
export function fold(S, ui, key, x, { title, note, sum, extra = '', shown = false, foot }) {
  const id = shown ? `${key}-shown` : key, on = ui.open.has(id) !== shown;
  return `<li class="fold"><button data-fold="${esc(id)}" aria-expanded="${on}">${title}<span class="end">${sum}<small>${note}</small></span><i class="arrow" aria-hidden="true">›</i></button>
    ${on ? `<div class="inside">${extra}<ul class="list">${x.bets.map((b) => betRow(S, b, foot)).join('')}</ul></div>` : ''}</li>`;
}

const BY = [['date', 'По датам'], ['game', 'По матчам'], ['user', 'По участникам']];
const KINDS = [['all', 'Все'], ['open', 'Активные'], ['done', 'Завершённые'], ['express', 'Экспрессы'], ['live', 'Лайв']];
const SHOW = { open: isOpen, done: (b) => !isOpen(b), express: (b) => b.legs.length > 1, live: (b) => b.live };
const NOTES = { date: 'Дата матча, у экспресса последнего.', game: 'Экспресс показан в каждом своём матче.' };
const logo = (t) => (t.logo ? `<img src="${esc(t.logo)}" alt="" width="28" height="28" decoding="sync">` : '');
const who = (title, note) => `<span class="who"><b>${title}</b><small>${note}</small></span>`;
// справа в строке: итог рассчитанных ставок, а пока их нет, сумма в игре
const result = (x) => (x.count || x.push ? { sum: money(x.profit), note: score(x) } : x.open ? { sum: `<b class="num">${euro(x.inPlay)}</b>`, note: 'в игре' } : { sum: '<b>–</b>', note: 'отменены' });
const count = (x) => [x.open < x.bets.length && betCount(x.bets.length), x.open && `${x.open} ${plural(x.open, 'активная', 'активные', 'активных')}`].filter(Boolean).join(', ');

const HEADS = {
  date: (S, x) => ({ title: who(day(x.key), count(x)), ...result(x) }),
  game: (S, { game: g, ...x }) => ({
    title: `<span class="duo">${logo(g.home)}${logo(g.away)}</span>${who(`${esc(g.home.name)} – ${esc(g.away.name)}`, `${date(g.start)}, ${g.state === 'pre' ? time(g.start) : `<span class="num">${g.home.score}:${g.away.score}</span>`}${g.state === 'in' ? ', идёт' : ''}`)}`,
    sum: `<b class="num">${x.tried ? `${x.hit} из ${x.tried}` : x.bets.length}</b>`, note: x.tried ? 'угадано' : plural(x.bets.length, 'ставка', 'ставки', 'ставок'),
  }),
  user: (S, x) => { const u = S.users.find((v) => v.id === x.key) ?? { id: x.key, name: x.bets[0].user }; return { title: `${avatar(S, u)}${who(esc(u.name), count(x))}`, ...result(x), foot: '' }; },
};

export function betsView(S, ui) {
  const by = ui.betsBy, player = by === 'user' ? 'all' : ui.betsWho; // по игрокам и так видно всех
  const list = S.bets.filter((b) => (SHOW[ui.bets]?.(b) ?? true) && (player === 'all' || String(b.user_id) === player));
  const groups = groupBets(list, by, S.me.id), active = by !== 'user' && groups.some((x) => x.open);
  return `${segment('betsBy', by, BY, 'Как сгруппировать ставки')}
    <div class="filters">${by === 'user' ? '' : segment('betsWho', player, [['all', 'Все участники'], ...S.users.map((u) => [u.id, `${dot(S, u.id)}${esc(u.name)}`])], 'Чьи ставки')}${segment('bets', ui.bets, KINDS, 'Какие ставки')}</div>
    ${groups.length ? `<ul class="card folds">${groups.map((x, i) => fold(S, ui, `bets-${by}-${x.key}`, x, { shown: active ? x.open > 0 : i === 0, ...HEADS[by](S, x) })).join('')}</ul>${NOTES[by] ? `<p class="note">${NOTES[by]}</p>` : ''}`
      : `<p class="empty">${S.bets.length ? 'Таких ставок нет.' : 'Здесь пока нет ставок. Выбери коэффициент на вкладке «Матчи», а для экспресса сразу несколько.'}</p>`}`;
}

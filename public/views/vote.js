// Прогнозы на сезон и голосование за лучших по позициям. Денег здесь нет, выбор хранит и проверяет база
import { esc, avatar, plural, date } from '../format.js';
import { TEAMS } from '../teams.js';
import { crest, votesBanner } from './fans.js';
import { face } from './players.js';

export const EAST = 'ATL BOS BKN CHA CHI CLE DET IND MIA MIL NY ORL PHI TOR WSH'.split(' ');
export const conf = (side) => Object.keys(TEAMS).filter((t) => !side || EAST.includes(t) === (side === 'e'));
const team = (key, label, pts, side) => ({ key, label, pts, side, kind: 'team', n: 1 });
const player = (key, label, pts, extra) => ({ key, label, pts, kind: 'player', n: 1, ...extra });
// pts: очки за каждое попадание
export const SEASON = [
  ['Кто выйдет в плей-офф', [['e', 'Восток'], ['w', 'Запад']].map(([s, l]) => ({ ...team(`po_${s}`, l, 1, s), n: 8 }))],
  ['Кто победит', [team('champ', 'Чемпион НБА', 5), team('fin_e', 'Чемпион Востока', 3, 'e'), team('fin_w', 'Чемпион Запада', 3, 'w'), team('best', 'Первое место в регулярке', 2)]],
  ['Награды', [player('mvp', 'MVP сезона', 3), player('dpoy', 'Лучший защитник', 3), player('roy', 'Новичок года', 3, { rookie: true }), player('mip', 'Самый прогрессирующий', 3), player('smoy', 'Шестой игрок', 3), player('fmvp', 'MVP финала', 3)]],
  ['Лидеры сезона', [player('pts', 'Больше всех очков', 2), player('reb', 'Больше всех подборов', 2), player('ast', 'Больше всех передач', 2)]],
];
const POSITION = [['pg', 'Разыгрывающий', 'GFC'], ['sg', 'Атакующий защитник', 'GFC'], ['sf', 'Лёгкий форвард', 'FGC'], ['pf', 'Тяжёлый форвард', 'FCG'], ['c', 'Центровой', 'CFG']];
// order: каких игроков показывать первыми. Остальные тоже доступны: у ESPN позиции примерные
export const BEST = [['e', 'Восток'], ['w', 'Запад']].map(([s, name]) => [name, POSITION.map(([k, label, order]) => player(`as_${s}_${k}`, label, 0, { side: s, order }))]);
export const question = (key) => [...SEASON, ...BEST].flatMap(([, list]) => list).find((q) => q.key === key);

const id = (x) => x.id ?? x, name = (x) => x.name ?? TEAMS[x]?.[0] ?? x;
const pic = (x, w) => (x.id ? face(x, Math.round(w * 1.3)) : TEAMS[x] ? crest(x, w) : '');
export const mine = (S, key) => S.votes.picks[key]?.[S.me.id] ?? [];
// кандидаты вопроса: у кого больше голосов, тот выше
export function tally(S, key) {
  const by = new Map(), picks = S.votes.picks[key] ?? {}, voters = S.users.filter((u) => picks[u.id]);
  for (const u of voters) for (const x of picks[u.id]) { const c = by.get(id(x)) ?? { x, who: [] }; c.who.push(u); by.set(id(x), c); }
  return { total: voters.length, list: [...by.values()].sort((a, b) => b.who.length - a.who.length || name(a.x).localeCompare(name(b.x))) };
}
// очки за вопросы, где итог уже внесён
export function board(S) {
  const done = SEASON.flatMap(([, list]) => list).filter((q) => S.votes.results[q.key]);
  return done.length ? S.users.map((u) => ({ u, points: done.reduce((s, q) => { const right = S.votes.results[q.key].map(id); return s + q.pts * (S.votes.picks[q.key]?.[u.id] ?? []).filter((x) => right.includes(id(x))).length; }, 0) }))
    .filter(({ u }) => done.some((q) => S.votes.picks[q.key]?.[u.id])).sort((a, b) => b.points - a.points || a.u.id - b.u.id) : [];
}
export const closed = (S, q) => !q.key.startsWith('as_') && S.now >= S.votes.until;

function detail(S, q) {
  const { total, list } = tally(S, q.key), result = S.votes.results[q.key], right = result?.map(id) ?? [];
  const nobody = q.n > 1 && total ? conf(q.side).filter((t) => !list.some((c) => c.x === t)) : [];
  return `<div class="answers">${result ? `<p class="fact"><b>Итог:</b> ${result.map((x) => esc(name(x))).join(', ')}</p>` : ''}
    ${total ? `<ul class="votes">${list.map(({ x, who }) => `<li>${pic(x, 36)}<div><p><b>${esc(name(x))}${right.includes(id(x)) ? ' <span class="good">✓<span class="sr"> верно</span></span>' : ''}</b><b class="num">${who.length}<span class="sr"> ${plural(who.length, 'голос', 'голоса', 'голосов')}</span></b></p>
      <i class="track" aria-hidden="true"><i style="width:${(who.length / total) * 100}%"></i></i>
      <span class="voters">${who.map((u) => `<span>${avatar(S, u, 20)}${esc(u.name)}</span>`).join('')}</span></div></li>`).join('')}</ul>` : '<p class="note">Пока никто не выбрал.</p>'}
    ${nobody.length ? `<p class="note">Не выйдут, по мнению всех: ${nobody.map((t) => TEAMS[t][0]).join(', ')}.</p>` : ''}
    ${S.me.admin && q.pts ? `<button class="link" data-result="${q.key}">${result ? 'Изменить итог' : 'Внести итог'}</button>` : ''}</div>`;
}
function row(S, ui, q) {
  const my = mine(S, q.key), on = ui.open.has(`v:${q.key}`), many = q.n > 1;
  return `<div class="fold ask"><div><button data-fold="v:${q.key}" aria-expanded="${on}">${many ? '' : `<span class="slot">${my.length ? pic(my[0], 40) : '<i aria-hidden="true">?</i>'}</span>`}
      <span class="who"><b>${q.label}</b>${many && my.length ? `<span class="minis">${my.map((t) => crest(t, 24)).join('')}</span>` : `<small>${my.length ? esc(name(my[0])) : many ? '8 команд, пока не выбраны' : 'Ещё не выбрано'}</small>`}</span><i class="arrow" aria-hidden="true">›</i></button>
      ${closed(S, q) ? '' : `<button class="chip${my.length ? '' : ' todo'}" data-vote="${q.key}" aria-label="${my.length ? 'Изменить' : 'Выбрать'}: ${q.label}">${my.length ? 'Изменить' : 'Выбрать'}</button>`}</div>
    ${on ? detail(S, q) : ''}</div>`;
}
const group = (S, ui, title, list) => `<h2>${title}</h2><section class="card folds">${list.map((q) => row(S, ui, q)).join('')}</section>`;
const count = (S, groups) => { const all = groups.flatMap(([, l]) => l); return `${all.filter((q) => mine(S, q.key).length).length} из ${all.length}`; };

function season(S, ui) {
  const points = board(S), shut = S.now >= S.votes.until;
  return `<p class="note lead">${shut ? 'Прогнозы на сезон закрыты.' : `Выбрано ${count(S, SEASON)}. Менять можно до ${date(S.votes.until)}.`} Без денег, за верный прогноз очки.</p>
    ${points.length ? `<h2>Очки</h2><ul class="card list">${points.map(({ u, points: p }) => `<li><div class="player">${avatar(S, u, 32)}<b>${esc(u.name)}</b></div><b class="num">${p}</b></li>`).join('')}</ul>` : ''}
    ${SEASON.map(([t, list]) => group(S, ui, t, list)).join('')}
    <p class="note">Очки: команда в плей-офф 1, чемпион 5, чемпион конференции 3, первое место 2, награда 3, лидер сезона 2. Нажми на строку, чтобы увидеть выбор всех.</p>`;
}
function best(S, ui) {
  return `<p class="note lead">Выбрано ${count(S, BEST)}. Менять можно в любой момент.</p>${BEST.map(([title, list]) => {
    const five = list.map((q) => [q, tally(S, q.key).list[0]]);
    return `<h2>${title}</h2>${five.some(([, c]) => c) ? `<div class="five" role="group" aria-label="${title}: сборная по голосам">${five.map(([q, c]) => `<div>${c ? face(c.x, 60) : '<i aria-hidden="true">?</i>'}<b>${c ? esc(c.x.name.split(' ').slice(1).join(' ') || c.x.name) : '–'}</b><small>${q.key.slice(5).toUpperCase()}</small></div>`).join('')}</div>` : ''}
      <section class="card folds">${list.map((q) => row(S, ui, q)).join('')}</section>`;
  }).join('')}<p class="note">Над списком сборная по голосам. Нажми на строку, чтобы увидеть, кто за кого.</p>`;
}
export const voteView = (S, ui) => `${votesBanner(S, ui.open)}<div class="segment" role="group" aria-label="Что показать">${[['season', 'На сезон'], ['best', 'Лучшие по позициям']].map(([k, n]) => `<button data-set="vote:${k}" aria-pressed="${ui.vote === k}">${n}</button>`).join('')}</div>
  ${ui.vote === 'best' ? best(S, ui) : season(S, ui)}`;

// порядок игроков команды в списке выбора
export const sortFor = (q, players) => [...players].sort((a, b) => (q.rookie ? b.rookie - a.rookie : 0) || (q.order ? q.order.indexOf(a.pos) - q.order.indexOf(b.pos) : 0) || a.name.localeCompare(b.name));

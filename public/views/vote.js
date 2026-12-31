// Прогнозы на сезон и голосование за лучших по позициям. Денег здесь нет, выбор хранит и проверяет база
import { esc, avatar, plural, date, until } from '../format.js';
import { TEAMS } from '../teams.js';
import { crest, votesBanner } from './fans.js';
import { face } from './players.js';
import { tr, locale } from '../i18n.js';

export const EAST = 'ATL BOS BKN CHA CHI CLE DET IND MIA MIL NY ORL PHI TOR WSH'.split(' ');
export const conf = (side) => Object.keys(TEAMS).filter((t) => !side || EAST.includes(t) === (side === 'e'));
const team = (key, label, pts, side) => ({ key, label, pts, side, kind: 'team', n: 1 });
const player = (key, label, pts, extra) => ({ key, label, pts, kind: 'player', n: 1, ...extra });
// pts: очки за каждое попадание
export const SEASON = [
  [tr('Кто выйдет в плей-офф'), [['e', tr('Восток')], ['w', tr('Запад')]].map(([s, l]) => ({ ...team(`po_${s}`, l, 1, s), n: 8 }))],
  [tr('Кто победит'), [team('champ', tr('Чемпион НБА'), 5), team('fin_e', tr('Чемпион Востока'), 3, 'e'), team('fin_w', tr('Чемпион Запада'), 3, 'w'), team('best', tr('Первое место в регулярке'), 2)]],
  [tr('Награды'), [player('mvp', tr('MVP сезона'), 3), player('dpoy', tr('Лучший защитник'), 3), player('roy', tr('Новичок года'), 3, { rookie: true }), player('mip', tr('Самый прогрессирующий'), 3), player('smoy', tr('Шестой игрок'), 3), player('fmvp', tr('MVP финала'), 3)]],
  [tr('Лидеры сезона'), [player('pts', tr('Больше всех очков'), 2), player('reb', tr('Больше всех подборов'), 2), player('ast', tr('Больше всех передач'), 2)]],
];
const POSITION = [['pg', tr('Разыгрывающий'), 'GFC'], ['sg', tr('Атакующий защитник'), 'GFC'], ['sf', tr('Лёгкий форвард'), 'FGC'], ['pf', tr('Тяжёлый форвард'), 'FCG'], ['c', tr('Центровой'), 'CFG']];
// order: каких игроков показывать первыми. Остальные тоже доступны: у ESPN позиции примерные
export const BEST = [['e', tr('Восток')], ['w', tr('Запад')]].map(([s, name]) => [name, POSITION.map(([k, label, order]) => player(`as_${s}_${k}`, label, 0, { side: s, order }))]);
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
// ---------- туры ----------
const ALL = SEASON.flatMap(([, list]) => list);
export const started = (S) => S.votes.rounds.filter((r) => r.opens <= S.now);
// выбор на момент тура: если в нём ничего не меняли, действует прошлый
export function at(S, key, user, n) {
  const log = S.votes.log[key]?.[user] ?? {}, last = Math.max(0, ...Object.keys(log).map(Number).filter((r) => r <= n));
  return log[last] ?? null;
}
const same = (a, b) => a.length === b.length && a.every((x) => b.some((y) => id(x) === id(y)));
// ранний прогноз дороже: в первом туре из четырёх очки x4, в последнем x1
export const weight = (S, r) => S.votes.rounds.length - S.votes.rounds.indexOf(r);
// очки за вопросы, где итог уже внесён, по турам
export function board(S) {
  const done = ALL.filter((q) => S.votes.results[q.key]);
  return done.length ? S.users.map((u) => ({ u, by: started(S).map((r) => done.reduce((s, q) => { const right = S.votes.results[q.key].map(id); return s + q.pts * (at(S, q.key, u.id, r.n) ?? []).filter((x) => right.includes(id(x))).length; }, 0) * weight(S, r)) }))
    .map((x) => ({ ...x, points: x.by.reduce((a, b) => a + b, 0) }))
    .filter(({ u }) => done.some((q) => S.votes.picks[q.key]?.[u.id])).sort((a, b) => b.points - a.points || a.u.id - b.u.id) : [];
}
export const closed = (S, q) => !q.key.startsWith('as_') && S.now >= S.votes.until;

function detail(S, q) {
  const { total, list } = tally(S, q.key), result = S.votes.results[q.key], right = result?.map(id) ?? [];
  const nobody = q.n > 1 && total ? conf(q.side).filter((t) => !list.some((c) => c.x === t)) : [];
  return `<div class="answers">${result ? `<p class="fact"><b>${tr('Итог:')}</b> ${result.map((x) => esc(name(x))).join(', ')}</p>` : ''}
    ${total ? `<ul class="votes">${list.map(({ x, who }) => `<li>${pic(x, 36)}<div><p><b>${esc(name(x))}${right.includes(id(x)) ? ` <span class="good">✓<span class="sr"> ${tr('верно')}</span></span>` : ''}</b><b class="num">${who.length}<span class="sr"> ${plural(who.length, tr('голос'), tr('голоса'), tr('голосов'))}</span></b></p>
      <i class="track" aria-hidden="true"><i style="width:${(who.length / total) * 100}%"></i></i>
      <span class="voters">${who.map((u) => `<span>${avatar(S, u, 20)}${esc(u.name)}</span>`).join('')}</span></div></li>`).join('')}</ul>` : `<p class="note">${tr('Пока никто не выбрал.')}</p>`}
    ${nobody.length ? `<p class="note">${tr`Не выйдут, по мнению всех: ${nobody.map((t) => TEAMS[t][0]).join(', ')}.`}</p>` : ''}
    ${S.me.admin && q.pts ? `<button class="link" data-result="${q.key}">${result ? tr('Изменить итог') : tr('Внести итог')}</button>` : ''}</div>`;
}
function row(S, ui, q) {
  const my = mine(S, q.key), on = ui.open.has(`v:${q.key}`), many = q.n > 1;
  return `<div class="fold ask"><div><button data-fold="v:${q.key}" aria-expanded="${on}">${many ? '' : `<span class="slot">${my.length ? pic(my[0], 40) : '<i aria-hidden="true">?</i>'}</span>`}
      <span class="who"><b>${q.label}</b>${many && my.length ? `<span class="minis">${my.map((t) => crest(t, 24)).join('')}</span>` : `<small>${my.length ? esc(name(my[0])) : many ? tr('8 команд, пока не выбраны') : tr('Ещё не выбрано')}</small>`}</span><i class="arrow" aria-hidden="true">›</i></button>
      ${closed(S, q) ? '' : `<button class="chip${my.length ? '' : ' todo'}" data-vote="${q.key}" aria-label="${my.length ? tr('Изменить') : tr('Выбрать')}: ${q.label}">${my.length ? tr('Изменить') : tr('Выбрать')}</button>`}</div>
    ${on ? detail(S, q) : ''}</div>`;
}
const group = (S, ui, title, list) => `<h2>${title}</h2><section class="card folds">${list.map((q) => row(S, ui, q)).join('')}</section>`;
const count = (S, groups) => { const all = groups.flatMap(([, l]) => l); return tr`${all.filter((q) => mine(S, q.key).length).length} из ${all.length}`; };

function status(S) {
  const { rounds } = S.votes, now = rounds.find((r) => r.opens <= S.now && S.now < r.closes), next = rounds.find((r) => r.opens > S.now);
  const later = next ? ` ${tr`Следующий тур: ${date(next.opens)} – ${date(next.closes)}.`}` : '';
  return now ? `<b>${tr`Тур ${now.n} из ${rounds.length}.`}</b> ${tr`Выбрано ${count(S, SEASON)}. Менять можно до ${until(now.closes)}, потом выбор зафиксируется.${now.n > 1 ? ` ${tr('Прошлый выбор уже стоит, меняй только то, в чём передумал.')}` : ''}${later}`}`
    : `<b>${tr('Прогнозы зафиксированы.')}</b>${later || ` ${tr('Все туры прошли.')}`}`;
}
function season(S, ui) {
  const points = board(S), rounds = started(S);
  return `<p class="note lead">${status(S)}</p>
    ${points.length ? `<h2>${tr('Очки')}</h2><ul class="card list">${points.map(({ u, points: p, by }) => `<li><div class="player">${avatar(S, u, 32)}<div><b>${esc(u.name)}</b><span>${by.map((x, i) => tr`тур ${rounds[i].n}: ${x}`).join(' · ')}</span></div></div><b class="num">${p}</b></li>`).join('')}</ul>` : ''}
    ${SEASON.map(([t, list]) => group(S, ui, t, list)).join('')}
    <p class="note">${tr`Без денег, за верный прогноз очки: чемпион 5, награда или чемпион конференции 3, первое место или лидер сезона 2, команда в плей-офф 1. Чем раньше угадал, тем дороже: ${S.votes.rounds.map((r) => tr`тур ${r.n} ×${weight(S, r)}`).join(', ')}.`}</p>`;
}

// ---------- динамика: как мнения менялись от тура к туру ----------
export function facts(S) {
  const rounds = started(S), last = rounds.at(-1)?.n ?? 0;
  const rows = S.users.map((u) => {
    let moves = 0, alone = 0, crowd = 0, total = 0;
    for (const q of ALL) {
      rounds.forEach((r, i) => { const a = i ? at(S, q.key, u.id, rounds[i - 1].n) : null, b = at(S, q.key, u.id, r.n); if (a && b && !same(a, b)) moves++; });
      const { list, total: voters } = tally(S, q.key);
      if (voters < 2) continue;
      for (const x of at(S, q.key, u.id, last) ?? []) { const n = list.find((c) => id(c.x) === id(x))?.who.length ?? 0; total++; if (n === 1) alone++; if (n * 2 > voters) crowd++; }
    }
    return { u, moves, alone, crowd, total };
  }).filter((x) => ALL.some((q) => at(S, q.key, x.u.id, last)));
  const top = (title, value, text, ok = (x) => value(x) > 0) => {
    const best = Math.max(...rows.map(value)), who = rows.filter((x) => value(x) === best && ok(x));
    return who.length && who.length < rows.length ? [{ title, who: who.map((x) => x.u), text: text(who[0]) }] : [];
  };
  if (rows.length < 2) return [];
  return [
    ...top(tr('Флюгер'), (x) => x.moves, (x) => `${x.moves} ${plural(x.moves, tr('раз передумал'), tr('раза передумал'), tr('раз передумал'))}`),
    ...(rounds.length > 1 ? top(tr('Верен себе'), (x) => -x.moves, (x) => (x.moves ? tr`Менял реже всех: ${x.moves}` : tr('Ни разу не передумал')), () => true) : []),
    ...top(tr('Идёт против всех'), (x) => x.alone, (x) => tr`${x.alone} ${plural(x.alone, tr('выбор'), tr('выбора'), tr('выборов'))}, как ни у кого`),
    ...top(tr('Как большинство'), (x) => (x.total ? x.crowd / x.total : 0), (x) => tr`Совпал с большинством в ${Math.round((x.crowd / x.total) * 100)}%`),
  ];
}
const cols = (S) => `style="--n:${S.votes.rounds.length}"`;
const headRow = (S) => `<div class="grid-row top" role="row"><span role="columnheader">${tr('Кто')}</span>${S.votes.rounds.map((r) => `<span role="columnheader">${tr`Тур ${r.n}`}<small>${new Date(r.closes).toLocaleDateString(locale, { day: '2-digit', month: '2-digit' })}</small></span>`).join('')}</div>`;
const empty = '<span role="cell" class="void">·</span>';
// строка: игрок, столбец: тур. Кольцом отмечен новый выбор
function people(S, q) {
  const users = S.users.filter((u) => S.votes.log[q.key]?.[u.id]);
  return `<div class="path" role="table" aria-label="${q.label}" ${cols(S)}>${headRow(S)}${users.map((u) => `<div class="grid-row" role="row"><span role="rowheader" class="one">${avatar(S, u, 24)}<b>${esc(u.name)}</b></span>${S.votes.rounds.map((r, i) => {
    const now = r.opens <= S.now ? at(S, q.key, u.id, r.n) : null, was = i ? at(S, q.key, u.id, S.votes.rounds[i - 1].n) : null;
    if (!now) return empty;
    const moved = was && !same(was, now);
    return `<span role="cell"${moved ? ' class="moved"' : ''}>${pic(now[0], 32)}<small>${esc(now[0].id ? now[0].name.split(' ').slice(1).join(' ') || now[0].name : name(now[0]))}</small>${moved ? `<span class="sr">${tr('новый выбор')}</span>` : ''}</span>`;
  }).join('')}</div>`).join('')}</div>`;
}
// плей-офф: строка: команда, число: сколько человек в неё верят
function belief(S, q) {
  const n = (t, r) => S.users.filter((u) => at(S, q.key, u.id, r.n)?.includes(t)).length, all = (r) => S.users.filter((u) => at(S, q.key, u.id, r.n)).length;
  const last = started(S).at(-1), teams = conf(q.side).filter((t) => started(S).some((r) => n(t, r))).sort((a, b) => n(b, last) - n(a, last) || name(a).localeCompare(name(b)));
  return `<div class="path" role="table" aria-label="${tr`Плей-офф, ${q.label}: сколько человек верят в команду`}" ${cols(S)}>${headRow(S).replace(tr('Кто'), tr('Команда'))}${teams.map((t) => `<div class="grid-row" role="row"><span role="rowheader" class="one">${crest(t, 24)}<b>${name(t)}</b></span>${S.votes.rounds.map((r, i) => {
    if (r.opens > S.now || !all(r)) return empty;
    const c = n(t, r), d = i && all(S.votes.rounds[i - 1]) ? c - n(t, S.votes.rounds[i - 1]) : 0;
    return `<span role="cell"><b class="num">${c}${d ? ` <em class="${d > 0 ? 'good' : 'bad'}">${d > 0 ? '▲' : '▼'}${Math.abs(d)}</em>` : ''}</b><i class="track" aria-hidden="true"><i style="width:${(c / all(r)) * 100}%"></i></i></span>`;
  }).join('')}</div>`).join('')}</div>`;
}
function path(S, ui) {
  const list = facts(S), any = ALL.filter((q) => S.votes.log[q.key]);
  return `<ol class="steps" ${cols(S)}>${S.votes.rounds.map((r) => { const state = r.opens > S.now ? 'wait' : S.now < r.closes ? 'now' : 'done'; return `<li class="${state}"><i aria-hidden="true">${state === 'done' ? '✓' : r.n}</i><b>${{ wait: tr`с ${date(r.opens)}`, now: tr('Открыт'), done: tr('Закрыт') }[state]}</b><small>${tr`до ${date(r.closes)}`}</small></li>`; }).join('')}</ol>
    ${list.length ? `<div class="facts">${list.map((f) => `<div class="card"><span class="avatars">${f.who.slice(0, 4).map((u) => avatar(S, u, 40)).join('')}</span><small>${f.title}</small><b>${f.who.map((u) => esc(u.name)).join(', ')}</b><span>${f.text}</span></div>`).join('')}</div>` : ''}
    ${any.length ? `<h2>${tr('Как менялся выбор')}</h2><section class="card folds">${any.map((q) => { const on = ui.open.has(`h:${q.key}`); return `<div class="fold ask"><div><button data-fold="h:${q.key}" aria-expanded="${on}"><span class="who"><b>${q.n > 1 ? tr`Плей-офф, ${q.label}` : q.label}</b></span><i class="arrow" aria-hidden="true">›</i></button></div>${on ? (q.n > 1 ? belief(S, q) : people(S, q)) : ''}</div>`; }).join('')}</section>
      <p class="note">${tr`Кольцом отмечен новый выбор. Если в туре ничего не менять, остаётся прошлый.${started(S).length < 2 ? ` ${tr('Сравнивать будет что со второго тура.')}` : ''}`}</p>` : `<p class="empty">${tr('Пока никто не сделал прогноз на сезон.')}</p>`}`;
}
function best(S, ui) {
  return `<p class="note lead">${tr`Выбрано ${count(S, BEST)}. Менять можно в любой момент.`}</p>${BEST.map(([title, list]) => {
    const five = list.map((q) => [q, tally(S, q.key).list[0]]);
    return `<h2>${title}</h2>${five.some(([, c]) => c) ? `<div class="five" role="group" aria-label="${tr`${title}: сборная по голосам`}">${five.map(([q, c]) => `<div>${c ? face(c.x, 60) : '<i aria-hidden="true">?</i>'}<b>${c ? esc(c.x.name.split(' ').slice(1).join(' ') || c.x.name) : '–'}</b><small>${q.key.slice(5).toUpperCase()}</small></div>`).join('')}</div>` : ''}
      <section class="card folds">${list.map((q) => row(S, ui, q)).join('')}</section>`;
  }).join('')}<p class="note">${tr('Над списком сборная по голосам. Нажми на строку, чтобы увидеть, кто за кого.')}</p>`;
}
export const voteView = (S, ui) => `${votesBanner(S, ui.open)}<div class="segment" role="group" aria-label="${tr('Что показать')}">${[['season', tr('Сезон')], ['path', tr('Динамика')], ['best', tr('По позициям')]].map(([k, n]) => `<button data-set="vote:${k}" aria-pressed="${ui.vote === k}">${n}</button>`).join('')}</div>
  ${{ best, path }[ui.vote]?.(S, ui) ?? season(S, ui)}`;

// порядок игроков команды в списке выбора
export const sortFor = (q, players) => [...players].sort((a, b) => (q.rookie ? b.rookie - a.rookie : 0) || (q.order ? q.order.indexOf(a.pos) - q.order.indexOf(b.pos) : 0) || a.name.localeCompare(b.name));

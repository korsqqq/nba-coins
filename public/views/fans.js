// Голосование за топ-3 любимых команд: подсчёт, диаграмма, плашка в «Прогнозах»
import { esc, avatar, plural } from '../format.js';
import { TEAMS, emblem } from '../teams.js';
import { tr } from '../i18n.js';

export const crest = (t, w) => `<img src="${emblem(t)}" alt="${TEAMS[t][0]}" title="${TEAMS[t][0]}" width="${w}" height="${w}" decoding="sync">`;
// выше та, которую выбрало больше людей. При равенстве та, что стоит у них на более высоких местах
const voters = (S) => S.users.filter((u) => !u.no_poll);
export function votes(S) {
  const by = new Map();
  for (const u of voters(S)) (u.teams ?? []).forEach((t, i) => { if (TEAMS[t]) by.set(t, [...(by.get(t) ?? []), { u, place: i + 1 }]); });
  const points = (who) => who.reduce((s, x) => s + 4 - x.place, 0);
  return [...by].map(([team, who]) => ({ team, who: who.sort((a, b) => a.place - b.place) }))
    .sort((a, b) => b.who.length - a.who.length || points(b.who) - points(a.who) || TEAMS[a.team][0].localeCompare(TEAMS[b.team][0]));
}
const voted = (S) => voters(S).filter((u) => u.teams?.length);
// полная полоса: команду выбрали все проголосовавшие
export function votesChart(S) {
  const list = votes(S), all = voted(S).length, rest = voters(S).filter((u) => !u.teams?.length);
  return `<ul class="votes">${list.map(({ team, who }) => `<li>${crest(team, 36)}<div><p><b>${TEAMS[team][0]}</b><b class="num">${who.length}<span class="sr"> ${plural(who.length, tr('голос'), tr('голоса'), tr('голосов'))}</span></b></p>
      <i class="track" aria-hidden="true"><i style="width:${(who.length / all) * 100}%"></i></i>
      <span class="voters">${who.map(({ u, place }) => `<span title="${tr`${place} место в тройке`}">${avatar(S, u, 20)}${esc(u.name)}</span>`).join('')}</span></div></li>`).join('')}</ul>
    <p class="note">${tr`Полная полоса: команду выбрали все, кто голосовал (${all}).${rest.length ? ` ${tr`Ещё не выбрали: ${rest.map((u) => esc(u.name)).join(', ')}.`}` : ''}`}</p>`;
}
export function votesBanner(S, open) {
  const list = votes(S), on = open.has('votes');
  if (!list.length) return '';
  return `<section class="card poll"><div class="fold"><button data-fold="votes" aria-expanded="${on}"><span class="duo-row">${list.slice(0, 3).map((x) => crest(x.team, 32)).join('')}</span><span class="who"><b>${tr('Любимые команды')}</b><small>${tr`Проголосовали ${voted(S).length} из ${voters(S).length}`}</small></span><i class="arrow" aria-hidden="true">›</i></button></div>
    ${on ? `${votesChart(S)}${S.me.teams ? '' : `<button class="primary solo-btn" data-teams>${tr('Выбрать свой топ-3')}</button>`}` : ''}</section>`;
}

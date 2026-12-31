import { nba } from '../nba.js';
import { esc, time, day, plural } from '../format.js';
import { tr } from '../i18n.js';

let data = null, failed = 0; // failed: сколько дней не загрузилось
const LEAD = { points: [tr('очко'), tr('очка'), tr('очков')], rebounds: [tr('подбор'), tr('подбора'), tr('подборов')], assists: [tr('передача'), tr('передачи'), tr('передач')] };

function details(g) {
  const parts = g.home.parts.map((_, i) => (i < 4 ? i + 1 : g.home.parts.length > 5 ? tr`ОТ${i - 3}` : tr('ОТ')));
  const row = (t) => `<tr><th scope="row">${esc(t.abbr)}</th>${t.parts.map((v) => `<td>${v}</td>`).join('')}<td>${t.score}</td></tr>`;
  const best = (t) => `<div><button class="link" data-team="${esc(t.id)}">${esc(t.name)} ›</button>${t.leaders.map((l) => `<p><b class="num">${esc(l.value)}</b> ${plural(Number(l.value), ...LEAD[l.kind])}<small>${esc(l.name)}</small></p>`).join('')}</div>`;
  return `<div class="inside result">${parts.length ? `<div class="scroll"><table><thead><tr><th>${tr('Четверти')}</th>${parts.map((p) => `<th>${p}</th>`).join('')}<th>${tr('Итог')}</th></tr></thead><tbody>${row(g.home)}${row(g.away)}</tbody></table></div>` : ''}
    <h3>${tr('Лучшие в матче')}</h3><div class="best">${best(g.home)}${best(g.away)}</div><button class="chip more" data-match="${esc(g.id)}">${tr('Ход игры, статистика, графики')}</button></div>`;
}
function game(g, open) {
  const key = `game:${g.id}`, on = open.has(key);
  const team = (t, o) => `<span class="side${t.score < o.score ? ' lose' : ''}">${t.logo ? `<img src="${esc(t.logo)}" alt="" width="26" height="26" decoding="sync">` : ''}<span>${esc(t.name)}</span><b class="num">${t.score}</b></span>`;
  return `<div class="fold"><button data-fold="${esc(key)}" aria-expanded="${on}"><span class="who">${team(g.home, g.away)}${team(g.away, g.home)}</span><small>${time(g.start)}${g.ot ? `<br>${tr('овертайм')}` : ''}</small><i class="arrow" aria-hidden="true">›</i></button>${on ? details(g) : ''}</div>`;
}
export function resultsBody(ui) {
  if (!data) return `<p class="empty">${failed ? tr('Не получилось загрузить результаты. Скоро попробуем ещё раз.') : tr('Загружаем результаты…')}</p>`;
  const days = new Map();
  for (const g of data) days.set(day(g.start), [...(days.get(day(g.start)) ?? []), g]);
  return `${failed ? `<p class="note">${tr('Часть дней не загрузилась, скоро попробуем ещё раз.')}</p>` : ''}
    ${days.size ? [...days].map(([d, gs]) => `<h2>${d}</h2><div class="card folds">${gs.map((g) => game(g, ui.open)).join('')}</div>`).join('') : `<p class="empty">${tr('За последние 7 дней матчей не было.')}</p>`}
    <p class="note">${tr('Хозяева сверху. Нажми на матч, чтобы увидеть четверти и лучших игроков. Данные ESPN.')}</p>`;
}
// вернёт true, если появились новые данные
export async function loadResults() {
  const before = JSON.stringify([data, failed]);
  const r = await nba.results();
  failed = r.failed;
  if (r.games.length || !failed) data = r.games;
  return JSON.stringify([data, failed]) !== before;
}

import { nba } from '../nba.js';
import { esc, tone, line } from '../format.js';
import { resultsBody, loadResults } from './results.js';
import { tr } from '../i18n.js';

let data = null, failed = false;
export const streak = (s) => (/^[WL]\d+$/.test(s) ? `<span class="${s[0] === 'W' ? 'good' : 'bad'}">${s.slice(1)} ${s[0] === 'W' ? tr('В') : tr('П')}</span>` : '–');
const num = (v) => esc(v ?? '–');

function conference(c) {
  const row = (t) => `${t.seed === 7 ? `<tr class="cut"><td colspan="10">${tr('Плей-ин, места 7–10')}</td></tr>` : t.seed === 11 ? `<tr class="cut"><td colspan="10">${tr('Вне плей-офф')}</td></tr>` : ''}
    <tr><td class="seed">${t.seed}</td><th scope="row"><button data-team="${esc(t.id)}">${t.logo ? `<img src="${esc(t.logo)}" alt="" width="26" height="26" decoding="sync">` : ''}<span>${esc(t.name)}</span></button></th>
    <td>${t.wins}</td><td>${t.losses}</td><td>${num(t.pct)}</td><td>${num(t.gb)}</td><td>${streak(t.streak)}</td><td class="wide">${num(t.last10)}</td><td class="wide">${num(t.home)}</td><td class="wide">${num(t.road)}</td><td class="wide ${tone(t.diff)}">${line(t.diff)}</td></tr>`;
  return `<section class="card standings"><h2>${tr`${c.west ? tr('Западная') : tr('Восточная')} конференция`}</h2><table>
    <thead><tr><th>№</th><th>${tr('Команда')}</th><th>${tr('В')}</th><th>${tr('П')}</th><th>%</th><th><abbr title="${tr('Отставание от лидера в матчах')}">${tr('Отст.')}</abbr></th><th>${tr('Серия')}</th><th class="wide">${tr('Последние 10')}</th><th class="wide">${tr('Дома')}</th><th class="wide">${tr('В гостях')}</th><th class="wide">${tr('Разница')}</th></tr></thead>
    <tbody>${c.teams.map(row).join('')}</tbody></table></section>`;
}
const body = () => (data ? `${data.map(conference).join('')}<p class="note">${tr('Нажми на команду, чтобы увидеть травмы и последние матчи. Данные ESPN.')}</p>`
  : `<p class="empty">${failed ? tr('Не получилось загрузить таблицу. Скоро попробуем ещё раз.') : tr('Загружаем таблицу…')}</p>`);

export const tableView = (S, ui) => `<div class="segment" role="group" aria-label="${tr('Что показать')}">${[['standings', tr('Положение')], ['results', tr('Матчи за 7 дней')]].map(([k, n]) => `<button data-set="table:${k}" aria-pressed="${ui.table === k}">${n}</button>`).join('')}</div>
    ${ui.table === 'results' ? `<div id="results">${resultsBody(ui)}</div>` : `<div id="standings">${body()}</div>`}`;
export async function tableMounted(S, ui, root) {
  if (ui.table === 'results') {
    if (await loadResults()) { const el = document.querySelector('#results'); if (el) el.innerHTML = resultsBody(ui); }
    return;
  }
  const old = data;
  try { data = await nba.standings(); failed = false; } catch { failed = true; }
  const el = root.querySelector('#standings');
  if (el && data !== old || el && failed && !data) el.innerHTML = body();
}

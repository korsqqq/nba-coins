import { playerStats } from '../stats.js';
import { esc, euro, pct, odd, tone, plural, pickLabel, dot } from '../format.js';
import { drawChart } from '../chart.js';

const PERIODS = [['all', 'Всё время', 0], ['30', '30 дней', 30], ['7', '7 дней', 7]];
const compute = (S, ui) => {
  const days = PERIODS.find(([k]) => k === ui.period)[2];
  return S.users.map((u) => playerStats(u, S.bets, days ? Date.now() - days * 864e5 : 0));
};
const form = (f) => `<span class="form" role="img" aria-label="Последние ставки: ${f.map((x) => (x === 'won' ? 'выигрыш' : 'проигрыш')).join(', ') || 'нет'}">${f.map((x) => `<i class="${x}">${x === 'won' ? 'В' : 'П'}</i>`).join('')}</span>`;

function board(S, all, active) {
  const ranked = [...all].sort((a, b) => b.profit - a.profit || b.count - a.count);
  return `<ul class="card list board">${ranked.map((u, i) => `<li><button data-set="player:${u.id}" aria-pressed="${u.id === active}">
    <span class="rank num">${i + 1}</span><span class="who"><b>${dot(S, u.id)}${esc(u.name)}</b>${u.form.length ? form(u.form.slice(-5)) : '<span>Пока без рассчитанных ставок</span>'}</span>
    <span class="end"><b class="num ${tone(u.profit)}">${euro(u.profit, true)}</b><span class="num">на балансе ${euro(u.balance)}</span></span></button></li>`).join('')}</ul>`;
}
function table(title, head, rows) {
  const used = rows.filter((r) => r.count);
  if (!used.length) return '';
  return `<section class="card"><h3>${title}</h3><table><thead><tr><th>${head}</th><th>В–П</th><th>Побед</th><th>ROI</th><th>Прибыль</th></tr></thead><tbody>${used.map((r) =>
    `<tr><th scope="row">${esc(r.name)}</th><td>${r.won}–${r.lost}</td><td>${pct(r.winRate)}</td><td>${pct(r.roi, true)}</td><td class="${tone(r.profit)}">${euro(r.profit, true)}</td></tr>`).join('')}</tbody></table></section>`;
}
function player(S, u) {
  const n = Math.abs(u.streak);
  const streak = !u.streak ? '–' : u.streak > 0 ? `${n} ${plural(n, 'победа', 'победы', 'побед')}` : `${n} ${plural(n, 'поражение', 'поражения', 'поражений')}`;
  const bet = (b) => (b ? `${euro(b.payout - b.stake * 100, true)}<small>${esc(pickLabel(b, b.game))}, ${odd(b.odds)}</small>` : '–');
  const main = [['Победы', pct(u.winRate), `${u.won} из ${u.count}`], ['ROI', pct(u.roi, true), `оборот ${euro(u.staked)}`],
    ['Средний кэф', u.avgOdds ? u.avgOdds.toFixed(2) : '–', u.avgOdds ? `в ноль при ${pct(1 / u.avgOdds)} побед` : '']];
  const rows = [['Баланс', euro(u.balance)], ['В активных ставках', euro(u.inPlay)], ['Внесено', `${euro(u.deposited)}<small>${u.topups ? `стартовые и ${u.topups} ${plural(u.topups, 'пополнение', 'пополнения', 'пополнений')}` : 'только стартовые'}</small>`],
    ['Средняя ставка', u.avgStake ? euro(Math.round(u.avgStake)) : '–'], ['Лучший выигрыш', bet(u.best)], ['Крупнейший проигрыш', bet(u.worst)],
    ['Текущая серия', streak], ['Рекорд побед подряд', u.bestStreak || '–'], ['Возвраты', u.push]];
  return `<section class="card hero"><h2>${dot(S, u.id)}${esc(u.name)}</h2><div class="big num ${tone(u.profit)}">${euro(u.profit, true)}</div><p>прибыль по рассчитанным ставкам</p>
      ${u.form.length ? `<p>Последние ставки ${form(u.form)}</p>` : ''}
      <div class="tiles">${main.map(([k, v, s]) => `<div><span>${k}</span><b class="num">${v}</b><small>${s}</small></div>`).join('')}</div>
      <dl>${rows.map(([k, v]) => `<div><dt>${k}</dt><dd class="num">${v}</dd></div>`).join('')}</dl></section>
    <div class="grid">${table('По типу ставки', 'Тип', u.markets)}${table('По коэффициенту', 'Кэф', u.odds)}${table('По командам', 'Команда', u.teams.length > 8 ? [...u.teams.slice(0, 4), ...u.teams.slice(-4)] : u.teams)}</div>`;
}
export function statsView(S, ui) {
  const all = compute(S, ui), active = all.find((u) => String(u.id) === ui.player) ?? all.find((u) => u.id === S.me.id);
  return `<div class="segment" role="group" aria-label="Период">${PERIODS.map(([k, n]) => `<button data-set="period:${k}" aria-pressed="${ui.period === k}">${n}</button>`).join('')}</div>
    ${board(S, all, active.id)}
    <section class="card"><h3>Прибыль игроков, €</h3>${all.some((u) => u.curve.length)
      ? `<div class="legend">${all.filter((u) => u.curve.length).map((u) => `<span>${dot(S, u.id)}${esc(u.name)}</span>`).join('')}</div><div class="chart"></div>` : '<p class="note">График появится после первой рассчитанной ставки</p>'}</section>
    ${player(S, active)}`;
}
export function statsMounted(S, ui, root) {
  const el = root.querySelector('.chart');
  if (el) drawChart(el, S, compute(S, ui).filter((u) => u.curve.length));
}

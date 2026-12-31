import { playerStats } from '../stats.js';
import { esc, euro, pct, odd, tone, plural, betLabel, dot, day, avatar } from '../format.js';
import { drawChart } from '../chart.js';
import { teamId } from '../nba.js';
import { segment, fold, money, score, betCount } from './bets.js';
import { tr } from '../i18n.js';

const SECTIONS = [['main', tr('Обзор')], ['days', tr('Дни')], ['teams', tr('Команды')], ['types', tr('Типы ставок')]];

const PERIODS = [['all', tr('Всё время'), 0], ['30', tr('30 дней'), 30], ['7', tr('7 дней'), 7]];
const compute = (S, ui) => {
  const days = PERIODS.find(([k]) => k === ui.period)[2];
  return S.users.map((u) => playerStats(u, S.bets, days ? Date.now() - days * 864e5 : 0));
};
const form = (f) => `<span class="form" role="img" aria-label="${tr`Последние ставки: ${f.map((x) => (x === 'won' ? tr('выигрыш') : tr('проигрыш'))).join(', ') || tr('нет')}`}">${f.map((x) => `<i class="${x}">${x === 'won' ? tr('В') : tr('П')}</i>`).join('')}</span>`;

function board(S, all, active) {
  const ranked = [...all].sort((a, b) => b.profit - a.profit || b.count - a.count);
  return `<ul class="card list board">${ranked.map((u, i) => `<li><button data-set="player:${u.id}" aria-pressed="${u.id === active}">
    <span class="rank num">${i + 1}</span>${avatar(S, u)}<span class="who"><b>${esc(u.name)}</b>${u.form.length ? form(u.form.slice(-5)) : `<span>${tr('Пока без рассчитанных ставок')}</span>`}</span>
    <span class="end"><b class="num ${tone(u.profit)}">${euro(u.profit, true)}</b><span class="num"><span class="wide">${tr('на балансе')}</span><span class="slim">${tr('баланс')}</span> ${euro(u.balance)}</span></span></button></li>`).join('')}</ul>`;
}
function table(title, head, rows) {
  const used = rows.filter((r) => r.count);
  if (!used.length) return '';
  return `<section class="card"><h3>${title}</h3><table><thead><tr><th>${head}</th><th>${tr('В–П')}</th><th>${tr('Побед')}</th><th>ROI</th><th>${tr('Прибыль')}</th></tr></thead><tbody>${used.map((r) =>
    `<tr><th scope="row">${esc(r.name)}</th><td>${r.won}–${r.lost}</td><td>${pct(r.winRate)}</td><td>${pct(r.roi, true)}</td><td class="${tone(r.profit)}">${euro(r.profit, true)}</td></tr>`).join('')}</tbody></table></section>`;
}
function player(S, u) {
  const n = Math.abs(u.streak);
  const streak = !u.streak ? '–' : u.streak > 0 ? `${n} ${plural(n, tr('победа'), tr('победы'), tr('побед'))}` : `${n} ${plural(n, tr('поражение'), tr('поражения'), tr('поражений'))}`;
  const bet = (b) => (b ? `${euro(b.payout - b.stake * 100, true)}<small>${esc(betLabel(b))}, ${odd(b.odds)}</small>` : '–');
  const main = [[tr('Победы'), pct(u.winRate), tr`${u.won} из ${u.count}`], ['ROI', pct(u.roi, true), tr`оборот ${euro(u.staked)}`],
    [tr('Средний кэф'), u.avgOdds ? u.avgOdds.toFixed(2) : '–', u.avgOdds ? tr`в ноль при ${pct(1 / u.avgOdds)} побед` : '']];
  const rows = [[tr('Баланс'), euro(u.balance)], [tr('В активных ставках'), euro(u.inPlay)], [tr('Внесено'), `${euro(u.deposited)}<small>${u.topups ? tr`стартовые и ${u.topups} ${plural(u.topups, tr('пополнение'), tr('пополнения'), tr('пополнений'))}` : tr('только стартовые')}</small>`],
    [tr('Средняя ставка'), u.avgStake ? euro(Math.round(u.avgStake)) : '–'], [tr('Лучший выигрыш'), bet(u.best)], [tr('Крупнейший проигрыш'), bet(u.worst)],
    [tr('Текущая серия'), streak], [tr('Рекорд побед подряд'), u.bestStreak || '–'], [tr('Возвраты'), u.push]];
  return `<section class="card hero"><h2>${dot(S, u.id)}${esc(u.name)}</h2><div class="big num ${tone(u.profit)}">${euro(u.profit, true)}</div><p>${tr('прибыль по рассчитанным ставкам')}</p>
      ${u.form.length ? `<p>${tr`Последние ставки ${form(u.form)}`}</p>` : ''}
      <div class="tiles">${main.map(([k, v, s]) => `<div><span>${k}</span><b class="num">${v}</b><small>${s}</small></div>`).join('')}</div>
      <dl>${rows.map(([k, v]) => `<div><dt>${k}</dt><dd class="num">${v}</dd></div>`).join('')}</dl></section>`;
}
const none = `<p class="empty">${tr('За этот период рассчитанных ставок нет')}</p>`;

function daysView(S, ui, u) {
  if (!u.days.length) return none;
  const best = Math.max(...u.days.map((d) => d.profit)), plus = u.days.filter((d) => d.profit > 0).length, minus = u.days.filter((d) => d.profit < 0).length;
  const tiles = [[tr('Дней в плюсе'), plus, tr`в минусе ${minus}`], [tr('Лучший день'), euro(best, true), ''], [tr('Худший день'), euro(Math.min(...u.days.map((d) => d.profit)), true), '']];
  return `<div class="tiles">${tiles.map(([k, v, s]) => `<div><span>${k}</span><b class="num">${v}</b><small>${s}</small></div>`).join('')}</div>
    <ul class="card folds">${u.days.map((d) => fold(S, ui, `day-${d.at}`, d, { title: `<span class="who"><b>${day(d.at)}</b><small>${betCount(d.bets.length)}${d.staked ? tr`, поставлено ${euro(d.staked)}` : ''}</small></span>`, sum: money(d.profit), note: score(d) })).join('')}</ul>
    <p class="note">${tr('День считается по дате матча, у экспресса по последнему матчу.')}</p>`;
}
function teamsView(S, ui, u) {
  if (!u.teams.length) return none;
  const list = ui.teamSort === 'count' ? [...u.teams].sort((a, b) => b.bets.length - a.bets.length || b.profit - a.profit) : u.teams;
  return `${segment('teamSort', ui.teamSort, [['profit', tr('По прибыли')], ['count', tr('По числу ставок')]], tr('Порядок команд'))}
    <ul class="card folds">${list.map((t) => {
      const id = teamId(t.abbr), solo = t.count + t.push;
      return fold(S, ui, `team-${t.name}`, t, { title: `${t.logo ? `<img src="${esc(t.logo)}" alt="" width="36" height="36" decoding="sync">` : ''}<span class="who"><b>${esc(t.name)}</b><small>${tr`угадано ${t.hit} из ${t.tried}`}</small></span>`,
        sum: solo ? money(t.profit) : '<b>–</b>', note: solo ? tr`ординары ${score(t)}` : tr('только в экспрессах'),
        extra: id ? `<button class="link" data-team="${id}">${tr`Травмы и матчи ${esc(t.name)} ›`}</button>` : '' });
    }).join('')}</ul>
    <p class="note">${tr('Считаются ставки на победу и фору команды. «Угадано» включает события из экспрессов, прибыль только по ординарам.')}</p>`;
}
const typesView = (u) => (u.count ? `<div class="grid">${table(tr('Тип ставки'), tr('Тип'), u.markets)}${table(tr('Коэффициент'), tr('Кэф'), u.odds)}</div>` : none);

export function statsView(S, ui) {
  const all = compute(S, ui), active = all.find((u) => String(u.id) === ui.player) ?? all.find((u) => u.id === S.me.id), main = ui.section === 'main';
  return `${segment('section', ui.section, SECTIONS, tr('Раздел статистики'))}
    <div class="filters">${main ? '' : segment('player', String(active.id), all.map((u) => [u.id, `${dot(S, u.id)}${esc(u.name)}`]), tr('Игрок'))}${segment('period', ui.period, PERIODS, tr('Период'))}</div>
    ${ui.section === 'days' ? daysView(S, ui, active) : ui.section === 'teams' ? teamsView(S, ui, active) : ui.section === 'types' ? typesView(active)
      : `${board(S, all, active.id)}
    <section class="card"><h3>${tr('Прибыль игроков, €')}</h3>${all.some((u) => u.curve.length)
      ? `<div class="legend">${all.filter((u) => u.curve.length).map((u) => `<span>${dot(S, u.id)}${esc(u.name)}</span>`).join('')}</div><div class="chart"></div>` : `<p class="note">${tr('График появится после первой рассчитанной ставки')}</p>`}</section>
    ${player(S, active)}`}`;
}
export function statsMounted(S, ui, root) {
  const el = root.querySelector('.chart');
  if (el) drawChart(el, S, compute(S, ui).filter((u) => u.curve.length));
}

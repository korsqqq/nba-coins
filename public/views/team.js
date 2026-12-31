import { nba, photo } from '../nba.js';
import { esc, time, date, line, plural } from '../format.js';
import { streak } from './table.js';
import { tr, locale, when } from '../i18n.js';

let current = null, part = 'injuries', data = null; // data: всё о текущей команде
const box = () => document.querySelector('#team');
// без фото остаются инициалы
const face = (id, name, w = 56) => `<span class="face-pic" style="--w:${w}px"><i aria-hidden="true">${esc(name.split(' ').map((x) => x[0]).join('').slice(0, 2))}</i>${/^\d+$/.test(id ?? '') ? `<img src="${esc(photo(id, w * 2))}" alt="" width="${w}" height="${Math.round(w * 0.73)}" loading="lazy">` : ''}</span>`;
const short = (t) => when(t, { day: 'numeric', month: 'short' });
const fail = `<p class="note">${tr('Не получилось загрузить. Закрой и открой ещё раз.')}</p>`;

const person = (id, name, note) => (id ? `<button class="person" data-player="${esc(id)}">` : '<div class="person">') + `${face(id, name)}<span><b>${esc(name)}</b><small>${note}</small></span>${id ? '</button>' : '</div>'}`;
function roster(d, inj) {
  if (!d) return fail;
  const hurt = new Map((inj?.list ?? []).map((x) => [x.id, x]));
  const row = (p) => { const h = hurt.get(p.id); return `<li>${person(p.id, p.name, esc([p.number && `№${p.number}`, p.cm && tr`${p.cm} см`, p.age && years(p.age)].filter(Boolean).join(', ')))}${h ? `<b class="${h.out ? 'bad' : 'warn'}">${esc(h.status)}</b>` : ''}</li>`; };
  const groups = [['G', tr('Защитники')], ['F', tr('Форварды')], ['C', tr('Центровые')], [null, tr('Другие')]].map(([k, n]) => [n, d.players.filter((p) => (k ? p.pos === k : !'GFC'.includes(p.pos ?? '-')))]);
  return `${groups.filter(([, l]) => l.length).map(([n, l]) => `<section><h3>${n}</h3><ul class="rows">${l.map(row).join('')}</ul></section>`).join('')}${d.coach ? `<p class="note">${tr`Главный тренер: ${esc(d.coach)}`}</p>` : ''}`;
}
const years = (n) => `${n} ${plural(n, tr('год'), tr('года'), tr('лет'))}`;

function playerPage(p, h, st, team) {
  const main = st?.splits.find((x) => x.name !== tr('Карьера')) ?? st?.splits[0];
  const pct = (v) => (v && v !== '0.0' ? `${esc(v)}%` : '–');
  const info = [[tr('Дата рождения'), p.born && `${when(p.born, { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })}${p.age ? `<small>${years(p.age)}</small>` : ''}`],
    [tr('Место рождения'), esc(p.place ?? '')], [tr('Рост'), p.cm && tr`${p.cm} см`], [tr('Вес'), p.kg && tr`${p.kg} кг`], [tr('Колледж'), esc(p.college ?? '')], [tr('В НБА с'), p.debut && tr`${Number(p.debut)} года`],
    [tr('Зарплата за сезон'), p.salary && tr`$${(p.salary / 1e6).toLocaleString(locale, { maximumFractionDigits: 1 })} млн`]].filter(([, v]) => v);
  const back = h && (h.season ? tr('до конца сезона') : h.back && h.back > Date.now() - 864e5 ? tr`возможное возвращение ${date(h.back)}` : '');
  return `<button class="link back" data-back>‹ ${esc(team)}</button>
    <header class="who-is">${face(p.id, p.name, 130)}<div><h2 id="team-name">${esc(p.name)}</h2><small>${esc([p.number && `№${p.number}`, p.role].filter(Boolean).join(', '))}</small></div></header>
    ${h ? `<p class="hurt"><b class="${h.out ? 'bad' : 'warn'}">${esc(h.status)}</b> ${tr`на ${short(h.updated)} ${esc([h.part, back].filter(Boolean).join(', '))}`}</p>` : ''}
    ${main ? `<div class="tiles">${[[tr('Очки'), main.avgPoints], [tr('Подборы'), main.avgRebounds], [tr('Передачи'), main.avgAssists]].map(([k, v]) => `<div><span>${k}</span><b class="num">${esc(v ?? '–')}</b><small>${tr('в среднем за игру')}</small></div>`).join('')}</div>` : ''}
    ${!st ? fail : `${st.splits.length ? `<section><h3>${tr('Средние за игру')}</h3><div class="scroll"><table><thead><tr><th></th><th>${tr('Игр')}</th><th>${tr('Мин')}</th><th>${tr('Очки')}</th><th>${tr('Подб')}</th><th>${tr('Пер')}</th><th>${tr('С игры')}</th><th>${tr('3-очк')}</th><th>${tr('Штраф')}</th></tr></thead><tbody>${st.splits.map((x) => `<tr><th scope="row">${esc(x.name)}</th><td>${esc(x.gamesPlayed)}</td><td>${esc(x.avgMinutes)}</td><td>${esc(x.avgPoints)}</td><td>${esc(x.avgRebounds)}</td><td>${esc(x.avgAssists)}</td><td>${pct(x.fieldGoalPct)}</td><td>${pct(x.threePointPct)}</td><td>${pct(x.freeThrowPct)}</td></tr>`).join('')}</tbody></table></div></section>` : `<p class="note">${tr('В НБА ещё не играл')}</p>`}
    ${st.games.length ? `<section><h3>${tr('Последние игры')}</h3><div class="scroll"><table><thead><tr><th>${tr('Соперник')}</th><th>${tr('Счёт')}</th><th>${tr('Мин')}</th><th>${tr('Очки')}</th><th>${tr('Подб')}</th><th>${tr('Пер')}</th></tr></thead><tbody>${st.games.map((g) => `<tr><th scope="row">${g.home ? '' : '@ '}${esc(g.opp)}<small>${short(g.start)}</small></th><td class="${g.won ? 'good' : 'bad'}">${esc(g.us)}:${esc(g.them)}</td><td>${esc(g.minutes)}</td><td>${esc(g.points)}</td><td>${esc(g.totalRebounds)}</td><td>${esc(g.assists)}</td></tr>`).join('')}</tbody></table></div><p class="note">${tr('@ значит, что игра была в гостях')}</p></section>` : ''}`}
    <section><h3>${tr('Об игроке')}</h3><dl>${info.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl></section>`;
}

function injuries(d) {
  if (!d) return fail;
  if (!d.list.length) return `<p class="note">${tr('В списке травмированных никого нет')}</p>`;
  return `<ul class="rows">${d.list.map((x) => {
    const back = x.season ? tr('до конца сезона') : x.back && x.back > Date.now() - 864e5 ? tr`возможное возвращение ${date(x.back)}` : '';
    return `<li>${person(x.id, x.player, esc([x.part, back].filter(Boolean).join(', ')))}<div class="end"><b class="${x.out ? 'bad' : 'warn'}">${esc(x.status)}</b><small>${tr`на ${short(x.updated)}`}</small></div></li>`;
  }).join('')}</ul>`;
}
const rival = (g) => `<button data-team="${esc(g.opp.id)}">${g.opp.logo ? `<img src="${esc(g.opp.logo)}" alt="" width="26" height="26">` : ''}<span>${esc(g.opp.name)}<small>${g.cup ? tr('финал Кубка НБА') : g.home ? tr('дома') : tr('в гостях')}, ${short(g.start)}</small></span></button>`;
function games(d) {
  if (!d) return `<section><h3>${tr('Последние матчи')}</h3>${fail}</section>`;
  const last = d.last.map((g) => { const won = g.us > g.them; return `<li>${rival(g)}<b class="num">${g.us}:${g.them}</b><b class="mark ${won ? 'good' : 'bad'}">${won ? tr('Победа') : tr('Поражение')}</b></li>`; }).join('');
  const next = d.next.map((g) => `<li>${rival(g)}<span class="num">${time(g.start)}</span></li>`).join('');
  return `<section><h3>${tr('Последние матчи')}</h3>${last ? `<ul class="rows">${last}</ul>` : `<p class="note">${tr('В этом сезоне матчей ещё не было')}</p>`}</section>
    ${next ? `<section><h3>${tr('Ближайшие матчи')}</h3><ul class="rows">${next}</ul></section>` : ''}`;
}
function content({ id, st, inj, sch, squad }) {
  const conf = st?.find((c) => c.teams.some((t) => t.id === id)), t = conf?.teams.find((x) => x.id === id);
  const wins = sch?.last.filter((g) => g.us > g.them).length;
  const tiles = [
    t && [tr('Сезон'), `${t.wins}–${t.losses}`, tr`${t.seed}-е место на ${conf.west ? tr('Западе') : tr('Востоке')}`],
    sch?.last.length && [tr`Последние ${sch.last.length}`, `${wins}–${sch.last.length - wins}`, t ? tr`серия: ${streak(t.streak)}` : ''],
    sch?.last.length && [tr('Средний счёт'), `${sch.scored.toFixed(0)}:${sch.allowed.toFixed(0)}`, tr`разница ${line(+(sch.scored - sch.allowed).toFixed(1))}`],
  ].filter(Boolean);
  const logo = inj?.logo ?? t?.logo;
  return `<header>${logo ? `<img src="${esc(logo)}" alt="" width="88" height="88">` : ''}<h2 id="team-name">${esc(inj?.name ?? t?.name ?? tr('Команда'))}</h2></header>
    ${tiles.length ? `<div class="tiles">${tiles.map(([k, v, s]) => `<div><span>${k}</span><b class="num">${v}</b><small>${s}</small></div>`).join('')}</div>` : ''}
    <div class="segment" role="group" aria-label="${tr('Что показать о команде')}">${[['injuries', tr`Травмы${inj?.list.length ? ` (${inj.list.length})` : ''}`], ['roster', tr('Состав')], ['games', tr('Матчи')]].map(([k, n]) => `<button data-part="${k}" aria-pressed="${part === k}">${n}</button>`).join('')}</div>
    ${part === 'roster' ? roster(squad, inj) : part === 'games' ? games(sch) : `<section>${injuries(inj)}</section>`}`;
}
function show(html, top = true) {
  const el = box(), y = el.scrollTop;
  el.innerHTML = `<div class="page"><button class="link close" data-close aria-label="${tr('Закрыть')}">✕</button>${html}</div>`;
  el.scrollTop = top ? 0 : y;
}
export async function openTeam(id) {
  const el = box(), key = current = `team-${id}`;
  part = 'injuries';
  show(`<p class="empty">${tr('Загружаем…')}</p>`);
  if (!el.open) el.showModal();
  const [st, inj, sch, squad] = (await Promise.allSettled([nba.standings(), nba.injuries(id), nba.schedule(id), nba.roster(id)])).map((r) => r.value ?? null);
  if (current !== key || !el.open) return; // могли уже открыть другую команду
  data = { id, st, inj, sch, squad };
  show(content(data));
}
let backTo = 0;
async function openPlayer(id) {
  const key = current = `player-${id}`, { inj, squad, st } = data;
  const h = inj?.list.find((x) => x.id === id), p = squad?.players.find((x) => x.id === id) ?? { id, name: h.player };
  const team = st?.flatMap((c) => c.teams).find((t) => t.id === data.id)?.name ?? inj?.name ?? tr('Команда');
  backTo = box().scrollTop;
  show(`<p class="empty">${tr('Загружаем…')}</p>`);
  const stats = await nba.player(id).catch(() => null);
  if (current === key && box().open) show(playerPage(p, h, stats, team));
}
box().addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (e.target === box() || b && 'close' in b.dataset) return box().close();
  if (!b) return;
  if (b.dataset.team) openTeam(b.dataset.team);
  else if (b.dataset.player) openPlayer(b.dataset.player);
  else if (b.dataset.part) { part = b.dataset.part; show(content(data), false); }
  else if ('back' in b.dataset) { current = `team-${data.id}`; show(content(data)); box().scrollTop = backTo; }
});
// нет фото у ESPN: убираем картинку, под ней инициалы
box().addEventListener('error', (e) => { if (e.target.closest?.('.face-pic')) e.target.remove(); }, true);

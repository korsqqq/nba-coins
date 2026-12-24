import { nba, photo } from '../nba.js';
import { esc, time, date, line, plural } from '../format.js';
import { streak } from './table.js';

let current = null, part = 'injuries', data = null; // data: всё о текущей команде
const box = () => document.querySelector('#team');
// без фото остаются инициалы
const face = (id, name, w = 56) => `<span class="face-pic" style="--w:${w}px"><i aria-hidden="true">${esc(name.split(' ').map((x) => x[0]).join('').slice(0, 2))}</i>${/^\d+$/.test(id ?? '') ? `<img src="${esc(photo(id, w * 2))}" alt="" width="${w}" height="${Math.round(w * 0.73)}" loading="lazy">` : ''}</span>`;
const short = (t) => new Date(t).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' });
const fail = '<p class="note">Не получилось загрузить. Закрой и открой ещё раз.</p>';

const person = (id, name, note) => (id ? `<button class="person" data-player="${esc(id)}">` : '<div class="person">') + `${face(id, name)}<span><b>${esc(name)}</b><small>${note}</small></span>${id ? '</button>' : '</div>'}`;
function roster(d, inj) {
  if (!d) return fail;
  const hurt = new Map((inj?.list ?? []).map((x) => [x.id, x]));
  const row = (p) => { const h = hurt.get(p.id); return `<li>${person(p.id, p.name, esc([p.number && `№${p.number}`, p.cm && `${p.cm} см`, p.age && years(p.age)].filter(Boolean).join(', ')))}${h ? `<b class="${h.out ? 'bad' : 'warn'}">${esc(h.status)}</b>` : ''}</li>`; };
  const groups = [['G', 'Защитники'], ['F', 'Форварды'], ['C', 'Центровые'], [null, 'Другие']].map(([k, n]) => [n, d.players.filter((p) => (k ? p.pos === k : !'GFC'.includes(p.pos ?? '-')))]);
  return `${groups.filter(([, l]) => l.length).map(([n, l]) => `<section><h3>${n}</h3><ul class="rows">${l.map(row).join('')}</ul></section>`).join('')}${d.coach ? `<p class="note">Главный тренер: ${esc(d.coach)}</p>` : ''}`;
}
const years = (n) => `${n} ${plural(n, 'год', 'года', 'лет')}`;

function playerPage(p, h, st, team) {
  const main = st?.splits.find((x) => x.name !== 'Карьера') ?? st?.splits[0];
  const pct = (v) => (v && v !== '0.0' ? `${esc(v)}%` : '–');
  const info = [['Дата рождения', p.born && `${new Date(p.born).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })}${p.age ? `<small>${years(p.age)}</small>` : ''}`],
    ['Место рождения', esc(p.place ?? '')], ['Рост', p.cm && `${p.cm} см`], ['Вес', p.kg && `${p.kg} кг`], ['Колледж', esc(p.college ?? '')], ['В НБА с', p.debut && `${Number(p.debut)} года`],
    ['Зарплата за сезон', p.salary && `$${(p.salary / 1e6).toLocaleString('ru-RU', { maximumFractionDigits: 1 })} млн`]].filter(([, v]) => v);
  const back = h && (h.season ? 'до конца сезона' : h.back && h.back > Date.now() - 864e5 ? `возможное возвращение ${date(h.back)}` : '');
  return `<button class="link back" data-back>‹ ${esc(team)}</button>
    <header class="who-is">${face(p.id, p.name, 130)}<div><h2 id="team-name">${esc(p.name)}</h2><small>${esc([p.number && `№${p.number}`, p.role].filter(Boolean).join(', '))}</small></div></header>
    ${h ? `<p class="hurt"><b class="${h.out ? 'bad' : 'warn'}">${esc(h.status)}</b> на ${short(h.updated)} ${esc([h.part, back].filter(Boolean).join(', '))}</p>` : ''}
    ${main ? `<div class="tiles">${[['Очки', main.avgPoints], ['Подборы', main.avgRebounds], ['Передачи', main.avgAssists]].map(([k, v]) => `<div><span>${k}</span><b class="num">${esc(v ?? '–')}</b><small>в среднем за игру</small></div>`).join('')}</div>` : ''}
    ${!st ? fail : `${st.splits.length ? `<section><h3>Средние за игру</h3><div class="scroll"><table><thead><tr><th></th><th>Игр</th><th>Мин</th><th>Очки</th><th>Подб</th><th>Пер</th><th>С игры</th><th>3-очк</th><th>Штраф</th></tr></thead><tbody>${st.splits.map((x) => `<tr><th scope="row">${esc(x.name)}</th><td>${esc(x.gamesPlayed)}</td><td>${esc(x.avgMinutes)}</td><td>${esc(x.avgPoints)}</td><td>${esc(x.avgRebounds)}</td><td>${esc(x.avgAssists)}</td><td>${pct(x.fieldGoalPct)}</td><td>${pct(x.threePointPct)}</td><td>${pct(x.freeThrowPct)}</td></tr>`).join('')}</tbody></table></div></section>` : '<p class="note">В НБА ещё не играл</p>'}
    ${st.games.length ? `<section><h3>Последние игры</h3><div class="scroll"><table><thead><tr><th>Соперник</th><th>Счёт</th><th>Мин</th><th>Очки</th><th>Подб</th><th>Пер</th></tr></thead><tbody>${st.games.map((g) => `<tr><th scope="row">${g.home ? '' : '@ '}${esc(g.opp)}<small>${short(g.start)}</small></th><td class="${g.won ? 'good' : 'bad'}">${esc(g.us)}:${esc(g.them)}</td><td>${esc(g.minutes)}</td><td>${esc(g.points)}</td><td>${esc(g.totalRebounds)}</td><td>${esc(g.assists)}</td></tr>`).join('')}</tbody></table></div><p class="note">@ значит, что игра была в гостях</p></section>` : ''}`}
    <section><h3>Об игроке</h3><dl>${info.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl></section>`;
}

function injuries(d) {
  if (!d) return fail;
  if (!d.list.length) return '<p class="note">В списке травмированных никого нет</p>';
  return `<ul class="rows">${d.list.map((x) => {
    const back = x.season ? 'до конца сезона' : x.back && x.back > Date.now() - 864e5 ? `возможное возвращение ${date(x.back)}` : '';
    return `<li>${person(x.id, x.player, esc([x.part, back].filter(Boolean).join(', ')))}<div class="end"><b class="${x.out ? 'bad' : 'warn'}">${esc(x.status)}</b><small>на ${short(x.updated)}</small></div></li>`;
  }).join('')}</ul>`;
}
const rival = (g) => `<button data-team="${esc(g.opp.id)}">${g.opp.logo ? `<img src="${esc(g.opp.logo)}" alt="" width="26" height="26">` : ''}<span>${esc(g.opp.name)}<small>${g.cup ? 'финал Кубка НБА' : g.home ? 'дома' : 'в гостях'}, ${short(g.start)}</small></span></button>`;
function games(d) {
  if (!d) return `<section><h3>Последние матчи</h3>${fail}</section>`;
  const last = d.last.map((g) => { const won = g.us > g.them; return `<li>${rival(g)}<b class="num">${g.us}:${g.them}</b><b class="mark ${won ? 'good' : 'bad'}">${won ? 'Победа' : 'Поражение'}</b></li>`; }).join('');
  const next = d.next.map((g) => `<li>${rival(g)}<span class="num">${time(g.start)}</span></li>`).join('');
  return `<section><h3>Последние матчи</h3>${last ? `<ul class="rows">${last}</ul>` : '<p class="note">В этом сезоне матчей ещё не было</p>'}</section>
    ${next ? `<section><h3>Ближайшие матчи</h3><ul class="rows">${next}</ul></section>` : ''}`;
}
function content({ id, st, inj, sch, squad }) {
  const conf = st?.find((c) => c.teams.some((t) => t.id === id)), t = conf?.teams.find((x) => x.id === id);
  const wins = sch?.last.filter((g) => g.us > g.them).length;
  const tiles = [
    t && ['Сезон', `${t.wins}–${t.losses}`, `${t.seed}-е место на ${conf.west ? 'Западе' : 'Востоке'}`],
    sch?.last.length && [`Последние ${sch.last.length}`, `${wins}–${sch.last.length - wins}`, t ? `серия: ${streak(t.streak)}` : ''],
    sch?.last.length && ['Средний счёт', `${sch.scored.toFixed(0)}:${sch.allowed.toFixed(0)}`, `разница ${line(+(sch.scored - sch.allowed).toFixed(1))}`],
  ].filter(Boolean);
  const logo = inj?.logo ?? t?.logo;
  return `<header style="--home:${inj?.color ? `#${inj.color}` : 'transparent'}">${logo ? `<img src="${esc(logo)}" alt="" width="64" height="64">` : ''}<h2 id="team-name">${esc(inj?.name ?? t?.name ?? 'Команда')}</h2></header>
    ${tiles.length ? `<div class="tiles">${tiles.map(([k, v, s]) => `<div><span>${k}</span><b class="num">${v}</b><small>${s}</small></div>`).join('')}</div>` : ''}
    <div class="segment" role="group" aria-label="Что показать о команде">${[['injuries', `Травмы${inj?.list.length ? ` (${inj.list.length})` : ''}`], ['roster', 'Состав'], ['games', 'Матчи']].map(([k, n]) => `<button data-part="${k}" aria-pressed="${part === k}">${n}</button>`).join('')}</div>
    ${part === 'roster' ? roster(squad, inj) : part === 'games' ? games(sch) : `<section>${injuries(inj)}</section>`}`;
}
function show(html, top = true) {
  const el = box(), y = el.scrollTop;
  el.innerHTML = `<div class="page"><button class="link close" data-close aria-label="Закрыть">✕</button>${html}</div>`;
  el.scrollTop = top ? 0 : y;
}
export async function openTeam(id) {
  const el = box(), key = current = `team-${id}`;
  part = 'injuries';
  show('<p class="empty">Загружаем…</p>');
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
  const team = st?.flatMap((c) => c.teams).find((t) => t.id === data.id)?.name ?? inj?.name ?? 'Команда';
  backTo = box().scrollTop;
  show('<p class="empty">Загружаем…</p>');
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

import { nba } from '../nba.js';
import { esc, time, date, line } from '../format.js';
import { streak } from './table.js';

let current = null;
const box = () => document.querySelector('#team');
const short = (t) => new Date(t).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' });
const fail = '<p class="note">Не получилось загрузить. Закрой и открой ещё раз.</p>';

function injuries(d) {
  if (!d) return fail;
  if (!d.list.length) return '<p class="note">В списке травмированных никого нет</p>';
  return `<ul class="rows">${d.list.map((x) => {
    const back = x.season ? 'до конца сезона' : x.back && x.back > Date.now() - 864e5 ? `возможное возвращение ${date(x.back)}` : '';
    return `<li><div><b>${esc(x.player)}</b><small>${esc([x.part, back].filter(Boolean).join(', '))}</small></div><div class="end"><b class="${x.out ? 'bad' : 'warn'}">${esc(x.status)}</b><small>на ${short(x.updated)}</small></div></li>`;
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
function content(id, st, inj, sch) {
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
    <section><h3>Травмы и отсутствующие</h3>${injuries(inj)}</section>${games(sch)}`;
}
export async function openTeam(id) {
  const el = box();
  current = id;
  const show = (html) => { el.innerHTML = `<div class="page"><button class="link close" data-close aria-label="Закрыть">✕</button>${html}</div>`; el.scrollTop = 0; };
  show('<p class="empty">Загружаем…</p>');
  if (!el.open) el.showModal();
  const [st, inj, sch] = (await Promise.allSettled([nba.standings(), nba.injuries(id), nba.schedule(id)])).map((r) => r.value ?? null);
  if (current === id && el.open) show(content(id, st, inj, sch)); // могли уже открыть другую команду
}
box().addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (e.target === box() || b && 'close' in b.dataset) box().close();
  else if (b?.dataset.team) openTeam(b.dataset.team);
});

// Заставка паузы в Live: тайм-аут, перерыв, просмотр эпизода. Одна на 2D и 3D.
// ESPN сообщает только начало паузы. Длина взята из 28 матчей декабря 2026: от события до первой секунды игры,
// поэтому отсчёт везде подписан «примерно». Когда следующее событие уже известно (3D идёт с задержкой), конец точный.
import { esc } from '../format.js';
import { tr } from '../i18n.js';
import { periodName } from '../live.js';
import { statsAt } from './feed.js';

export const LONG = { timeout: 180, short: 100, quarter: 165, half: 920, over: 175 };
const OVER = { timeout: 120, quarter: 180, half: 420, review: 240 }; // дольше этого после нуля заставку не держим: данные, видимо, отстали
const CALM = new Set(['sub', 'misc', 'timeout', 'end', 'review']), quiet = (e) => CALM.has(e.type) || e.type === 'foul' && e.subtype === 'tech';

// Пауза после события номер k. null: идёт игра или матч окончен
export function pauseAt(feed, k) {
  let at = null, end = null, out = null, review = null;
  for (let i = k; i >= 0 && quiet(feed.events[i]); i--) { const e = feed.events[i]; if (e.type === 'end') { end = e; break; } if (e.type === 'timeout') out ??= e; if (e.type === 'review') review = e; }
  at = end ?? out ?? review; if (!at || at.wallTime === null || feed.final || feed.events[k].type === 'over') return null;
  const q = at.period, r = { id: at.eventId, kind: 'timeout', period: q, side: at.side, start: at.wallTime, long: null, end: null, challenge: review ? /challenge/i.test(review.raw?.type?.text ?? '') : null, home: at.homeScore, away: at.awayScore };
  if (end) { if (q >= 4 && end.homeScore !== end.awayScore) return null; r.kind = q === 2 ? 'half' : 'quarter'; r.side = -1; r.challenge = null; r.long = q === 2 ? LONG.half : q >= 4 ? LONG.over : LONG.quarter; }
  else if (out) r.long = q <= 4 && feed.events.filter((e) => e.type === 'timeout' && e.period === q && e.i <= out.i).length <= 2 ? LONG.timeout : LONG.short; // первые два тайм-аута четверти с рекламой
  else r.kind = 'review';
  const n = feed.events.slice(k + 1).find((e) => !quiet(e));
  if (n && n.wallTime !== null) { r.next = true; r.end = Math.max(r.start, n.wallTime - (n.type === 'ft' ? 8 : Math.max(0, n.gameTime - at.gameTime)) * 1000); }
  return r;
}
// Сколько осталось для зрителя, чьи часы показывают now. left: секунды до продолжения, past: сколько длится
export function pauseLeft(p, now) {
  const past = Math.max(0, (now - p.start) / 1000); if (p.kind === 'review' && !p.next) return past > OVER.review ? null : { past, left: null, part: null };
  const all = p.end === null ? p.long : (p.end - p.start) / 1000, left = all - past; if (left < (p.next ? 0 : -OVER[p.kind])) return null;
  return { past, left: Math.max(0, left), part: all > 0 ? Math.min(1, Math.max(0, left / all)) : 0 };
}
export const digits = (s) => { const v = Math.ceil(s - 1e-6); return `${Math.floor(v / 60)}:${String(v % 60).padStart(2, '0')}`; };

export function createPause(el) {
  let shown = '', small = '', tick = '', hideT = 0, lag = ['', 0];
  const $ = (s) => el.querySelector(s), logo = (t) => (t.logo ? `<img src="${esc(t.logo)}" alt="">` : '');
  function best(feed, k, side) { const l = [...statsAt(feed, k)].filter(([id]) => feed.players.get(id)?.side === side).sort((a, b) => b[1].pts - a[1].pts)[0]; return l && l[1].pts ? `<span><small>${esc(feed.players.get(l[0]).name)}</small><b>${tr`${l[1].pts} очк`}</b></span>` : '<span></span>'; }
  function build(p, feed, k) {
    const [h, a] = feed.teams, t = feed.teams[p.side], what = p.challenge === null ? '' : p.challenge ? tr('Челлендж тренера') : tr('Судьи смотрят повтор');
    const title = p.kind === 'half' ? tr('Большой перерыв') : p.kind === 'quarter' ? (p.period >= 4 ? tr('Впереди овертайм') : tr('Перерыв')) : p.kind === 'timeout' ? tr('Тайм-аут') : what;
    const sub = p.kind === 'timeout' ? [t?.name, what].filter(Boolean).map(esc).join(' · ') : p.kind === 'review' ? esc(t?.name ?? tr('Игра остановлена')) : tr`Конец: ${esc(periodName(p.period).toLowerCase())}`;
    el.style.setProperty('--c', p.side >= 0 ? `var(--${p.side ? 'a' : 'h'})` : 'var(--h)'); el.style.setProperty('--d', p.side >= 0 ? `var(--${p.side ? 'a' : 'h'})` : 'var(--a)');
    el.innerHTML = `<i class="p1"></i><i class="p2"></i><div class="mp-box"><div class="mp-logo">${p.side >= 0 ? logo(t) : logo(h) + logo(a)}</div><h3>${title}</h3><p class="mp-sub">${sub}</p>
      <div class="mp-time"><small></small><b class="num" role="timer" aria-live="off"></b><div class="mp-bar"><i></i></div></div>
      ${p.kind === 'half' || p.kind === 'quarter' ? `<div class="mp-best">${best(feed, k, 0)}<strong class="num">${p.home}:${p.away}</strong>${best(feed, k, 1)}</div>` : ''}</div>
      <button class="mp-min" data-mc="pause" aria-label="${tr('Свернуть или развернуть заставку паузы')}" title="${tr('Свернуть или развернуть заставку паузы')}"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg></button>`;
  }
  const hide = () => { if (!shown) return; shown = ''; el.classList.remove('in'); el.classList.add('out'); clearTimeout(hideT); hideT = setTimeout(() => { el.hidden = true; el.innerHTML = ''; }, 480); };
  return {
    // true: заставка на экране. delay: на сколько секунд показ отстаёт от жизни. Плеер его уточняет, поэтому на всю паузу берём одно значение, иначе отсчёт скачет
    draw(feed, k, delay = 0, now = Date.now()) {
      let p = feed && k >= 0 ? pauseAt(feed, k) : null; if (p?.next && !delay) p = null; // 2D показывает сразу: раз игра уже пошла, табло не нужно
      if (p) { const key = `${p.id}|${delay > 0}|${Boolean(p.next)}`; if (lag[0] !== key) lag = [key, delay]; }
      const l = p && pauseLeft(p, now - lag[1] * 1000); if (!l) { hide(); return false; }
      const key = [p.id, p.kind, p.challenge].join('|');
      if (shown !== key) { clearTimeout(hideT); const again = shown.startsWith(`${p.id}|`); shown = key; tick = ''; build(p, feed, k); el.hidden = false; el.className = `mc-pause ${p.kind}${small === p.id ? ' small' : ''}${again ? ' still' : ''} in`; }
      const soon = l.left !== null && l.left <= 0, s = l.left === null ? digits(Math.floor(l.past)) : digits(l.left), mark = `${s}|${soon}|${l.left === null}`;
      if (mark !== tick) {
        tick = mark; $('.mp-time small').textContent = l.left === null ? tr('Пауза длится') : soon ? '' : p.end === null ? tr('Продолжение примерно через') : tr('Продолжение через');
        const b = $('.mp-time b'); b.textContent = soon ? tr('Вот-вот продолжат') : s; b.classList.toggle('word', soon);
        $('.mp-time').classList.toggle('last', l.left !== null && l.left <= 10); $('.mp-bar').hidden = l.part === null; $('.mp-bar i').style.transform = `scaleX(${(l.part ?? 0).toFixed(4)})`;
        b.classList.remove('beat'); if (l.left !== null && l.left <= 10 && !soon) { void b.offsetWidth; b.classList.add('beat'); }
      }
      return true;
    },
    toggle() { const on = el.classList.toggle('small'); small = on ? shown.split('|')[0] : ''; el.classList.add('still'); },
    hide, close() { clearTimeout(hideT); },
  };
}

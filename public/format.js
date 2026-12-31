import { tr, lang, locale, when } from './i18n.js';
export const $ = (s, r = document) => r.querySelector(s);
export const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const signOf = (v, sign) => (v < 0 ? '−' : sign && v > 0 ? '+' : '');
export const euro = (cents, sign = false) => {
  const v = cents / 100;
  return `${signOf(v, sign)}${Math.abs(v).toLocaleString(locale, { minimumFractionDigits: Number.isInteger(v) ? 0 : 2, maximumFractionDigits: 2 })} €`;
};
export const pct = (v, sign) => (v === null ? '–' : `${signOf(v, sign)}${Math.abs(v * 100).toFixed(0)}%`);
export const line = (l) => (l > 0 ? `+${l}` : l < 0 ? `−${-l}` : '0');
export const odd = (o) => (o / 100).toFixed(2);
export const tone = (n) => (n > 0 ? 'good' : n < 0 ? 'bad' : '');
export const plural = (n, a, b, c) => { if (lang === 'en') return n === 1 ? a : c; const d = n % 10, h = n % 100; return d === 1 && h !== 11 ? a : d > 1 && d < 5 && (h < 12 || h > 14) ? b : c; };
export const time = (t) => new Date(t).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });
export const date = (t) => when(t, { day: 'numeric', month: 'long' });
export const day = (t) => {
  const mid = (x) => new Date(x).setHours(0, 0, 0, 0);
  const d = Math.round((mid(t) - mid(Date.now())) / 864e5);
  return ({ '-1': `${tr('Вчера,')} `, 0: `${tr('Сегодня,')} `, 1: `${tr('Завтра,')} ` }[d] ?? '') + date(t);
};
export const until = (t) => `${date(t)}, ${time(t)}`;
const PROP = { pts: tr('очки'), reb: tr('подборы'), ast: tr('передачи'), tpm: tr('трёхочковые'), stl: tr('перехваты'), blk: tr('блокшоты'), pra: tr('очки + подборы + передачи'), pr: tr('очки + подборы'), pa: tr('очки + передачи'), ra: tr('подборы + передачи'), dd: tr('дабл-дабл'), td: tr('трипл-дабл') };
// ставка на игрока: в купоне имя лежит в name, в принятой ставке в player
const propLabel = (b) => `${b.name ?? b.player}: ${PROP[b.market] ?? b.market}${b.side === 'yes' ? '' : b.side === 'atleast' ? ` ${b.line}+` : ` ${b.side === 'over' ? tr('больше') : tr('меньше')} ${b.line}`}`;
export const pickLabel = (b, g) => (b.player ? propLabel(b) : b.market === 'total' ? tr`Тотал ${b.side === 'over' ? tr('больше') : tr('меньше')} ${b.line}`
  : b.market === 'ml' ? tr`Победа ${g[b.side].name}` : tr`Фора ${g[b.side].name} ${line(b.line)}`);
export const betLabel = (b) => (b.legs.length > 1 ? tr`Экспресс, ${b.legs.length} ${plural(b.legs.length, tr('событие'), tr('события'), tr('событий'))}` : pickLabel(b.legs[0], b.legs[0].game));
export const legMark = (l) => ({ won: `<b class="good">✓<span class="sr"> ${tr('зашло')}</span></b>`, lost: `<b class="bad">✕<span class="sr"> ${tr('не зашло')}</span></b>`, push: `<b>↺<span class="sr"> ${tr('возврат')}</span></b>`, pending: `<b class="wait">·<span class="sr"> ${tr('ждём')}</span></b>` }[l.status]);
// общий коэффициент * 100, считается так же, как в базе
export const totalOdds = (legs) => Math.round(legs.reduce((p, l) => (p * l.odds) / 100, 1) * 100);

const COLORS = ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23', '#9887ef', '#eb6263'];
export const colorOf = (S, id) => COLORS[S.users.findIndex((u) => u.id === id)] ?? '#b4bfec';
export const dot = (S, id) => `<i class="key" style="background:${colorOf(S, id)}"></i>`;
// фото игрока, а без него первая буква. Цвет тот же, что на графике
export const avatar = (S, u, w = 40, src = S.faces?.[u.id]) => `<i class="avatar" aria-hidden="true" style="--w:${w}px;--c:${colorOf(S, u.id)}">${src ? `<img src="${esc(src)}" alt="">` : esc([...u.name][0].toUpperCase())}</i>`;
export const betResult = (b) => (b.status === 'won' ? `<b class="good num">✓ ${euro(b.payout - b.stake * 100, true)}</b>`
  : b.status === 'lost' ? `<b class="bad num">✕ ${euro(-b.stake * 100)}</b>`
  : b.status === 'push' ? `<b>${tr('↺ Возврат')}</b>` : b.status === 'void' ? `<b>${tr('↺ Отменена, деньги вернулись')}</b>`
  : b.status === 'check' ? `<b class="wait">${tr('Проверяем счёт…')}</b>` : `<b class="wait">${tr('Ждём результат')}</b>`);
// можно ли сейчас ставить на матч: до начала по линии букмекера, во время игры по расчётной
export const canBet = (g) => Boolean(g?.odds) && (g.odds.live ? g.state === 'in' : g.state === 'pre' && g.start > Date.now() && g.status === 'STATUS_SCHEDULED');
export const liveTag = `<span class="tag">${tr('Лайв')}</span>`;

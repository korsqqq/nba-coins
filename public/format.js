export const $ = (s, r = document) => r.querySelector(s);
export const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const signOf = (v, sign) => (v < 0 ? '−' : sign && v > 0 ? '+' : '');
export const euro = (cents, sign = false) => {
  const v = cents / 100;
  return `${signOf(v, sign)}${Math.abs(v).toLocaleString('ru-RU', { minimumFractionDigits: Number.isInteger(v) ? 0 : 2, maximumFractionDigits: 2 })} €`;
};
export const pct = (v, sign) => (v === null ? '–' : `${signOf(v, sign)}${Math.abs(v * 100).toFixed(0)}%`);
export const line = (l) => (l > 0 ? `+${l}` : l < 0 ? `−${-l}` : '0');
export const odd = (o) => (o / 100).toFixed(2);
export const tone = (n) => (n > 0 ? 'good' : n < 0 ? 'bad' : '');
export const plural = (n, a, b, c) => { const d = n % 10, h = n % 100; return d === 1 && h !== 11 ? a : d > 1 && d < 5 && (h < 12 || h > 14) ? b : c; };
export const time = (t) => new Date(t).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
export const date = (t) => new Date(t).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' });
export const day = (t) => {
  const mid = (x) => new Date(x).setHours(0, 0, 0, 0);
  const d = Math.round((mid(t) - mid(Date.now())) / 864e5);
  return ({ '-1': 'Вчера, ', 0: 'Сегодня, ', 1: 'Завтра, ' }[d] ?? '') + date(t);
};
export const until = (t) => `${date(t)}, ${time(t)}`;
const PROP = { pts: 'очки', reb: 'подборы', ast: 'передачи', tpm: 'трёхочковые', stl: 'перехваты', blk: 'блокшоты', pra: 'очки + подборы + передачи', pr: 'очки + подборы', pa: 'очки + передачи', ra: 'подборы + передачи', dd: 'дабл-дабл', td: 'трипл-дабл' };
// ставка на игрока: в купоне имя лежит в name, в принятой ставке в player
const propLabel = (b) => `${b.name ?? b.player}: ${PROP[b.market] ?? b.market}${b.side === 'yes' ? '' : b.side === 'atleast' ? ` ${b.line}+` : ` ${b.side === 'over' ? 'больше' : 'меньше'} ${b.line}`}`;
export const pickLabel = (b, g) => (b.player ? propLabel(b) : b.market === 'total' ? `Тотал ${b.side === 'over' ? 'больше' : 'меньше'} ${b.line}`
  : b.market === 'ml' ? `Победа ${g[b.side].name}` : `Фора ${g[b.side].name} ${line(b.line)}`);
export const betLabel = (b) => (b.legs.length > 1 ? `Экспресс, ${b.legs.length} ${plural(b.legs.length, 'событие', 'события', 'событий')}` : pickLabel(b.legs[0], b.legs[0].game));
export const legMark = (l) => ({ won: '<b class="good">✓<span class="sr"> зашло</span></b>', lost: '<b class="bad">✕<span class="sr"> не зашло</span></b>', push: '<b>↺<span class="sr"> возврат</span></b>', pending: '<b class="wait">·<span class="sr"> ждём</span></b>' }[l.status]);
// общий коэффициент * 100, считается так же, как в базе
export const totalOdds = (legs) => Math.round(legs.reduce((p, l) => (p * l.odds) / 100, 1) * 100);

const COLORS = ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23', '#9887ef', '#eb6263'];
export const colorOf = (S, id) => COLORS[S.users.findIndex((u) => u.id === id)] ?? '#b4bfec';
export const dot = (S, id) => `<i class="key" style="background:${colorOf(S, id)}"></i>`;
// фото игрока, а без него первая буква. Цвет тот же, что на графике
export const avatar = (S, u, w = 40, src = S.faces?.[u.id]) => `<i class="avatar" aria-hidden="true" style="--w:${w}px;--c:${colorOf(S, u.id)}">${src ? `<img src="${esc(src)}" alt="">` : esc([...u.name][0].toUpperCase())}</i>`;
export const betResult = (b) => (b.status === 'won' ? `<b class="good num">✓ ${euro(b.payout - b.stake * 100, true)}</b>`
  : b.status === 'lost' ? `<b class="bad num">✕ ${euro(-b.stake * 100)}</b>`
  : b.status === 'push' ? '<b>↺ Возврат</b>' : b.status === 'void' ? '<b>↺ Отменена, деньги вернулись</b>'
  : b.status === 'check' ? '<b class="wait">Проверяем счёт…</b>' : '<b class="wait">Ждём результат</b>');
// можно ли сейчас ставить на матч: до начала по линии букмекера, во время игры по расчётной
export const canBet = (g) => Boolean(g?.odds) && (g.odds.live ? g.state === 'in' : g.state === 'pre' && g.start > Date.now() && g.status === 'STATUS_SCHEDULED');
export const liveTag = '<span class="tag">Лайв</span>';

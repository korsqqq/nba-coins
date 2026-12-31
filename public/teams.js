// Любимые команды: оформление сайта в цветах одной из трёх. Меняется только оттенок, светлота берётся из style.css,
// поэтому текст остаётся таким же читаемым, как в обычных синих цветах.
// сокращение ESPN: [название, цвет фона, цвет кнопок]
export const TEAMS = {
  ATL: ['Hawks', '#c8102e', '#fdb927'], BOS: ['Celtics', '#008348', '#ba9653'], BKN: ['Nets', '#33343a', '#c8ccd4'], CHA: ['Hornets', '#3a1f8f', '#00a3b4'],
  CHI: ['Bulls', '#ce1141', '#d6d3d4'], CLE: ['Cavaliers', '#860038', '#fdbb30'], DAL: ['Mavericks', '#0064b1', '#b8c4ca'], DEN: ['Nuggets', '#0e2240', '#fec524'],
  DET: ['Pistons', '#1d428a', '#bec0c2'], GS: ['Warriors', '#1d428a', '#ffc72c'], HOU: ['Rockets', '#ce0e2d', '#c4ced4'], IND: ['Pacers', '#0c2340', '#fdbb30'],
  LAC: ['Clippers', '#12173f', '#8cb9e0'], LAL: ['Lakers', '#552583', '#fdb927'], MEM: ['Grizzlies', '#5d76a9', '#9fb8e6'], MIA: ['Heat', '#98002e', '#f9a01b'],
  MIL: ['Bucks', '#00471b', '#eee1c6'], MIN: ['Timberwolves', '#266092', '#78be20'], NO: ['Pelicans', '#0a2240', '#b4975a'], NY: ['Knicks', '#1d428a', '#f58426'],
  OKC: ['Thunder', '#007ac1', '#ef6a3f'], ORL: ['Magic', '#0150b5', '#c4ced4'], PHI: ['76ers', '#1d42ba', '#c9d6f5'], PHX: ['Suns', '#3b1f7a', '#e56020'],
  POR: ['Trail Blazers', '#e03a3e', '#c4ced4'], SAC: ['Kings', '#5a2d81', '#b9c2cc'], SA: ['Spurs', '#3a3d42', '#c4ced4'], TOR: ['Raptors', '#ce1141', '#b59be6'],
  UTAH: ['Jazz', '#4e008e', '#79a3dc'], WSH: ['Wizards', '#002b5c', '#e8a0a8'],
};
export const emblem = (abbr, dark = false) => `https://a.espncdn.com/i/teamlogos/nba/500${dark ? '-dark' : ''}/${abbr.toLowerCase()}.png`;

// ---------- цвет: hex <-> OKLCH ----------
const toLin = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4), toGamma = (v) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);
export function lch(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => toLin(parseInt(hex.slice(i, i + 2), 16) / 255));
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b), m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b), s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, Math.hypot(A, B), Math.atan2(B, A)];
}
function rgb([L, C, h]) {
  const A = C * Math.cos(h), B = C * Math.sin(h), l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3, m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3, s = (L - 0.0894841775 * A - 1.291485548 * B) ** 3;
  return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s];
}
// цвета, которых экран показать не может, бледнеют, пока не станут возможными
function hex([L, C, h]) {
  let c = C, v = rgb([L, c, h]);
  while (c > 0 && v.some((x) => x < -0.0005 || x > 1.0005)) { c = Math.max(0, c - 0.004); v = rgb([L, c, h]); }
  return `#${v.map((x) => Math.round(toGamma(Math.min(1, Math.max(0, x))) * 255).toString(16).padStart(2, '0')).join('')}`;
}

export const PAINT = {
  back: ['top', 'bg', 'card', 'raised', 'fill', 'over', 'line', 'glass', 'dock', 'pane', 'field', 'edge', 'veil', 'text', 'muted', 'ink'],
  accent: ['accent', 'hover', 'press', 'link', 'ring', 'note'],
};
const BLUE = 0.13; // насыщенность синих панелей: у цвета команды она считается от неё
// base: обычные значения {card: '#28357f', …}, хвост с прозрачностью сохраняется
export function palette(base, abbr) {
  const [, back, accent] = TEAMS[abbr], out = {};
  for (const [kind, src] of [['back', back], ['accent', accent]]) {
    const [, c, h] = lch(src);
    for (const k of PAINT[kind]) { const [L, C] = lch(base[k]); out[k] = hex([L, C * Math.min(kind === 'back' ? 1 : 1.3, c / (kind === 'back' ? BLUE : 0.115)), h]) + base[k].slice(7); }
  }
  return out;
}

// какую из любимых показать: случайную, но не ту же, что в прошлый раз
export function choose(teams, last, rnd = Math.random) {
  const list = (teams ?? []).filter((t) => TEAMS[t]), fresh = list.filter((t) => t !== last), from = fresh.length ? fresh : list;
  return from[Math.floor(rnd() * from.length)] ?? null;
}

// ---------- на странице ----------
const KEY = 'nba-fan'; // {teams, last, off, skip, looks}. teams: чтобы цвета были сразу, до ответа базы. skip: кому выбор уже предлагали.
// off и looks (свой дизайн: номер игрока -> команды) только для этого устройства
let mem = {};
try { mem = JSON.parse(localStorage.getItem(KEY)) ?? {}; } catch { /* останутся значения по умолчанию */ }
const save = (o) => { mem = { ...mem, ...o }; try { localStorage.setItem(KEY, JSON.stringify(mem)); } catch { /* только до закрытия страницы */ } };
export const fan = { off: () => Boolean(mem.off), skipped: (id) => mem.skip === id, skip: (id) => save({ skip: id }), teams: () => mem.teams ?? null, look: (id) => mem.looks?.[id] ?? null };
let base = null, shown = null, current = null;
// свой дизайн важнее топ-3
export function dress(top, id) {
  const teams = fan.look(id) ?? top ?? null;
  const root = document.documentElement, box = document.querySelector('#fan');
  if (String(teams) !== String(mem.teams ?? null)) save({ teams });
  if (!teams?.includes(current)) { current = teams ? choose(teams, mem.last) : null; if (current) save({ last: current }); }
  const team = mem.off ? null : current;
  root.classList.toggle('calm', Boolean(mem.off));
  if (team === shown) return;
  shown = team;
  const keys = [...PAINT.back, ...PAINT.accent];
  if (!base) { const css = getComputedStyle(root); base = Object.fromEntries(keys.map((k) => [k, css.getPropertyValue(`--${k}`).trim()])); }
  const now = team ? palette(base, team) : null;
  for (const k of keys) now ? root.style.setProperty(`--${k}`, now[k]) : root.style.removeProperty(`--${k}`);
  document.querySelector('meta[name=theme-color]').content = (now ?? base).top;
  box.innerHTML = team ? ['left', 'right'].map((s) => `<img class="${s}" src="${emblem(team, true)}" alt="" decoding="async">`).join('') : '';
}
export function toggle() { save({ off: !mem.off }); dress(mem.teams); }
export function undress() { dress(null); }
// пустой список: снова цвета топ-3
export function setLook(id, teams) {
  const looks = { ...mem.looks }; delete looks[id];
  if (teams.length) looks[id] = teams;
  save({ looks, off: false });
}

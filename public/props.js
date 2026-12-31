// Ставки на игроков: названия, выбор строк, личная статистика. Кэфы и расчёт в базе.
import { tr } from './i18n.js';
export const MARKETS = [['pts', tr('Очки')], ['reb', tr('Подборы')], ['ast', tr('Передачи')], ['tpm', tr('Трёхочковые')], ['stl', tr('Перехваты')], ['blk', tr('Блокшоты')],
  ['pra', tr('Очки + подборы + передачи')], ['pr', tr('Очки + подборы')], ['pa', tr('Очки + передачи')], ['ra', tr('Подборы + передачи')], ['dd', tr('Дабл-дабл')], ['td', tr('Трипл-дабл')]];
export const BASIC = 6; // первые шесть основные, дальше комбинации
// ответ nba_props: lines [[игрок, рынок, сторона, линия, кэф, основная]]
export function parseProps(r) {
  const lines = r.lines.map(([player, market, side, line, odds, main]) => ({ player, market, side, line, odds, main }));
  return { open: r.open, fetched: r.fetched, players: r.players, lines, markets: MARKETS.filter(([k]) => lines.some((l) => l.market === k)) };
}
const order = { over: 0, under: 1, atleast: 2, yes: 3 };
const sort = (a, b) => a.line - b.line || order[a.side] - order[b.side];
export const linesOf = (P, player, market) => {
  const all = P.lines.filter((l) => l.player === player && l.market === market).sort(sort);
  return { main: all.filter((l) => l.main), more: all.filter((l) => !l.main) };
};
// та же ставка в свежей линии. У больше/меньше линия могла сдвинуться, тогда берётся новая основная
export const findLine = (P, p) => {
  const same = P.lines.filter((l) => l.player === p.player && l.market === p.market && l.side === p.side);
  return same.find((l) => l.line === p.line) ?? (p.side === 'over' || p.side === 'under' ? same.find((l) => l.main) : null) ?? null;
};
export const samePick = (a, b) => a.gameId === b.gameId && a.market === b.market && a.side === b.side && (a.player ?? null) === (b.player ?? null) && (!a.player || a.line === b.line);

// Решает, что будет с купоном. clash: выбранное раньше остаётся, пока игрок сам не согласится на замену
export function addPick(picks, next, max = 10) {
  if (max === 1) return { picks: picks.some((p) => samePick(p, next)) ? [] : [next] }; // без экспрессов: новый выбор просто заменяет прежний
  const i = picks.findIndex((p) => p.gameId === next.gameId);
  if (i >= 0 && samePick(picks[i], next)) return { picks: picks.filter((_, k) => k !== i) };
  if (i >= 0) return { picks, clash: { next, old: picks[i], why: 'game', after: next.live ? [next] : picks.map((p, k) => (k === i ? next : p)) } };
  if (picks.length && (next.live || picks.some((p) => p.live))) return { picks, clash: { next, why: 'live', after: [next] } };
  if (picks.length >= max) return { picks, clash: { why: 'max' } };
  return { picks: [...picks, next] };
}

// личные правила: сколько ставок ещё можно сделать за сутки и когда освободится следующая. Окончательно решает база
export function quota(S, except = null, now = Date.now()) {
  const day = S.me.limits?.day;
  if (!day) return null;
  const at = S.bets.filter((b) => b.user_id === S.me.id && b.id !== except && b.status !== 'void' && b.placed > now - 864e5).map((b) => b.placed).sort((a, b) => b - a);
  return { day, left: Math.max(0, day - at.length), next: at.length >= day ? at[day - 1] + 864e5 : null };
}
export const rulesText = (l) => [l.stake && tr`ставка ровно ${l.stake} €`, l.single && tr('без экспрессов'), l.day && tr`не больше ${l.day} ставок за сутки`].filter(Boolean).join(', ');

// журнал игр сезона: средние и последние пять матчей по любому показателю
export function parseLog(j) {
  const at = Object.fromEntries((j.names ?? []).map((n, i) => [n, i])), num = (s, n) => Number.parseInt(s[at[n]], 10) || 0;
  const games = (j.seasonTypes ?? []).filter((t) => !/preseason/i.test(t.displayName)).flatMap((t) => (t.categories ?? []).filter((c) => c.type === 'event').flatMap((c) => c.events ?? [])).map((e) => {
    const s = e.stats, g = j.events?.[e.eventId], pts = num(s, 'points'), reb = num(s, 'totalRebounds'), ast = num(s, 'assists'), stl = num(s, 'steals'), blk = num(s, 'blocks');
    const tens = [pts, reb, ast, stl, blk].filter((v) => v >= 10).length;
    return { start: Date.parse(g?.gameDate) || 0, opp: g?.opponent?.abbreviation ?? '', home: g?.atVs !== '@', min: num(s, 'minutes'),
      pts, reb, ast, stl, blk, tpm: num(s, 'threePointFieldGoalsMade-threePointFieldGoalsAttempted'), pra: pts + reb + ast, pr: pts + reb, pa: pts + ast, ra: reb + ast, dd: Number(tens >= 2), td: Number(tens >= 3) };
  }).sort((a, b) => b.start - a.start);
  const avg = (k) => (games.length ? games.reduce((n, g) => n + g[k], 0) / games.length : null);
  return { count: games.length, last: games.slice(0, 5), avg };
}

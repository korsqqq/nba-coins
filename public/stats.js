// Вся статистика считается здесь из списка ставок. Суммы в центах.
import { tr } from './i18n.js';
const sum = (list, f) => list.reduce((s, x) => s + f(x), 0);
const gain = (b) => b.payout - b.stake * 100;

// Итог по группе рассчитанных ставок. Возвраты не влияют на оборот, процент побед и ROI.
export function totals(bets) {
  const decided = bets.filter((b) => b.status === 'won' || b.status === 'lost');
  const won = decided.filter((b) => b.status === 'won').length;
  const staked = sum(decided, (b) => b.stake * 100), profit = sum(decided, gain);
  return {
    count: decided.length, won, lost: decided.length - won, push: bets.filter((b) => b.status === 'push').length,
    staked, profit, returned: staked + profit,
    winRate: decided.length ? won / decided.length : null, roi: staked ? profit / staked : null,
  };
}

const MARKETS = [['ml', tr('Победитель')], ['spread', tr('Фора')], ['total', tr('Тотал')], ['player', tr('Игроки')], ['express', tr('Экспресс')], ['live', tr('Лайв')]];
// тип купона: рынок единственного события или экспресс
const kind = (b) => (b.live ? 'live' : b.legs.length > 1 ? 'express' : b.legs[0].player_id ? 'player' : b.legs[0].market);
export const isOpen = (b) => b.status === 'pending' || b.status === 'check';
const ODDS = [[tr('до 1.50'), 0, 150], ['1.50–1.99', 150, 200], ['2.00–2.99', 200, 300], ['3.00–9.99', 300, 1000], [tr('от 10.00'), 1000, Infinity]];

// день ставки: местный день матча, у экспресса последнего (как на вкладке «Матчи»)
const dayOf = (b) => new Date(Math.max(...b.legs.map((l) => l.game.start ?? b.settled))).setHours(0, 0, 0, 0);
function byKey(list, key) {
  const m = new Map();
  for (const x of list) m.set(key(x), [...(m.get(key(x)) ?? []), x]);
  return [...m];
}
// Выборы команд: победа или фора, в ординарах и в экспрессах. Деньги считаются только по ординарам:
// выигрыш экспресса нельзя честно поделить между командами.
function teamStats(done) {
  const picks = done.flatMap((b) => b.legs.filter((l) => l.market !== 'total' && !l.player_id).map((l) => ({ b, l, team: l.game[l.side] })));
  return byKey(picks, (p) => p.team.name).map(([name, list]) => ({
    ...totals(list.filter((p) => p.b.legs.length === 1).map((p) => p.b)), name, abbr: list[0].team.abbr, logo: list[0].team.logo,
    hit: list.filter((p) => p.l.status === 'won').length, tried: list.filter((p) => p.l.status === 'won' || p.l.status === 'lost').length,
    bets: list.map((p) => p.b).reverse(),
  })).sort((a, b) => b.profit - a.profit || b.hit - a.hit || a.name.localeCompare(b.name));
}

// Ставки для раздела «Ставки»: по дням (новые сверху), по матчам (сначала несыгранные, ближайшие выше) или по игрокам (сначала свои).
export function groupBets(bets, by, me) {
  const group = (key, list) => ({ key, bets: list, ...totals(list), open: list.filter(isOpen).length, inPlay: sum(list.filter(isOpen), (b) => b.stake * 100) });
  if (by === 'date') return byKey(bets, dayOf).map(([k, list]) => group(k, list)).sort((a, b) => b.key - a.key);
  if (by === 'user') return byKey(bets, (b) => b.user_id).map(([k, list]) => group(k, list)).sort((a, b) => (b.key === me) - (a.key === me) || a.key - b.key);
  return byKey(bets.flatMap((b) => b.legs.map((l) => ({ b, l }))), (p) => p.l.game_id).map(([k, list]) => ({
    ...group(k, list.map((p) => p.b)), game: list[0].l.game,
    hit: list.filter((p) => p.l.status === 'won').length, tried: list.filter((p) => p.l.status === 'won' || p.l.status === 'lost').length,
  })).sort((a, b) => {
    const x = a.game.state === 'post', y = b.game.state === 'post';
    return x - y || (x ? b.game.start - a.game.start : a.game.start - b.game.start);
  });
}

export function playerStats(u, bets, since = 0) {
  const mine = bets.filter((b) => b.user_id === u.id);
  const open = mine.filter(isOpen);
  const done = mine.filter((b) => !isOpen(b) && b.status !== 'void' && b.settled >= since).sort((a, b) => a.settled - b.settled || a.id - b.id);
  const decided = done.filter((b) => b.status !== 'push');

  let run = 0, streak = 0, bestStreak = 0;
  const curve = decided.map((b) => {
    const s = b.status === 'won' ? 1 : -1;
    streak = Math.sign(streak) === s ? streak + s : s;
    bestStreak = Math.max(bestStreak, streak);
    return { at: b.settled, profit: (run += gain(b)) };
  });
  const byProfit = [...decided].sort((a, b) => gain(b) - gain(a));
  const group = (name, list) => ({ name, ...totals(list) });
  return {
    ...u, ...totals(done), curve, streak, bestStreak,
    pending: open.length, inPlay: sum(open, (b) => b.stake * 100),
    form: decided.slice(-10).map((b) => b.status),
    avgStake: decided.length ? sum(decided, (b) => b.stake * 100) / decided.length : null,
    avgOdds: decided.length ? sum(decided, (b) => b.odds) / decided.length / 100 : null,
    best: byProfit[0]?.status === 'won' ? byProfit[0] : null,
    worst: byProfit.at(-1)?.status === 'lost' ? byProfit.at(-1) : null,
    markets: MARKETS.map(([k, n]) => group(n, decided.filter((b) => kind(b) === k))),
    odds: ODDS.map(([n, lo, hi]) => group(n, decided.filter((b) => b.odds >= lo && b.odds < hi))),
    teams: teamStats(done),
    days: byKey(done, dayOf).map(([at, list]) => ({ at, ...totals(list), bets: [...list].reverse() })).sort((a, b) => b.at - a.at),
  };
}

// Вся статистика считается здесь из списка ставок. Суммы в центах.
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

const MARKETS = [['ml', 'Победитель'], ['spread', 'Фора'], ['total', 'Тотал'], ['express', 'Экспресс'], ['live', 'Лайв']];
// тип купона: рынок единственного события или экспресс
const kind = (b) => (b.live ? 'live' : b.legs.length > 1 ? 'express' : b.legs[0].market);
const isOpen = (b) => b.status === 'pending' || b.status === 'check';
const ODDS = [['до 1.50', 0, 150], ['1.50–1.99', 150, 200], ['2.00–2.99', 200, 300], ['3.00–9.99', 300, 1000], ['от 10.00', 1000, Infinity]];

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
  const teams = new Map();
  for (const b of decided) {
    const [l] = b.legs;
    if (b.legs.length > 1 || l.market === 'total') continue;
    const name = l.game[l.side].name;
    teams.set(name, [...(teams.get(name) ?? []), b]);
  }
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
    teams: [...teams].map(([n, l]) => group(n, l)).sort((a, b) => b.profit - a.profit),
  };
}

// Хранит части, которые база уже прислала, и собирает из них полное состояние.
export function collector() {
  const have = {}; // часть: { h: отпечаток, v: список }
  const list = (k) => have[k]?.v ?? [];
  return {
    seen: () => Object.fromEntries(Object.entries(have).map(([k, p]) => [k, p.h])),
    merge({ parts, ...head }) {
      Object.assign(have, parts);
      return {
        ...head,
        games: [...list('live'), ...list('games')].sort((a, b) => a.start - b.start || (a.id < b.id ? -1 : 1)),
        bets: [...list('open'), ...list('done')].sort((a, b) => b.placed - a.placed || b.id - a.id),
        faces: have.faces?.v ?? {}, // фото игроков
        votes: have.votes?.v ?? { until: 0, rounds: [], picks: {}, log: {}, results: {} }, // прогнозы и голосование
      };
    },
  };
}

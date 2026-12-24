// Справка о командах: таблица, травмы, матчи. Браузер берёт её прямо у ESPN, ключ не нужен.
// На ставки и деньги эти данные не влияют, всё важное проверяет база.
const HOST = 'https://site.api.espn.com/apis/';
const IDS = { ATL: 1, BOS: 2, BKN: 17, CHA: 30, CHI: 4, CLE: 5, DAL: 6, DEN: 7, DET: 8, GS: 9, HOU: 10, IND: 11, LAC: 12, LAL: 13, MEM: 29, MIA: 14,
  MIL: 15, MIN: 16, NO: 3, NY: 18, OKC: 25, ORL: 19, PHI: 20, PHX: 21, POR: 22, SAC: 23, SA: 24, TOR: 28, UTAH: 26, WSH: 27 };
export const teamId = (abbr) => (IDS[abbr] ? String(IDS[abbr]) : null);

const STATUS = { Out: 'Не играет', 'Day-To-Day': 'Под вопросом', Doubtful: 'Скорее не сыграет', Questionable: 'Под вопросом', Probable: 'Скорее сыграет', Suspension: 'Дисквалификация' };
const PART = { Achilles: 'Ахилл', Foot: 'Стопа', Calf: 'Икра', Ankle: 'Голеностоп', Toe: 'Палец ноги', Knee: 'Колено', Teeth: 'Зубы', Hamstring: 'Задняя мышца бедра', Groin: 'Пах',
  Concussion: 'Сотрясение', Hip: 'Тазобедренный сустав', Hand: 'Кисть', Back: 'Спина', Heel: 'Пятка', Shoulder: 'Плечо', Finger: 'Палец руки', Thumb: 'Большой палец руки', Illness: 'Болезнь',
  Quadriceps: 'Квадрицепс', Wrist: 'Запястье', Personal: 'Личные причины', Leg: 'Нога', 'Lower Leg': 'Голень', Pectoral: 'Грудная мышца', Nose: 'Нос', Oblique: 'Косая мышца живота',
  Elbow: 'Локоть', Neck: 'Шея', Head: 'Голова', Eye: 'Глаз', Face: 'Лицо', Rib: 'Рёбра', Ribs: 'Рёбра', Abdomen: 'Живот', Thigh: 'Бедро', Shin: 'Голень', Forearm: 'Предплечье', Arm: 'Рука', Rest: 'Отдых',
  Suspension: 'Дисквалификация', Conditioning: 'Набирает форму', Adductor: 'Приводящая мышца' };

export function parseStandings(j) {
  const west = (c) => /west/i.test(c.name);
  return j.children.map((c) => ({
    west: west(c),
    teams: c.standings.entries.map((e) => {
      const s = Object.fromEntries(e.stats.map((x) => [x.type, x.displayValue]));
      return { id: String(e.team.id), name: e.team.shortDisplayName, abbr: e.team.abbreviation, logo: e.team.logos?.[0]?.href ?? null, seed: Number(s.playoffseed),
        wins: Number(s.wins), losses: Number(s.losses), pct: s.winpercent, gb: s.gamesbehind, streak: s.streak ?? '', last10: s.lasttengames, home: s.home, road: s.road, diff: Number(s.differential) };
    }).sort((a, b) => a.seed - b.seed),
  })).sort((a, b) => a.west - b.west);
}
export function parseInjuries(j) {
  return {
    name: j.team?.displayName ?? null, color: /^[0-9a-f]{6}$/i.test(j.team?.color ?? '') ? j.team.color : null, logo: j.team?.logo ?? null,
    list: (j.injuries ?? []).flatMap((x) => (x.injuries ? x.injuries : x)).filter((x) => x.athlete).map((x) => {
      const d = x.details ?? {}, back = d.returnDate ? new Date(`${d.returnDate}T12:00:00`).getTime() : null;
      return { player: x.athlete.displayName, status: STATUS[x.status] ?? x.status, out: x.status === 'Out' || x.status === 'Suspension', season: d.fantasyStatus?.description === 'OFS',
        part: d.type ? (PART[d.type] ?? d.type) + ({ Left: ' слева', Right: ' справа' }[d.side] ?? '') : null, back, updated: Date.parse(x.date) };
    }).sort((a, b) => b.out - a.out || b.updated - a.updated),
  };
}
export function parseSchedule(j, id) {
  const games = j.events.flatMap((e) => {
    const c = e.competitions[0], me = c.competitors.find((x) => String(x.team.id) === id), op = c.competitors.find((x) => String(x.team.id) !== id);
    if (!me || !op) return [];
    return [{ start: Date.parse(e.date), home: me.homeAway === 'home', cup: c.type?.abbreviation === 'CC', done: c.status.type.completed, state: c.status.type.state,
      us: me.score?.value ?? null, them: op.score?.value ?? null, opp: { id: String(op.team.id), name: op.team.shortDisplayName, logo: op.team.logos?.[0]?.href ?? null } }];
  }).sort((a, b) => a.start - b.start);
  const last = games.filter((g) => g.done && g.us !== null && g.them !== null).slice(-10).reverse();
  const avg = (k) => (last.length ? last.reduce((s, g) => s + g[k], 0) / last.length : null);
  return { last, next: games.filter((g) => g.state === 'pre').slice(0, 3), scored: avg('us'), allowed: avg('them') };
}

const cache = new Map();
function get(path, parse, minutes) {
  const old = cache.get(path);
  if (old && Date.now() - old.at < minutes * 60e3) return old.data;
  const data = fetch(HOST + path, { signal: AbortSignal.timeout(15e3) }).then((r) => { if (!r.ok) throw new Error(`ESPN ответил ${r.status}`); return r.json(); }).then(parse);
  cache.set(path, { at: Date.now(), data });
  data.catch(() => cache.delete(path)); // ошибку не запоминаем
  return data;
}
const NBA = 'site/v2/sports/basketball/nba/';
export const nba = {
  standings: () => get('v2/sports/basketball/nba/standings', parseStandings, 5),
  injuries: (id) => get(`${NBA}injuries?team=${id}`, parseInjuries, 5),
  schedule: (id) => get(`${NBA}teams/${id}/schedule`, (j) => parseSchedule(j, id), 5),
};

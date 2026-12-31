// Справка о командах: таблица, травмы, матчи. Браузер берёт её прямо у ESPN, ключ не нужен.
// На ставки и деньги эти данные не влияют, всё важное проверяет база.
import { parseMatch } from './live.js';
import { parseLog } from './props.js';
const HOST = 'https://site.api.espn.com/apis/', WEB = 'https://site.web.api.espn.com/apis/';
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
      return { id: x.athlete.headshot?.href?.match(/(\d+)\.png/)?.[1] ?? x.athlete.links?.[0]?.href?.match(/\/id\/(\d+)/)?.[1] ?? null, player: x.athlete.displayName, status: STATUS[x.status] ?? x.status, out: x.status === 'Out' || x.status === 'Suspension', season: d.fantasyStatus?.description === 'OFS',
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

// сыгранные матчи одного дня: счёт, четверти, лучшие игроки
const LEADERS = ['points', 'rebounds', 'assists'];
export function parseResults(j) {
  return j.events.flatMap((e) => {
    const c = e.competitions[0];
    if (!e.status.type.completed || e.status.type.name !== 'STATUS_FINAL') return [];
    const side = (w) => {
      const x = c.competitors.find((t) => t.homeAway === w);
      return { id: String(x.team.id), name: x.team.shortDisplayName, abbr: x.team.abbreviation, logo: x.team.logo ?? null, score: Number(x.score), parts: (x.linescores ?? []).map((l) => Number(l.value)),
        leaders: LEADERS.flatMap((kind) => { const l = x.leaders?.find((y) => y.name === kind)?.leaders?.[0]; return l?.athlete ? [{ kind, value: l.displayValue, name: l.athlete.displayName }] : []; }) };
    };
    return [{ id: String(e.id), start: Date.parse(e.date), ot: e.status.period > 4, home: side('home'), away: side('away') }];
  });
}

const POS = { G: 'Защитник', F: 'Форвард', C: 'Центровой' };
const COUNTRY = { USA: 'США', Canada: 'Канада', France: 'Франция', Germany: 'Германия', Spain: 'Испания', Serbia: 'Сербия', Slovenia: 'Словения', Croatia: 'Хорватия', Greece: 'Греция', Turkey: 'Турция', Türkiye: 'Турция', Turkiye: 'Турция',
  Lithuania: 'Литва', Latvia: 'Латвия', Estonia: 'Эстония', Ukraine: 'Украина', Russia: 'Россия', Georgia: 'Грузия', Israel: 'Израиль', Italy: 'Италия', Poland: 'Польша', Portugal: 'Португалия', Switzerland: 'Швейцария', Austria: 'Австрия',
  Belgium: 'Бельгия', Netherlands: 'Нидерланды', England: 'Англия', 'United Kingdom': 'Великобритания', Sweden: 'Швеция', Finland: 'Финляндия', Denmark: 'Дания', Montenegro: 'Черногория', 'Bosnia and Herzegovina': 'Босния и Герцеговина', 'Bosnia & Herzegovina': 'Босния и Герцеговина',
  'Czech Republic': 'Чехия', Australia: 'Австралия', 'New Zealand': 'Новая Зеландия', Japan: 'Япония', China: 'Китай', 'South Korea': 'Южная Корея', Lebanon: 'Ливан', Brazil: 'Бразилия', Argentina: 'Аргентина', Mexico: 'Мексика', Bahamas: 'Багамы', 'The Bahamas': 'Багамы',
  'Dominican Republic': 'Доминикана', 'Puerto Rico': 'Пуэрто-Рико', Jamaica: 'Ямайка', Nicaragua: 'Никарагуа', Haiti: 'Гаити', Nigeria: 'Нигерия', Cameroon: 'Камерун', Senegal: 'Сенегал', Mali: 'Мали', Sudan: 'Судан', 'South Sudan': 'Южный Судан', Egypt: 'Египет', Angola: 'Ангола',
  Congo: 'Конго', 'DR Congo': 'ДР Конго', 'Democratic Republic of the Congo': 'ДР Конго', 'Democratic Republic of Congo': 'ДР Конго', Gabon: 'Габон', Guinea: 'Гвинея', Ghana: 'Гана', Kenya: 'Кения', Tanzania: 'Танзания' };
// уменьшенное фото: полный файл в десятки раз тяжелее
export const photo = (id, w = 120) => `https://a.espncdn.com/combiner/i?img=/i/headshots/nba/players/full/${id}.png&w=${w}&h=${Math.round(w * 0.73)}`;

export function parseRoster(j) {
  return {
    coach: j.coach?.[0] ? `${j.coach[0].firstName} ${j.coach[0].lastName}` : null,
    players: j.athletes.map((a) => ({
      id: String(a.id), name: a.displayName, number: a.jersey ?? null, pos: a.position?.abbreviation ?? null, role: POS[a.position?.abbreviation] ?? a.position?.displayName ?? null,
      born: a.dateOfBirth ? Date.parse(a.dateOfBirth) : null, age: a.age ?? null, cm: a.height ? Math.round(a.height * 2.54) : null, kg: a.weight ? Math.round(a.weight * 0.4536) : null,
      place: a.birthPlace ? [a.birthPlace.city, COUNTRY[a.birthPlace.country] ?? a.birthPlace.country].filter(Boolean).join(', ') || null : null,
      college: a.college?.name ?? null, debut: a.debutYear ?? null, rookie: a.experience?.years === 0, salary: a.contract?.salary || null,
    })).sort((a, b) => 'GFC'.indexOf(a.pos) - 'GFC'.indexOf(b.pos) || a.name.localeCompare(b.name)),
  };
}
const SPLIT = { 'Regular Season': 'Сезон', Postseason: 'Плей-офф', Playoffs: 'Плей-офф', Career: 'Карьера' };
export function parsePlayer(j) {
  const st = j.statistics, pick = (names, row) => Object.fromEntries(names.map((n, i) => [n, row[i]]));
  const log = j.gameLog?.statistics?.[0];
  return {
    splits: (st?.splits ?? []).map((x) => ({ name: SPLIT[x.displayName] ?? x.displayName, ...pick(st.names, x.stats) })),
    games: (log?.events ?? []).flatMap((x) => {
      const e = j.gameLog.events?.[x.eventId];
      if (!e) return [];
      const home = String(e.homeTeamId) === String(e.team?.id), us = home ? e.homeTeamScore : e.awayTeamScore, them = home ? e.awayTeamScore : e.homeTeamScore;
      return [{ start: Date.parse(e.gameDate), opp: e.opponent?.abbreviation ?? '', home, us, them, won: e.gameResult === 'W', ...pick(log.names, x.stats) }];
    }).sort((a, b) => b.start - a.start),
  };
}

const cache = new Map();
function get(path, parse, minutes, host = HOST) {
  const old = cache.get(path);
  if (old && Date.now() - old.at < minutes * 60e3) return old.data;
  const data = fetch(host + path, { signal: AbortSignal.timeout(15e3) }).then((r) => { if (!r.ok) throw new Error(`ESPN ответил ${r.status}`); return r.json(); }).then(parse);
  cache.set(path, { at: Date.now(), data });
  data.catch(() => cache.delete(path)); // ошибку не запоминаем
  return data;
}
const NBA = 'site/v2/sports/basketball/nba/';
export const nba = {
  standings: () => get('v2/sports/basketball/nba/standings', parseStandings, 5),
  injuries: (id) => get(`${NBA}injuries?team=${id}`, parseInjuries, 5),
  roster: (id) => get(`${NBA}teams/${id}/roster`, parseRoster, 30),
  player: (id) => get(`common/v3/sports/basketball/nba/athletes/${id}/overview`, parsePlayer, 5, WEB),
  // сегодня и 7 полных дней до него. ESPN отдаёт только по одному дню, дни у него по восточному времени США
  results: async (now = Date.now()) => {
    const since = new Date(now); since.setHours(0, 0, 0, 0); since.setDate(since.getDate() - 7);
    const us = (t) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(t).replaceAll('-', '');
    const days = [...new Set(Array.from({ length: 9 }, (_, i) => us(now - i * 864e5)))];
    const r = await Promise.allSettled(days.map((d, i) => get(`${NBA}scoreboard?dates=${d}`, parseResults, i < 2 ? 2 : 720)));
    return { failed: r.filter((x) => x.status === 'rejected').length,
      games: r.flatMap((x) => x.value ?? []).filter((g) => g.start >= since).sort((a, b) => b.start - a.start || (a.id < b.id ? -1 : 1)) };
  },
  log: (id) => get(`common/v3/sports/basketball/nba/athletes/${id}/gamelog`, parseLog, 30, WEB),
  match: (id) => get(`${NBA}summary?event=${id}`, parseMatch, 0.1),
  schedule: (id) => get(`${NBA}teams/${id}/schedule`, (j) => parseSchedule(j, id), 5),
};

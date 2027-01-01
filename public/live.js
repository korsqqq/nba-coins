// Подробности матча от ESPN: ход игры, статистика, графики. Только для показа, на ставки и деньги не влияет.
import { tr, lang, fixed } from './i18n.js';
const clean = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
const metres = (feet) => tr`${fixed(feet * 0.3048)} м`;
export const periodName = (n) => (n <= 4 ? tr`${n}-я четверть` : n === 5 ? tr('Овертайм') : tr`${n - 4}-й овертайм`);

const FOUL = { personal: tr('фол'), shooting: tr('фол при броске'), 'loose ball': tr('фол в борьбе за мяч'), offensive: tr('фол в атаке'), 'offensive charge': tr('фол в атаке'), technical: tr('технический фол'), 'personal take': tr('тактический фол'), 'transition take': tr('тактический фол'), 'personal block': tr('фол, блокировка'),
  'flagrant foul type 1': tr('неспортивный фол'), 'flagrant foul type 2': tr('грубый неспортивный фол'), 'clear path': tr('фол, срыв быстрой атаки'), 'away from play': tr('фол без мяча'), 'double technical': tr('обоюдный технический фол') };
const LOSS = { 'lost ball': tr('потеря'), 'bad pass': tr('неточный пас'), 'out of bounds lost ball': tr('мяч ушёл в аут'), 'out of bounds bad pass': tr('пас в аут'), 'offensive foul': tr('потеря из-за фола в атаке'), 'back court': tr('потеря, возврат мяча в свою зону'), traveling: tr('пробежка'),
  'steps out of bounds': tr('заступ в аут'), 'offensive goaltending': tr('помеха мячу в атаке'), 'double dribble': tr('двойное ведение'), 'discontinue dribble': tr('двойное ведение'), 'palming': tr('пронос мяча'), 'kicked ball': tr('игра ногой'), inbound: tr('ошибка при вводе мяча') };
const keys = (o) => Object.keys(o).sort((a, b) => b.length - a.length).join('|');
const RULES = [
  [/^(.+?) vs\. (.+?)(?: \((.+?) gains possession\))?$/, (m) => tr`Спорный мяч: ${m[1]} и ${m[2]}${m[3] ? tr`, мяч у ${m[3]}` : ''}`],
  [/^(.+?) blocks (.+?) ?['’]s\b.*$/, (m) => tr`${m[1]} блокирует бросок, бросает ${m[2]}`],
  [/^(.+?) (makes|misses) (?:(technical|flagrant|clear path) )?free throw(?: (?:flagrant |clear path )?(\d) of (\d))?.*$/, (m) => tr`${m[1]} ${m[2] === 'makes' ? tr('забивает') : tr('не забивает')} штрафной${m[4] ? ` ${tr`(${m[4]} из ${m[5]})`}` : ''}`],
  [/^(.+?) (makes|misses) (.*?)(?: \((.+?) assists\))?$/, (m, p) => {
    const three = p.pointsAttempted === 3 || p.scoreValue === 3 || /three/.test(m[3]), feet = m[3].match(/(\d+)-foot/)?.[1];
    const kind = /dunk/.test(m[3]) ? tr('сверху') : three ? tr('трёхочковый') : /layup/.test(m[3]) ? tr('из-под кольца') : /tip/.test(m[3]) ? tr('добивание') : /hook/.test(m[3]) ? tr('крюком') : tr('двухочковый');
    return `${m[1]} ${m[2] === 'makes' ? tr('забивает') : tr('не забивает')} ${kind}${feet > 4 ? ` ${tr`с ${metres(feet)}`}` : ''}${m[4] ? tr`, передача: ${m[4]}` : ''}`;
  }],
  [/^(.+?) (offensive|defensive)(?: team)? rebound$/, (m) => tr`${m[1]}: подбор ${m[2] === 'offensive' ? tr('в атаке') : tr('в защите')}`],
  [/^(.+?) enters the game for (.+)$/, (m) => tr`Замена: выходит ${m[1]}, садится ${m[2]}`],
  [new RegExp(`^(.+?) (${keys(LOSS)})(?: turnover)?(?: \\((.+?) steals\\))?$`), (m) => `${m[1]}: ${LOSS[m[2]]}${m[3] ? tr`, перехват: ${m[3]}` : ''}`],
  [new RegExp(`^(.+?) (${keys(FOUL)})(?: foul)?$`), (m) => `${m[1]}: ${FOUL[m[2]]}`],
  [/^(.+?) defensive goaltending(?: violation)?$/, (m) => tr`${m[1]}: помеха мячу, бросок засчитан`],
  [/^(.+?) (\d+) second (?:turnover|violation)$/, (m) => tr`${m[1]}: нарушение ${m[2]} секунд`],
  [/^(\d+) second violation$/, (m) => tr`Нарушение ${m[1]} секунд`],
  [/^shot clock (?:violation|turnover)$/, () => tr('Не успели бросить за 24 секунды')],
  [/^delay of game violation$/, () => tr('Задержка игры')],
  [/coach['’]s challenge.*overturned/, (m, p, t) => tr`${t.match(/\[(.+?)\]/)?.[1] ?? ''}: тренер оспорил, решение отменили`],
  [/coach['’]s challenge.*(?:stands|upheld|confirmed)/, (m, p, t) => tr`${t.match(/\[(.+?)\]/)?.[1] ?? ''}: тренер оспорил, решение осталось`],
  [/coach['’]s challenge/, (m, p, t) => (t.match(/\[(.+?)\]/) ? tr`${t.match(/\[(.+?)\]/)[1]}: тренер оспорил, решение на видеопросмотре` : tr`${t.replace(/ coach['’]s challenge.*/i, '')}: тренер оспаривает решение`)],
  [/ref-initiated review.*overturned/, () => tr('Видеопросмотр: решение отменили')],
  [/ref-initiated review.*(?:stands|upheld|confirmed)/, () => tr('Видеопросмотр: решение осталось')],
  [/ref-initiated review/, () => tr('Судьи смотрят видеоповтор')],
  [/^(.+?) (?:full|short|regular)?\s*timeout$/, (m) => tr`Тайм-аут: ${/^official/i.test(m[1]) ? tr('судейский') : m[1]}`],
  [/^end of the (\d)\w* quarter$/, (m) => tr`Конец ${m[1]}-й четверти`],
  [/^end of (?:the )?(?:\d\w* )?(?:ot|overtime)$/, () => tr('Конец овертайма')],
  [/^end of (?:the )?game$/, () => tr('Конец матча')],
].map(([re, f]) => [new RegExp(re.source, 'i'), f]);
// незнакомую фразу показываем как есть, по-английски
export function playText(p) {
  const t = clean(p.text);
  if (lang === 'en') return t; // ESPN и так пишет по-английски
  for (const [re, f] of RULES) { const m = t.match(re); if (m) return f(m.map((x, i) => (i && x && (x.toLowerCase() in FOUL || x.toLowerCase() in LOSS || /^(makes|misses|offensive|defensive)$/i.test(x)) ? x.toLowerCase() : x)), p, t); }
  return t;
}

const secs = (c) => { const [a, b] = String(c ?? '0').split(':'); return b === undefined ? Number(a) || 0 : a * 60 + Number(b); };
const start = (n) => (n <= 4 ? (n - 1) * 720 : 2880 + (n - 5) * 300); // секунда матча, с которой идёт период
const FT = /free throw/i;
const STATS = ['minutes', 'points', 'rebounds', 'assists', 'fieldGoalsMade-fieldGoalsAttempted', 'threePointFieldGoalsMade-threePointFieldGoalsAttempted', 'freeThrowsMade-freeThrowsAttempted', 'steals', 'blocks', 'turnovers', 'fouls', 'plusMinus'];
export const TEAM_STATS = [['fieldGoalPct', tr('Попадания с игры'), '%'], ['threePointFieldGoalPct', tr('Трёхочковые'), '%'], ['freeThrowPct', tr('Штрафные'), '%'], ['totalRebounds', tr('Подборы')], ['offensiveRebounds', tr('Подборы в атаке')], ['assists', tr('Передачи')],
  ['steals', tr('Перехваты')], ['blocks', tr('Блоки')], ['totalTurnovers', tr('Потери')], ['pointsInPaint', tr('Очки из краски')], ['fastBreakPoints', tr('Очки в быстрых атаках')], ['fouls', tr('Фолы')], ['largestLead', tr('Наибольший отрыв')]];

export function parseMatch(j) {
  const c = j.header.competitions[0], st = c.status;
  const side = (w) => {
    const x = c.competitors.find((t) => t.homeAway === w), id = String(x.team.id), same = (t) => String(t.team?.id) === id;
    const box = j.boxscore?.players?.find(same)?.statistics?.[0], team = j.boxscore?.teams?.find(same)?.statistics ?? [];
    return { id, name: x.team.name ?? x.team.shortDisplayName, abbr: x.team.abbreviation, logo: x.team.logos?.[0]?.href ?? x.team.logo ?? null, score: Number(x.score) || 0,
      parts: (x.linescores ?? []).map((l) => Number(l.displayValue ?? l.value)),
      stats: Object.fromEntries(team.map((s) => [s.name, s.displayValue])),
      players: (box?.athletes ?? []).map((a) => ({ id: String(a.athlete.id), name: a.athlete.shortName ?? a.athlete.displayName, full: a.athlete.displayName, starter: Boolean(a.starter), on: a.active && st.type.state === 'in',
        stats: a.didNotPlay || !a.stats?.length ? null : STATS.map((k) => a.stats[box.keys.indexOf(k)] ?? '–') })) };
  };
  const wp = new Map((j.winprobability ?? []).map((x) => [String(x.playId), x.homeWinPercentage]));
  const plays = (j.plays ?? []).map((p) => {
    const n = p.period?.number ?? 1, len = n <= 4 ? 720 : 300, clock = p.clock?.displayValue ?? '', q = p.coordinate;
    const shot = p.shootingPlay && !FT.test(p.type?.text ?? '') && !FT.test(p.text ?? '') && q && Math.abs(q.x) < 100 && Math.abs(q.y) < 100;
    return { id: String(p.id), period: n, clock, at: start(n) + Math.min(len, Math.max(0, len - secs(clock))), text: playText(p), team: p.team ? String(p.team.id) : null, home: p.homeScore, away: p.awayScore,
      scored: Boolean(p.scoringPlay), points: p.scoreValue ?? 0, wp: wp.get(String(p.id)) ?? null, shot: shot ? { x: q.x, y: q.y, three: p.pointsAttempted === 3 || (p.scoringPlay && p.scoreValue === 3) } : null };
  });
  const m = { state: st.type.state, name: st.type.name, period: st.period ?? 0, clock: st.displayClock ?? '', home: side('home'), away: side('away'), plays,
    length: start(Math.max(4, st.period ?? 0, ...plays.map((p) => p.period)) + 1) };
  return Object.defineProperty(m, 'raw', { value: j }); // исходный ответ для Match Center; в сравнение и JSON не попадает
}
export const matchStatus = (m) => (m.state === 'pre' ? tr('Ещё не начался') : m.state === 'post' ? tr`Завершён${m.period > 4 ? tr(', овертайм') : ''}` : m.name === 'STATUS_HALFTIME' ? tr('Большой перерыв')
  : m.name === 'STATUS_END_PERIOD' || /^0?0?:?0?0(\.0)?$/.test(m.clock) ? tr`Конец: ${periodName(m.period).toLowerCase()}` : `${periodName(m.period)}, ${m.clock}`);

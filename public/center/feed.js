// Единая лента событий матча. Её читают 2D, 3D, табло, карточки, список событий и графики.
// Только факты ESPN: чего нет в ответе, то здесь null, и показ обязан это учитывать.
import { shotStyle, periodStart, FT } from './engine/data.js';
const clean = (s) => String(s ?? '').replace(/\s+/g, ' ').trim(), norm = (s) => String(s ?? '').normalize('NFD').replace(/[^A-Za-z]/g, '').toLowerCase();
const secs = (c) => { const [a, b] = String(c ?? '0').split(':'); return b === undefined ? Number(a) || 0 : a * 60 + Number(b); };
export const periodLen = (q) => (q <= 4 ? 720 : 300);
export { periodStart };

function kind(p, type) {
  if (/^Jumpball/i.test(type)) return 'jump';
  if (/^Free Throw/i.test(type)) return 'ft';
  if (p.shootingPlay) return 'shot';
  if (/Rebound/i.test(type)) return 'reb';
  if (/Turnover/i.test(type)) return 'to';
  if (/Foul|Technical/i.test(type)) return 'foul';
  if (/Substitution/i.test(type)) return 'sub';
  if (/Timeout/i.test(type)) return 'timeout';
  if (/^End/i.test(type)) return /Game/i.test(type) ? 'over' : 'end';
  if (/Review|Challenge/i.test(type)) return 'review';
  return 'misc';
}
const ZERO = { pts: 0, reb: 0, ast: 0, stl: 0, blk: 0, to: 0, pf: 0, fgm: 0, fga: 0, tpm: 0, tpa: 0, ftm: 0, fta: 0 };
const DUNK = new Set(['dunk', 'oop', 'tipdunk']);

// raw: ответ ESPN summary, say: текст события на языке сайта
export function buildFeed(raw, say = (p) => clean(p.text)) {
  const comp = raw.header.competitions[0], st = comp.status, gameId = String(raw.header.id ?? comp.id), players = new Map(), byName = new Map();
  const teams = ['home', 'away'].map((w, i) => {
    const c = comp.competitors.find((x) => x.homeAway === w), t = c.team, box = raw.boxscore?.players?.find((p) => String(p.team.id) === String(t.id))?.statistics?.[0];
    for (const a of box?.athletes ?? []) { const p = { id: String(a.athlete.id), name: a.athlete.displayName, short: a.athlete.shortName ?? a.athlete.displayName, num: a.athlete.jersey ?? '', side: i, starter: Boolean(a.starter) }; players.set(p.id, p); byName.set(norm(p.name), p.id); }
    const hex = (v, d) => (/^[0-9a-f]{6}$/i.test(v ?? '') ? `#${v}` : d);
    return { side: i, id: String(t.id), name: t.name ?? t.shortDisplayName, abbr: t.abbreviation, logo: t.logos?.[0]?.href ?? t.logo ?? null, color: hex(t.color, '#35439a'), alt: hex(t.alternateColor, '#bfcaf5'), score: Number(c.score) || 0 };
  });
  const wp = new Map((raw.winprobability ?? []).map((w) => [String(w.playId), w.homeWinPercentage])), stats = new Map(), hot = new Map(), run = [0, 0], miles = new Set();
  const stat = (id) => { let s = stats.get(id); if (!s) stats.set(id, s = { ...ZERO }); return s; };
  let wall = null, lead = 0, tied = false, prob = null;
  const events = (raw.plays ?? []).map((p, i) => {
    const type = clean(p.type?.text), text = clean(p.text), k = kind(p, type), q = p.period?.number ?? 1, c = Math.min(periodLen(q), Math.max(0, secs(p.clock?.displayValue))), xy = p.coordinate;
    const t = Date.parse(p.wallclock ?? ''); if (Number.isFinite(t)) wall = wall === null ? t : Math.max(wall, t); // ESPN иногда возвращается на несколько секунд назад
    const side = p.team ? teams.findIndex((x) => x.id === String(p.team.id)) : -1; let ids = (p.participants ?? []).map((x) => String(x.athlete?.id)).filter((x) => x !== 'undefined');
    const e = { gameId, eventId: String(p.id), sequence: Number(p.sequenceNumber ?? i), i, period: q, clock: p.clock?.displayValue ?? '', gameTime: periodStart(q) + periodLen(q) - c, wallTime: wall, teamId: p.team ? String(p.team.id) : null, side, playerIds: ids,
      type: k, subtype: null, description: say(p), points: 0, made: null, coordinates: xy && Math.abs(xy.x) < 100 && Math.abs(xy.y) < 100 ? { x: xy.x, y: xy.y } : null, distance: null,
      homeScore: p.homeScore ?? 0, awayScore: p.awayScore ?? 0, winProbability: wp.get(String(p.id)) ?? null, tags: [], weight: 0, raw: p };
    const tag = (kind, o = {}) => e.tags.push({ kind, ...o });
    if (k === 'shot') {
      const style = shotStyle(type), b = text.match(/^(.+?) blocks (.+?) ?['’]s\b/);
      e.subtype = style.kind; e.made = Boolean(p.scoringPlay); e.points = p.pointsAttempted || (p.scoreValue > 0 ? p.scoreValue : 2);
      e.shooter = ids[0] ?? null; e.assist = e.made ? ids[1] ?? null : null; e.blocker = null;
      if (b) { e.blocker = byName.get(norm(b[1])) ?? null; e.shooter = byName.get(norm(b[2])) ?? e.shooter; e.blocked = true; ids = [e.shooter, e.blocker].filter(Boolean); e.playerIds = ids; }
      if (e.coordinates) e.distance = Math.hypot(e.coordinates.x - 25, e.coordinates.y) * FT;
    } else if (k === 'ft') { e.made = Boolean(p.scoringPlay); e.points = 1; e.shooter = ids[0] ?? null; e.n = Number(type.match(/(\d) of/)?.[1]) || 1; e.of = Number(type.match(/of (\d)/)?.[1]) || 1; }
    else if (k === 'reb') { e.subtype = /Offensive/i.test(type) ? 'off' : 'def'; e.team = !ids.length; }
    else if (k === 'to') { e.subtype = /steals\)/.test(text) ? 'steal' : 'loss'; e.stealer = e.subtype === 'steal' ? ids[1] ?? null : null; }
    else if (k === 'foul') e.subtype = /Technical/i.test(type) ? 'tech' : /Flagrant/i.test(type) ? 'flagrant' : /Shooting/i.test(type) ? 'shooting' : /Offensive|Charge/i.test(type) ? 'offensive' : 'personal';
    /* статистика к этому моменту: складывается из тех же событий */
    const a = ids[0] ? stat(ids[0]) : null, close = Math.abs(e.homeScore - e.awayScore) <= 5, late = q >= 4 && c <= 120;
    if (k === 'shot') {
      const s = e.shooter ? stat(e.shooter) : null; if (s) { s.fga++; if (e.points === 3) s.tpa++; if (e.made) { s.fgm++; s.pts += e.points; if (e.points === 3) s.tpm++; } const h = e.made ? (hot.get(e.shooter) ?? 0) + 1 : 0; hot.set(e.shooter, h); e.hot = h; }
      if (e.assist) stat(e.assist).ast++; if (e.blocker) stat(e.blocker).blk++;
    } else if (k === 'ft' && a) { a.fta++; if (e.made) { a.ftm++; a.pts++; } } else if (k === 'reb' && a) a.reb++; else if (k === 'to' && a) { a.to++; if (e.stealer) stat(e.stealer).stl++; } else if (k === 'foul' && a && e.subtype !== 'tech') a.pf++;
    const before = prob; prob = e.winProbability ?? prob; let w = 0;
    if (e.blocked) { w = 2.4; tag('block', { who: e.blocker }); }
    if (e.made && side >= 0) {
      run[side] += e.points; run[1 - side] = 0; const was = lead; lead = e.homeScore - e.awayScore; w = k === 'ft' ? 0 : 1;
      if (k === 'shot') { if (DUNK.has(e.subtype)) { w = 3; tag('dunk', { who: e.shooter }); } else if (e.points === 3) { w = 1.9; tag('three', { who: e.shooter }); } if (e.hot >= 3) { w += 0.5 + e.hot * 0.3; tag('hot', { who: e.shooter, n: e.hot }); } }
      if (lead === 0 && was !== 0) { w += 0.8; tied = true; tag('tie', { side }); } else if (lead !== 0 && (was !== 0 && Math.sign(was) !== Math.sign(lead) || was === 0 && tied)) { w += 1.5; tied = false; tag('lead', { side }); }
      if (run[side] >= 8) { w += 0.7; tag('run', { side, n: run[side] }); }
      const s = ids[0] ? stats.get(ids[0]) : null; for (const m of [20, 30, 40, 50, 60]) if (s?.pts >= m && !miles.has(ids[0] + m)) { miles.add(ids[0] + m); w += 1.2; tag('mile', { who: ids[0], n: m }); }
      if (late && close && k === 'shot') { w = w * 1.6 + 1; tag('clutch', { side }); }
    }
    if (k === 'to' && e.stealer) w = Math.max(w, 1.1);
    if (prob !== null && before !== null) w += Math.abs(prob - before) * 14;
    e.weight = w; e.snap = new Map(); for (const id of [...new Set([...ids, e.assist, e.blocker].filter(Boolean))]) if (stats.has(id)) e.snap.set(id, { ...stats.get(id) });
    return e;
  });
  const final = st.type.state === 'post';
  if (final) { // победный бросок виден только задним числом: последняя смена лидера в концовке
    const win = Math.sign(teams[0].score - teams[1].score), e = events.findLast((x) => x.made && x.tags.some((t) => t.kind === 'lead')); if (e && e.period >= 4 && periodStart(e.period) + periodLen(e.period) - e.gameTime <= 24 && Math.sign(e.homeScore - e.awayScore) === win) { e.tags.push({ kind: 'winner', side: e.side }); e.weight += 5; }
  }
  const top = events.filter((e) => e.type === 'shot' && e.weight >= 2.9).sort((a, b) => b.weight - a.weight).slice(0, 28), blocks = events.filter((e) => e.blocked).sort((a, b) => b.weight - a.weight).slice(0, 4);
  for (const e of [...top, ...blocks]) e.key = true;
  return { gameId, state: st.type.state, final, period: st.period ?? 0, clock: st.displayClock ?? '', teams, players, events, index: new Map(events.map((e) => [e.eventId, e])), periods: [...new Set(events.map((e) => e.period))].sort((a, b) => a - b) };
}
// статистика всех игроков после события номер i
export function statsAt(feed, i) { const s = new Map(); for (let k = Math.min(i, feed.events.length - 1); k >= 0; k--) for (const [id, v] of feed.events[k].snap) if (!s.has(id)) s.set(id, v); return s; }
// отпечаток события: изменился – ESPN его исправил
export const mark = (e) => [e.type, e.subtype, e.made, e.points, e.period, e.clock, e.side, e.playerIds.join('.'), e.homeScore, e.awayScore, e.coordinates?.x, e.coordinates?.y].join('|');
export function diffFeed(old, now) {
  if (!old) return { added: now.events.map((e) => e.eventId), changed: [], removed: [], periods: now.periods };
  const added = [], changed = [], hit = new Set();
  for (const e of now.events) { const o = old.index.get(e.eventId); if (!o) { added.push(e.eventId); hit.add(e.period); } else if (mark(o) !== mark(e)) { changed.push(e.eventId); hit.add(e.period).add(o.period); } }
  const removed = old.events.filter((e) => !now.index.has(e.eventId)); for (const e of removed) hit.add(e.period);
  return { added, changed, removed: removed.map((e) => e.eventId), periods: [...hit] };
}

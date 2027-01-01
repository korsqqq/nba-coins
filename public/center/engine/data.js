// Ответ ESPN → чистая модель матча. Здесь только факты, ничего не придумывается.
export const FT = 0.3048, COURT = { L: 28.65, W: 15.24, rimX: 12.725, rimY: 3.048 };
const secs = (c) => { const [a, b] = String(c).split(':'); return b === undefined ? +a || 0 : a * 60 + +b; };
export const periodStart = (q) => (q <= 4 ? (q - 1) * 720 : 2880 + (q - 5) * 300);
const ok = (c) => c && Math.abs(c.x) < 100 && Math.abs(c.y) < 100;
const norm = (s) => String(s ?? '').normalize('NFD').replace(/[^A-Za-z]/g, '').toLowerCase();

// какая команда куда атакует, ESPN не сообщает: выбираем сами и меняем после перерыва. 1: вправо, −1: влево
export const attacks = (team, q) => ((q <= 2 || q > 4 && q % 2 === 1) === (team === 0) ? 1 : -1);
export function shotStyle(t) {
  const mode = /Driving/.test(t) ? 'drive' : /Cutting/.test(t) ? 'cut' : /Running/.test(t) ? 'run' : '';
  const k = [[/Alley Oop Dunk/, 'oop'], [/Alley Oop/, 'ooplay'], [/(Putback|Tip) Dunk/, 'tipdunk'], [/Dunk/, 'dunk'], [/Tip|Putback/, 'tip'], [/Hook/, 'hook'], [/Floating/, 'floater'], [/Reverse/, 'reverse'], [/Finger|Layup/, 'layup'],
    [/Step Back/, 'stepback'], [/Fade/, 'fade'], [/Turnaround/, 'turn'], [/Pullup|Running/, 'pullup'], [/Heave/, 'heave']].find(([r]) => r.test(t))?.[1] ?? 'jump';
  return { kind: k, mode };
}
export function buildGame(raw, rosters = []) {
  const comp = raw.header.competitions[0], body = new Map(rosters.flatMap((r) => r.athletes).map((a) => [String(a.id), a])), players = new Map(), byName = new Map();
  const teams = ['home', 'away'].map((w, i) => {
    const c = comp.competitors.find((x) => x.homeAway === w), box = raw.boxscore.players.find((p) => String(p.team.id) === String(c.team.id)).statistics[0];
    const list = box.athletes.map((a) => {
      const b = body.get(String(a.athlete.id)), pos = b?.position?.abbreviation ?? a.athlete.position?.abbreviation ?? 'F';
      const p = { id: String(a.athlete.id), name: a.athlete.displayName, short: a.athlete.shortName, num: a.athlete.jersey ?? '', H: ((b?.height ?? { G: 76, F: 80, C: 83 }[pos] ?? 79) * 0.0254), kg: (b?.weight ?? 215) * 0.4536, pos, team: i, starter: a.starter, box: Object.fromEntries(box.names.map((n, k) => [n, a.stats?.[k]])) };
      players.set(p.id, p); byName.set(norm(p.name), p.id); return p;
    });
    return { i, id: String(c.team.id), name: c.team.name, city: c.team.location, abbr: c.team.abbreviation, color: `#${c.team.color}`, alt: `#${c.team.alternateColor}`, score: +c.score, players: list, starters: list.filter((p) => p.starter).map((p) => p.id) };
  });
  const wp = new Map((raw.winprobability ?? []).map((w) => [String(w.playId), w.homeWinPercentage]));
  let lastWp = 0.5;
  const events = raw.plays.map((p, i) => {
    const type = p.type.text.replace(/\n/g, ' '), text = p.text.replace(/\s+/g, ' ').trim(), a = (p.participants ?? []).map((x) => String(x.athlete.id)), q = p.period.number, c = secs(p.clock.displayValue);
    lastWp = wp.get(String(p.id)) ?? lastWp;
    const e = { i, id: String(p.id), q, c, clock: p.clock.displayValue, g: periodStart(q) + (q <= 4 ? 720 : 300) - c, team: p.team ? teams.findIndex((t) => t.id === String(p.team.id)) : -1, hs: p.homeScore, as: p.awayScore, text, type, raw: p, wp: lastWp, p: a[0] ?? null, p2: a[1] ?? null,
      pos: ok(p.coordinate) ? { d: p.coordinate.y * FT, w: (p.coordinate.x - 25) * FT } : null };
    if (/^Jumpball/.test(type)) e.k = 'jump';
    else if (/^Free Throw/.test(type)) Object.assign(e, { k: 'ft', made: p.scoringPlay, n: +type.match(/(\d) of/)?.[1] || 1, of: +type.match(/of (\d)/)?.[1] || 1, pts: 1 });
    else if (p.shootingPlay) {
      const b = text.match(/^(.+?) blocks (.+?) ?['’]s\b/);
      Object.assign(e, { k: 'shot', made: p.scoringPlay, pts: p.pointsAttempted || p.scoreValue || 2 }, shotStyle(type));
      if (b) Object.assign(e, { blk: byName.get(norm(b[1])) ?? null, p: byName.get(norm(b[2])) ?? a[0], p2: null });
      if (!e.made) e.p2 = null;
    } else if (/Rebound/.test(type)) Object.assign(e, { k: 'reb', off: /Offensive/.test(type) });
    else if (/Turnover/.test(type)) Object.assign(e, { k: 'to', live: /steals\)/.test(text), oob: /Out of Bounds/.test(type) });
    else if (/Foul/.test(type)) Object.assign(e, { k: 'foul', shooting: /Shooting/.test(type), offensive: /Offensive|Charge/.test(type) });
    else if (/Substitution/.test(type)) e.k = 'sub';
    else if (/Timeout/.test(type)) e.k = 'timeout';
    else if (/^End/.test(type)) e.k = 'end';
    else e.k = 'misc';
    return e;
  }).filter((e) => !(e.k === 'end' && /Game/.test(e.type)));
  // ESPN иногда записывает замену между промахом и подбором; на площадке подбор был раньше
  for (let i = 0; i < events.length - 2; i++) {
    const m = events[i]; if (!(m.k === 'shot' || m.k === 'ft' && m.n === m.of) || m.made) continue; let j = i + 1; while (['sub', 'misc', 'timeout'].includes(events[j]?.k)) j++;
    const r = events[j]; if (j > i + 1 && r?.k === 'reb' && r.q === m.q && !events.slice(i + 1, j).some((x) => x.k === 'sub' && x.p === r.p)) { events.splice(j, 1); events.splice(i + 1, 0, r); r.g = Math.min(r.g, events[i + 2].g); }
  }
  // то же с остальными событиями: ушедший на замену успел сыграть эпизод до неё
  for (let i = 1; i < events.length; i++) {
    const e = events[i]; if (!['shot', 'to', 'reb', 'foul'].includes(e.k) || !e.p) continue; let j = i - 1, k = -1; while (j >= 0 && ['sub', 'misc', 'timeout'].includes(events[j].k) && events[j].q === e.q) { if (events[j].k === 'sub' && events[j].p2 === e.p) k = j; j--; }
    if (k >= 0 && !events.slice(k, i).some((x) => x.k === 'sub' && x.p === e.p2)) { const to = j + 1; events.splice(i, 1); events.splice(to, 0, e); e.g = Math.min(e.g, events[to + 1].g); }
  }
  events.forEach((e, i) => { e.i = i; });
  // кто на площадке в каждый момент: старт и замены
  const five = teams.map((t) => [...t.starters]), fixes = [];
  for (const e of events) {
    if (e.k === 'sub') { const k = five.findIndex((f) => f.includes(e.p2)); if (k >= 0 && !five[k].includes(e.p)) five[k][five[k].indexOf(e.p2)] = e.p; }
    // ESPN забыл замену: играет тот, кого «нет» на площадке. Уходит тот, кто дальше не участвует или сам «выходит на замену»
    const out = e.k !== 'sub' && !/Technical|Challenge|Delay/.test(e.type) && players.has(e.p) && ['shot', 'reb', 'to', 'ft', 'foul'].includes(e.k) && !five[players.get(e.p).team].includes(e.p) ? players.get(e.p).team : -1;
    if (out >= 0) {
      const has = (x, id) => x.p === id || x.p2 === id || x.blk === id, seen = (id) => { const n = events.slice(e.i).find((x) => has(x, id)); return !n ? 1e9 : n.k === 'sub' && n.p === id ? 1e8 + n.i : n.i; };
      const x = [...five[out]].sort((a, b) => seen(b) - seen(a))[0]; let j = e.i; while (j > 0 && events[j - 1].five && events[j - 1].five[out].includes(x) && !events[j - 1].five[out].includes(e.p) && !has(events[j - 1], x) && events[j - 1].k !== 'end' && events[j - 1].q === e.q) j--;
      for (let k = j; k < e.i; k++) events[k].five[out] = events[k].five[out].map((q) => (q === x ? e.p : q)); five[out][five[out].indexOf(x)] = e.p; fixes.push({ at: j, in: e.p, out: x });
    }
    e.five = five.map((f) => [...f]);
  }
  return { id: String(raw.header.id), date: comp.date, teams, players, events, fixes };
}

// Смысл матча: счёт, статистика на любой момент, важные эпизоды, программа показа. Всё из событий ESPN.
const n1 = (v) => v;
export function buildStory(game, tl, track, say) {
  const st = new Map([...game.players.keys()].map((id) => [id, { pts: 0, reb: 0, ast: 0, stl: 0, blk: 0, to: 0, pf: 0, fgm: 0, fga: 0, tpm: 0, tpa: 0, ftm: 0, fta: 0, hot: 0 }])), steps = [], moments = []; let run = [0, 0], lead = 0;
  const pl = (id) => game.players.get(id), nm = (id) => pl(id)?.name ?? '', T = game.teams; let flagged = new Set();
  const sc = (e) => tl.scenes.find((s) => e.t >= s.t0 - 0.01 && e.t <= s.t1 + 0.01);
  game.events.forEach((e) => {
    const a = st.get(e.p), b = st.get(e.p2), d0 = lead, tags = []; let w = 0;
    if (e.k === 'shot' && a) { a.fga++; if (e.pts === 3) a.tpa++; if (e.made) { a.fgm++; a.pts += e.pts; if (e.pts === 3) a.tpm++; a.hot++; if (b) b.ast++; } else a.hot = 0; if (e.blk && st.has(e.blk)) { st.get(e.blk).blk++; w = 2.4; tags.push({ kind: 'block', title: 'Блок-шот', who: e.blk }); } }
    if (e.k === 'ft' && a) { a.fta++; if (e.made) { a.ftm++; a.pts++; } } if (e.k === 'reb' && a) a.reb++; if (e.k === 'to' && a) { a.to++; if (b) b.stl++; } if (e.k === 'foul' && a) a.pf++;
    if ((e.k === 'shot' || e.k === 'ft') && e.made) {
      const pts = e.k === 'ft' ? 1 : e.pts; run[e.team] += pts; run[1 - e.team] = 0; lead = e.hs - e.as; const close = Math.abs(lead) <= 6, late = e.q >= 4 && e.g > periodEnd(e.q) - 300; w = e.k === 'ft' ? 0 : 1;
      if (e.k === 'shot') {
        if (['dunk', 'oop', 'tipdunk'].includes(e.kind)) { w = 3; tags.push({ kind: 'dunk', title: e.kind === 'oop' ? 'Аллей-уп' : e.kind === 'tipdunk' ? 'Добивание сверху' : 'Данк', who: e.p }); }
        else if (e.pts === 3) { w = 1.9; tags.push({ kind: 'three', title: 'Трёхочковый', who: e.p }); }
        if (a?.hot >= 3) { w += 0.5 + a.hot * 0.3; tags.push({ kind: 'hot', title: `${a.hot} попадания подряд`.replace(/^([5-9]|1\d) попадания/, '$1 попаданий'), who: e.p }); }
        if (e.mode === 'run') w += 0.4;
      }
      if (d0 !== 0 && lead !== 0 && Math.sign(d0) !== Math.sign(lead) || d0 === 0 && lead !== 0 && e.g > 200 && flagged.has('tie')) { w += 1.5; tags.push({ kind: 'lead', title: `${T[e.team].name} выходят вперёд`, team: e.team }); } flagged.delete('tie'); if (lead === 0) { flagged.add('tie'); w += 0.8; tags.push({ kind: 'tie', title: 'Счёт равный', team: e.team }); }
      if (run[e.team] >= 8) { w += 0.7; const key = `r${e.team}${Math.floor(run[e.team] / 2)}`; tags.push({ kind: 'run', title: `Рывок ${T[e.team].name}: ${run[e.team]}:0`, team: e.team, key }); }
      for (const m of [20, 30, 40, 50]) if (a && a.pts >= m && !flagged.has(e.p + m)) { flagged.add(e.p + m); w += 1.2; tags.push({ kind: 'mile', title: `${m} очков`, who: e.p }); }
      if (late && close && e.k === 'shot') { w = w * 1.6 + 1; tags.push({ kind: 'clutch', title: 'Решающие минуты', team: e.team }); }
    }
    for (const id of [e.p, e.p2]) { const s = st.get(id); if (s && [s.pts, s.reb, s.ast].filter((v) => v >= 10).length >= 2 && !flagged.has(id + 'dd')) { flagged.add(id + 'dd'); w += 0.8; tags.push({ kind: 'mile', title: 'Дабл-дабл', who: id }); } }
    if (e.k === 'to' && e.p2) w = Math.max(w, 1.1);
    w += Math.abs(e.wp - (game.events[e.i - 1]?.wp ?? 0.5)) * 14; e.w = w; e.tags = tags; e.say = say(e);
    const snap = new Map(); for (const id of [e.p, e.p2, e.blk]) if (st.has(id)) snap.set(id, { ...st.get(id) }); e.snap = snap; steps.push(e); if (w >= 2.2 || tags.length) moments.push(e);
  });
  void nm; void n1; void sc;
  const ev = [...steps].filter((e) => e.t != null).sort((a, b) => a.t - b.t || a.i - b.i);
  const idx = (t) => { let a = 0, b = ev.length; while (a < b) { const m = (a + b) >> 1; if (ev[m].t <= t) a = m + 1; else b = m; } return a; };
  const statsAt = (t) => { const s = new Map([...game.players.keys()].map((id) => [id, null])); for (let i = idx(t) - 1; i >= 0; i--) for (const [id, v] of ev[i].snap) if (!s.get(id)) s.set(id, v); return s; };
  const scoreAt = (t) => { const e = ev[idx(t) - 1]; return e ? [e.hs, e.as] : [0, 0]; };
  track.cheers = ev.filter((e) => e.k === 'shot' && e.made && e.w >= 2.6).map((e) => ({ pid: e.p, t0: e.t + 0.75, t1: e.t + 2.5, style: e.pts === 3 ? 'three' : ['dunk', 'oop', 'tipdunk'].includes(e.kind) ? 'flex' : 'pump' })).filter((c) => !track.ball.some((g) => g.pid === c.pid && g.t0 < c.t1 && g.t1 > c.t0));
  return { ev, moments, idx, statsAt, scoreAt };
}
const periodEnd = (q) => (q <= 4 ? q * 720 : 2880 + (q - 4) * 300);
// Программа: какие куски записи и в каком порядке показывать
export function program(mode, tl, track, story, replays) {
  const out = [], rp = (e) => { const p = track.plays.find((x) => e.t > x.t0 && e.t <= x.t1 + 0.1); if (!p) return; const sh = p.shots?.find((x) => Math.abs(x.te - e.t) < 0.02), a = (sh?.tr ?? e.t) - (e.k === 'shot' ? 2.3 : 2); out.push({ t0: Math.max(p.t0, a), t1: e.t + (e.blk ? 0.7 : 1.1), rate: 0.5, replay: true, e, n: p.n }); };
  const top = story.ev.filter((e) => e.w >= 2.9 && (e.k === 'shot')).sort((a, b) => b.w - a.w);
  if (mode === 'key') {
    const pick = top.slice(0, 26).concat(story.ev.filter((e) => e.tags.some((x) => x.kind === 'block')).slice(0, 4)), set = [...new Set(pick)].sort((a, b) => a.t - b.t);
    for (const e of set) { const p = track.plays.find((x) => e.t > x.t0 && e.t <= x.t1 + 0.1); if (!p) continue; out.push({ t0: Math.max(p.t0, e.t - 9), t1: e.t + 1.9, rate: 1, e, n: p.n }); if (replays && e.w >= 3.6) rp(e); }
    return out;
  }
  let last = null;
  for (const [n, s] of tl.scenes.entries()) {
    for (const e of s.evs) if (e.k === 'shot' && e.w >= 2.6) last = e;
    const len = s.t1 - s.t0;
    if (s.type !== 'dead' || len < 3.6) { const q = out.at(-1); if (q && !q.replay && Math.abs(q.t1 - s.t0) < 1e-6) q.t1 = s.t1; else out.push({ t0: s.t0, t1: s.t1, rate: 1, n }); continue; }
    const a = s.t0 + (s.why === 'foul' ? 1.7 : 1.3), q = out.at(-1); if (q && !q.replay && Math.abs(q.t1 - s.t0) < 1e-6) q.t1 = a; else out.push({ t0: s.t0, t1: a, rate: 1, n });
    if (s.final) { out.at(-1).t1 = s.t1; continue; } if (replays && last && s.t0 - last.t < 75) { rp(last); last = null; }
    out.push({ t0: s.t1 - 1.5, t1: s.t1, rate: 1, n });
  }
  return out;
}

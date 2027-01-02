// Match Center: просмотр матча внутри карточки. Собирает данные, контроллер, 2D, 3D и управление.
// Живёт в постоянном контейнере: карточка перерисовывает себя рядом и не трогает площадку.
import { esc } from '../format.js';
import { tr, fixed, locale } from '../i18n.js';
import { nba, photo } from '../nba.js';
import { playText, periodName, matchStatus } from '../live.js';
import { drawFlow, court } from '../chart.js';
import { face } from '../views/players.js';
import { buildFeed, diffFeed, statsAt, periodStart, periodLen } from './feed.js';
import { script2d, gameSpan, lastAt } from './script.js';
import { makePlayer } from './player.js';
import { createArena2D, accents } from './arena2d.js';
import { createPause } from './pause.js';
const clamp = (v, a, b) => Math.min(b, Math.max(a, v)), SPEEDS = [0.5, 1, 2, 5, 10], KEY = 'nba-center';
const ICON = { play: '<path d="M8 5.5v13l11-6.5z" fill="currentColor"/>', pause: '<path d="M8.5 6v12M15.5 6v12" stroke-width="3.2"/>', prev: '<path d="M18 6v12l-9-6zM6 6v12"/>', next: '<path d="M6 6v12l9-6zM18 6v12"/>', again: '<path d="M4 12a8 8 0 1 0 2.5-5.8M4 4v4.5h4.5"/>', set: '<path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/>', full: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>' };
const icon = (k) => `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[k]}</svg>`;
const KIND = { dunk: tr('Данк'), oop: tr('Аллей-уп'), tipdunk: tr('Добивание сверху'), ooplay: tr('Аллей-уп из-под кольца'), tip: tr('Добивание'), hook: tr('Крюк'), floater: tr('Флоатер'), reverse: tr('Бросок из-за щита'), layup: tr('Из-под кольца'), stepback: tr('Бросок с отходом'), fade: tr('Бросок с отклонением'), turn: tr('Бросок с разворота'), pullup: tr('Бросок с ведения'), heave: tr('Бросок через площадку') };
export const shotName = (e) => (e.type === 'ft' ? tr`Штрафной ${e.n} из ${e.of}` : ['dunk', 'oop', 'tipdunk'].includes(e.subtype) ? KIND[e.subtype] : e.points === 3 ? tr('Трёхочковый') : KIND[e.subtype] ?? tr('Бросок'));
const metres = (v) => tr`${fixed(v)} м`;
const load = () => { try { return JSON.parse(localStorage.getItem(KEY) ?? '{}') ?? {}; } catch { return {}; } };
const mm = (c) => `${Math.floor(c / 60)}:${String(Math.floor(c % 60)).padStart(2, '0')}`;
const clockOf = (g, q) => { const c = clamp(periodStart(q) + periodLen(q) - g, 0, periodLen(q)); return c >= 60 || c === 0 ? mm(c) : c.toFixed(1); };

export function createCenter(root) {
  const O = { mode: '2d', view: 'auto', cam: 'auto', quality: 'auto', spoil: false, marks: true, fx: true, names: true, facts: false, tab: 'plays', what: 'all', ...load(), mode: '2d', pid: null };
  const save = () => { const { pid, ...o } = O; try { localStorage.setItem(KEY, JSON.stringify(o)); } catch { /* приватный режим: настройки на один раз */ } };
  let m = null, feed = null, stale = false, alive = true, on = false, raf = 0, last = 0, arena2 = null, arena3 = null, engine = null, lib3 = null, rosters = null, rosterFor = '', fail3 = '', col = ['#86b3ff', '#ee7430'], got = 0, side = 1, shotSide = 'all', shotQ = 'all', shotPid = '', listQ = null, frameMs = 0, fps = 60, menu = false, userScroll = 0, lastUi = 0, srcLag = null;
  const S = { shown: null, feedN: 0, card: '', ban: '', score: '', clock: '', phase: '', sideN: '', line: '' };
  root.innerHTML = `<div class="mc" data-mode="2d"><div class="mc-main">
    <div class="mc-top"><div class="mc-seg" role="group" aria-label="${tr('Как показывать')}"><button data-mc="mode:2d">2D</button><button data-mc="mode:3d">3D</button></div><div class="mc-seg" role="group" aria-label="${tr('Что показывать')}"><button data-mc="show:full">${tr('Полный матч')}</button><button data-mc="show:key">${tr('Главное')}</button></div><button class="mc-live" data-mc="live"><i></i>LIVE</button></div>
    <div class="mc-stage"><canvas class="mc-flat" role="img" aria-label="${tr('Площадка: броски и события матча')}"></canvas><div class="mc-deep" hidden></div>
      <div class="mc-bug"><span class="t"></span><b class="num s0">0</b><span class="c"><b class="num"></b><small></small></span><b class="num s1">0</b><span class="t"></span></div>
      <div class="mc-pause" hidden></div><div class="mc-state" role="status"></div><div class="mc-real" hidden></div><div class="mc-banner" role="status" aria-live="polite"></div><div class="mc-over" hidden></div><div class="mc-menu" hidden></div></div>
    <div class="mc-info"><div class="mc-card"></div><p class="mc-note"></p></div>
    <div class="mc-line" role="slider" tabindex="0" aria-label="${tr('Время матча')}" aria-valuemin="0"><svg preserveAspectRatio="none" viewBox="0 0 1000 60" aria-hidden="true"></svg><div class="mc-marks"></div><i class="mc-edge" hidden></i><i class="mc-head"></i><span class="mc-tip" hidden></span></div>
    <div class="mc-ctl"><button data-mc="prev" aria-label="${tr('Предыдущий эпизод')}" title="${tr('Предыдущий эпизод')}">${icon('prev')}</button><button data-mc="play" class="big"></button><button data-mc="next" aria-label="${tr('Следующий эпизод')}" title="${tr('Следующий эпизод')}">${icon('next')}</button><button data-mc="again" class="txt">${icon('again')}<span></span></button><span class="gap"></span><button data-mc="speed" class="txt num" aria-label="${tr('Скорость')}" title="${tr('Скорость')}"></button><button data-mc="menu" aria-expanded="false" aria-label="${tr('Настройки показа')}" title="${tr('Настройки показа')}">${icon('set')}</button><button data-mc="full" aria-label="${tr('Во весь экран')}" title="${tr('Во весь экран')}">${icon('full')}</button></div></div>
    <aside class="mc-side" aria-label="${tr('Подробности матча')}"><div class="mc-tabs" role="group" aria-label="${tr('Подробности матча')}">${[['plays', tr('События')], ['stats', tr('Игроки')], ['charts', tr('Графики')], ['shots', tr('Броски')]].map(([k, n]) => `<button data-mc="tab:${k}">${n}</button>`).join('')}</div><div class="mc-body"></div></aside></div>`;
  const box = root.firstElementChild, $ = (s) => box.querySelector(s), stage = $('.mc-stage'), flat = $('.mc-flat'), deep = $('.mc-deep'), body = $('.mc-body'), line = $('.mc-line'), rest = createPause($('.mc-pause'));
  const calm = () => document.documentElement.classList.contains('calm') || matchMedia('(prefers-reduced-motion: reduce)').matches, phone = () => Math.min(innerWidth, innerHeight) < 560;
  const html = (el, s) => { if (el.mcHtml !== s) { el.mcHtml = s; el.innerHTML = s; } }, text = (el, s) => { if (el.textContent !== s) el.textContent = s; };
  const P = makePlayer({ need: (q, ahead) => { if (P.mode === '3d') ask(q, !ahead); }, cut: (why) => { arena2?.cut(); if (why === 'replay') arena3?.again(); if (P.mode === '3d' && why !== 'seek') wipe(); } });
  P.mode = O.mode === '3d' ? '3d' : '2d';
  const wipe = () => { if (!O.fx || calm()) return; stage.classList.remove('cut'); void stage.offsetWidth; stage.classList.add('cut'); };
  const nm = (id) => feed.players.get(id)?.name ?? '', side2 = (s) => feed.teams[s], limit = () => (O.spoil ? P.shown() : feed.events.length - 1);

  /* ---------- данные ---------- */
  function update(match, lost = false) {
    m = match; stale = lost; if (!m?.raw || !alive) return; if (lost && feed) return;
    const next = buildFeed(m.raw, playText), d = diffFeed(feed, next), over = feed && feed.final !== next.final, started = !feed; if (feed && !d.added.length && !d.changed.length && !d.removed.length && !over) { feed.state = next.state; feed.teams.forEach((t, i) => { t.score = next.teams[i].score; }); return; }
    const old = feed; feed = next; got = Date.now(); if (old && m.state === 'in') { const l = d.added.map((id) => (got - (next.index.get(id).wallTime ?? NaN)) / 1000).filter((v) => v > 0 && v < 240); if (l.length) { srcLag = srcLag === null ? Math.min(...l) : srcLag + (Math.min(...l) - srcLag) * 0.25; P.setSource(srcLag, (engine?.stats.last ?? 2000) / 1000); } } S.feedN++; if (!old || old.players.size !== next.players.size) { col = accents(feed.teams); box.style.setProperty('--h', col[0]); box.style.setProperty('--a', col[1]); const t = box.querySelectorAll('.mc-bug .t'); feed.teams.forEach((x, i) => html(t[i], `${x.logo ? `<img src="${esc(x.logo)}" alt="" width="30" height="30">` : ''}<span>${esc(x.abbr)}</span>`)); arena2?.setFeed(feed); } else if (arena2) arena2.setFeed(feed);
    P.feed = feed; const hit = over ? [...new Set([...d.periods, feed.periods.at(-1)])] : d.periods; for (const q of hit) if (feed.periods.includes(q)) { P.setScript(script2d(feed, q)); if (P.scriptOf('3d', q) || engine?.has(q) || P.mode === '3d' && q === P.q) ask(q, q === P.q); }
    P.setFeed(feed); if (started) frameOnce();
  }
  async function ask(q, first) { // 3D четверть: библиотека, составы и расчёт только когда попросили
    if (!alive || fail3) return; if (!await open3()) return; if (!feed.events.some((e) => e.period === q)) return;
    engine.ask(q, m.raw, rosters, !feed.final && q === feed.periods.at(-1), first);
  }
  let opening = null;
  function open3() { return (opening ??= (async () => {
    try {
      const [lib, eng, s3] = await Promise.all([import('./arena3d.js'), import('./engine3d.js'), import('./script3d.js')]); if (!lib.webgl()) throw new Error('webgl');
      const key = feed.teams.map((t) => t.id).join(); if (rosterFor !== key) { const r = await Promise.all(feed.teams.map((t) => nba.roster(t.id).catch(() => ({ players: [] })))); rosterFor = key; rosters = r.map((x) => ({ athletes: x.players.map((p) => ({ id: p.id, height: p.cm ? p.cm / 2.54 : undefined, weight: p.kg ? p.kg / 0.4536 : undefined, position: { abbreviation: p.pos } })) })); }
      if (!alive) return false; lib3 = lib; engine = eng.createEngine({ done: (seg) => { if (!alive) return; errs = 0; P.setScript(s3.script3d(seg, feed)); }, fail: (q, why) => { console.warn('3D', q, why); if (++errs >= 3) { if (!P.scriptOf('3d', P.q)) broken('calc'); } else ask(q, true); } }); return true;
    } catch (e) { console.warn('3D', e); broken(e.message === 'webgl' ? 'webgl' : 'load'); return false; }
  })()); }
  let errs = 0; function broken(why) { if (!alive) return; fail3 = why; errs = 0; close3(); opening = null; if (P.mode === '3d') setMode('2d'); toast(why === 'webgl' ? tr('Этот браузер не показывает 3D. Включили 2D.') : why === 'lost' ? tr('Видеокарта остановила 3D. Включили 2D, 3D можно открыть ещё раз.') : tr('3D сейчас не получается. Включили 2D, 3D можно попробовать ещё раз.')); if (why !== 'webgl') fail3 = ''; }
  function close3() { arena3?.dispose(); arena3 = null; engine?.stop(); engine = null; opening = null; P.drop('3d'); }
  let toastT = 0; const toast = (s) => { S.ban = 'toast'; toastT = performance.now() + 5200; const b = $('.mc-banner'); b.style.setProperty('--c', 'var(--accent)'); html(b, `<b class="soft">${esc(s)}</b>`); b.className = 'mc-banner in'; };
  function setMode(k) { if (k === '3d' && fail3 === 'webgl') return toast(tr('Этот браузер не показывает 3D. Включили 2D.')); O.mode = k; save(); P.setMode(k); layout(); sync(); }

  /* ---------- размеры и цикл ---------- */
  function layout() { if (!on) return; const w = stage.clientWidth, h = stage.clientHeight; if (!w || !h) return; const flatOn = P.mode === '2d' || !arena3; flat.hidden = false; flat.style.visibility = flatOn ? '' : 'hidden'; deep.hidden = P.mode !== '3d'; if (!arena2) { arena2 = createArena2D(flat, { photo, calm }); arena2.resize(w, h); if (feed) arena2.setFeed(feed); } else arena2.resize(w, h); arena3?.resize(w, h); }
  const ro = new ResizeObserver(() => { layout(); if (on) draw(0); S.line = ''; }); ro.observe(stage);
  function resume() { if (on || !alive) return; on = true; last = 0; layout(); S.shown = null; S.sideN = ''; raf = requestAnimationFrame(loop); }
  function pause() { on = false; cancelAnimationFrame(raf); raf = 0; if (document.fullscreenElement === box) document.exitFullscreen?.(); box.classList.remove('wide'); }
  function loop(ts) { if (!on) return; raf = requestAnimationFrame(loop); const dt = last ? Math.min(0.1, (ts - last) / 1000) : 0.016; if (last) fps += (1000 / Math.max(1, ts - last) - fps) * 0.05; last = ts; if (!feed?.periods.length) { empty(); return; } const a = performance.now(); P.tick(dt); draw(dt, ts / 1000); ui(ts); frameMs += (performance.now() - a - frameMs) * 0.05; if (P.mode === '3d') arena3?.pace(dt); }
  const frameOnce = () => { if (on) { layout(); ui(performance.now(), true); } };
  function draw(dt, now = performance.now() / 1000) {
    if (!feed) return; const s = P.script();
    if (P.mode === '3d') {
      if (!s?.seg) return; if (!arena3) { try { arena3 = lib3.createArena3D(deep, { game: s.seg.game, colors: col, phone: phone(), quality: O.quality, onLost: () => broken('lost'), onSlow: () => { toast(tr('3D идёт тяжело. В 2D будет плавнее.')); } }); } catch (e) { console.warn('3D', e); return broken('webgl'); } arena3.setCam(O.cam, O.pid); layout(); }
      arena3.use(s.seg); const l = P.loop, c = l ? { replay: true, user: true, e: s.seg.story.ev.find((e) => e.id === l.id) } : P.live ? null : P.clip; let t = P.t; if (s.wait && t > s.T - 8) t = s.T - 8 + 6 * (0.5 - 0.5 * Math.cos(now * 0.5)); arena3.draw({ t, now, clip: c, facts: O.facts, fx: O.fx, names: O.names }); return;
    }
    const k = P.shown(); arena2?.draw({ script: s, t: P.t, now, dt, view: O.view, fx: O.fx, idle: P.phase === 'wait', upto: k, marks: O.marks ? shotsFor(k) : null });
  }
  let shotCache = ['', []]; function shotsFor(k) { const key = [S.feedN, shotSide, shotQ, shotPid].join(); if (shotCache[0] !== key) shotCache = [key, feed.events.filter((e) => e.type === 'shot' && e.coordinates && (shotSide === 'all' || e.side === Number(shotSide)) && (shotQ === 'all' || e.period === Number(shotQ)) && (!shotPid || e.shooter === shotPid))]; void k; return shotCache[1]; }

  /* ---------- табло, состояние, карточки ---------- */
  function empty() { const o = $('.mc-over'); o.hidden = false; html(o, `<p>${m?.state === 'post' ? tr('ESPN не прислал записи этого матча.') : tr('Матч вот-вот начнётся. Ждём первые события от ESPN.')}</p>`); text($('.mc-note'), ''); sync(); }
  function ui(ts, force) {
    const e = P.event(), k = P.shown(), x = k >= 0 ? feed.events[k] : null, q = P.q ?? 1, s = P.script(), g = s ? P.game() : 0, score = x ? [x.homeScore, x.awayScore] : [0, 0];
    const sk = score.join(':'); if (S.score !== sk) { const was = S.score; S.score = sk; [0, 1].forEach((i) => { const n = $(`.s${i}`), up = Number(n.textContent) < score[i]; text(n, String(score[i])); if (up && was && !calm()) { n.classList.remove('hit'); void n.offsetWidth; n.classList.add('hit'); } }); }
    if (s) { text($('.mc-bug .c b'), clockOf(g, q)); text($('.mc-bug .c small'), periodName(q)); }
    if (force || ts - lastUi > 250 || S.phase !== P.phase + P.live + P.mode) { lastUi = ts; S.phase = P.phase + P.live + P.mode; state(x); sync(); }
    // заставка паузы: только в прямом показе. 3D отстаёт от жизни на P.target секунд, и отсчёт отстаёт вместе с ним
    const halt = P.live && m?.state === 'in' && !P.loop && P.phase !== 'load' && s; S.rest = halt ? rest.draw(feed, k, P.mode === '3d' ? P.target : 0) : (rest.hide(), false); stage.classList.toggle('rest', S.rest);
    const since = e && s ? P.t - s.ev[lastAt(s, P.t)].t : 99; card(e, since); banner(e, since, ts);
    drawLine(g); if (S.shown !== k || S.sideN !== S.feedN || force) { S.shown = k; S.sideN = S.feedN; sidePart(); }
  }
  function state(x) {
    const el = $('.mc-state'), live = P.canLive(), d = P.delay(); let cls = '', t = '';
    if (stale) [cls, t] = ['warn', tr('Нет связи с ESPN. Показываем последнее, продолжим сами.')]; else if (P.replaying()) [cls, t] = ['rep', tr('Повтор')]; else if (P.phase === 'load') t = tr('Готовим четверть…');
    else if (P.phase === 'wait' && live && P.idle < 9) [cls, t] = ['live', 'LIVE'];
    else if (P.phase === 'wait' && live) [cls, t] = ['wait', m.name === 'STATUS_HALFTIME' ? tr('Большой перерыв') : m.name === 'STATUS_END_PERIOD' || feed.events.at(-1)?.type === 'end' || x?.type === 'end' ? tr('Перерыв между четвертями') : feed.events.at(-1)?.type === 'timeout' ? tr('Тайм-аут. Ждём продолжения') : tr('Ждём следующее событие')];
    else if (P.live) [cls, t] = ['live', d === null || S.rest ? 'LIVE' : `LIVE · ${tr`задержка ${Math.round(d)} с`}`]; else if (live) t = tr('Запись. Матч ещё идёт'); else t = tr('Запись матча');
    el.className = `mc-state ${cls}`; text(el, t); const r = $('.mc-real'), show = live && !O.spoil && x; r.hidden = !show; if (show) html(r, `<small>${tr('Сейчас')}</small><b class="num">${m.home.score}:${m.away.score}</b><span>${esc(matchStatus(m))}</span>`);
    const o = $('.mc-over'), busy = P.phase === 'load' && P.mode === '3d'; o.hidden = !busy; if (busy) html(o, `<i class="mc-spin"></i><p>${tr('Расставляем игроков. Это займёт несколько секунд.')}</p><button class="chip" data-mc="mode:2d">${tr('Пока смотреть в 2D')}</button>`);
    text($('.mc-note'), P.mode === '3d' ? tr('Реконструкция по событиям ESPN. Перемещения игроков смоделированы.') : tr('Точки бросков от ESPN. Пунктиром показано условное место.'));
  }
  const line3 = (v) => (v ? [tr`${v.pts} очк`, v.reb ? tr`${v.reb} подб` : '', v.ast ? tr`${v.ast} пер` : '', v.blk ? tr`${v.blk} блок` : '', v.stl ? tr`${v.stl} перехв` : ''].filter(Boolean).join(' · ') : '');
  function card(e, since) { // результат появляется только после анимации: событие «случилось», когда t дошло до него
    // остаётся до следующего события с игроком, чтобы место не пустовало; старое приглушено
    const fit = (x) => ['shot', 'ft', 'reb', 'to', 'foul', 'sub'].includes(x.type) && x.playerIds.length > 0; if (e && !fit(e)) { e = feed.events.findLast((x) => x.i < e.i && x.period === e.period && fit(x)); since = 99; }
    const good = Boolean(e), old = since > (P.mode === '3d' ? 7 : 4), key = good ? e.eventId + S.feedN : ''; $('.mc-card').classList.toggle('old', old); if (key === S.card) return; S.card = key; const el = $('.mc-card'); if (!good) { el.classList.remove('in'); return; }
    const id = e.blocker ?? e.stealer ?? (e.type === 'shot' ? e.shooter : null) ?? e.playerIds[0], p = feed.players.get(id); if (!p) { el.classList.remove('in'); return; } const t = side2(p.side), v = e.snap.get(id); let top, sub = '';
    if (e.blocked) { top = tr('Блок-шот'); sub = e.shooter ? tr`накрыл: ${esc(nm(e.shooter))}` : ''; } else if (e.type === 'shot') { top = e.made ? (e.points === 3 ? tr('+3 очка') : tr('+2 очка')) : tr('Мимо'); sub = [shotName(e), e.distance > 1.5 ? metres(e.distance) : '', e.assist ? tr`пас: ${esc(nm(e.assist))}` : '', e.coordinates ? '' : tr('точки броска у ESPN нет')].filter(Boolean).join(' · '); }
    else if (e.type === 'ft') { top = e.made ? tr('+1 очко') : tr('Мимо'); sub = shotName(e); } else if (e.type === 'reb') { top = tr('Подбор'); sub = e.subtype === 'off' ? tr('в атаке') : tr('в защите'); } else if (e.type === 'to') { top = e.stealer ? tr('Перехват') : tr('Потеря'); sub = e.stealer ? tr`потерял: ${esc(nm(e.playerIds[0]))}` : ''; } else if (e.type === 'foul') { top = tr('Фол'); sub = v ? tr`всего: ${v.pf}` : ''; } else { top = tr('Замена'); sub = e.playerIds[1] ? tr`вместо: ${esc(nm(e.playerIds[1]))}` : ''; }
    el.style.setProperty('--c', col[p.side]); el.className = `mc-card in${e.made ? ' made' : ''}${old ? ' old' : ''}`; el.innerHTML = `${face(p, 72)}<div><small>${esc(t.abbr)}${p.num ? ` · №${esc(p.num)}` : ''}</small><b>${esc(p.name)}</b><span>${sub}</span><span class="st">${line3(v)}</span></div><strong>${top}</strong>`;
  }
  const TAG = { winner: () => tr('Победный бросок'), mile: (t) => tr`${t.n} очков в матче`, run: (t) => tr`Рывок ${t.n}:0`, lead: () => tr('Выходят вперёд'), hot: (t) => tr`Попаданий подряд: ${t.n}`, tie: () => tr('Счёт равный'), clutch: () => tr('Концовка!') }, ORDER = Object.keys(TAG);
  function banner(e, since, now) {
    if (S.ban === 'toast') { if (now < toastT) return; S.ban = ''; $('.mc-banner').className = 'mc-banner'; } let t = null, c = null, sub = '';
    if (S.rest) e = null;
    if (e && since < (P.mode === '3d' ? 3.8 : 2.4) && !P.replaying()) {
      const sc = `${e.homeScore}:${e.awayScore}`; if (e.type === 'end') [t, sub] = [e.description, sc]; else if (e.type === 'over') [t, sub] = [tr('Конец матча'), sc]; else if (e.type === 'timeout') [t, sub] = [tr('Тайм-аут'), e.side >= 0 ? side2(e.side).name : '']; else if (e.type === 'review') t = e.description; else if (e.type === 'jump' && e.period > 4) t = periodName(e.period); else if (e.type === 'foul' && e.subtype !== 'personal' && e.subtype !== 'shooting' || e.type === 'misc') t = e.description;
      else if (O.fx && since > 0.15) { const g = [...e.tags].filter((x) => TAG[x.kind] && !(x.kind === 'winner' && O.spoil)).sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind))[0]; if (g) { t = TAG[g.kind](g); const who = g.who ? feed.players.get(g.who) : null; c = col[who?.side ?? g.side]; sub = who ? who.name : g.kind === 'tie' ? sc : `${side2(g.side).name} · ${sc}`; } } if (t && !c && e.side >= 0) c = col[e.side];
    }
    const key = t ? e.eventId + t : ''; if (key === S.ban) return; S.ban = key; const b = $('.mc-banner'); if (!t) { b.className = 'mc-banner'; return; } b.style.setProperty('--c', c ?? 'var(--accent)'); html(b, `<b>${esc(t)}</b>${sub ? `<span>${esc(sub)}</span>` : ''}`); b.className = 'mc-banner in';
  }
  /* ---------- шкала: одна на весь матч, в игровом времени ---------- */
  function drawLine(g) {
    const span = gameSpan(feed), up = limit(), key = [S.feedN, O.spoil ? up : 'all', span].join(); $('.mc-head').style.left = `${(g / span) * 100}%`; const known = feed.events.at(-1)?.gameTime ?? 0, ed = $('.mc-edge'); ed.hidden = feed.final; ed.style.left = `${(known / span) * 100}%`;
    const sec = Math.round(g); if (line.ariaNow !== sec) { line.ariaNow = sec; line.setAttribute('aria-valuenow', sec); line.setAttribute('aria-valuemax', span); line.setAttribute('aria-valuetext', `${periodName(P.q ?? 1)}, ${clockOf(g, P.q ?? 1)}`); } if (S.line === key) return; S.line = key;
    const l = feed.events.slice(0, up + 1), mx = Math.max(8, ...l.map((e) => Math.abs(e.homeScore - e.awayScore))), X = (v) => ((v / span) * 1000).toFixed(1); let d = 'M0,30', end = 0; for (const e of l) { d += `H${X(e.gameTime)}V${(30 - ((e.homeScore - e.awayScore) / mx) * 26).toFixed(1)}`; end = e.gameTime; } d += `H${X(end)}V30Z`; let qs = ''; const n = Math.max(4, feed.period, ...feed.periods); for (let q = 2; q <= n; q++) qs += `<path d="M${X(periodStart(q))},0V60" class="q"/>`;
    $('.mc-line svg').innerHTML = `<defs><clipPath id="mcu"><rect width="1000" height="30"/></clipPath><clipPath id="mcd"><rect y="30" width="1000" height="30"/></clipPath></defs><path d="${d}" fill="${col[0]}" clip-path="url(#mcu)"/><path d="${d}" fill="${col[1]}" clip-path="url(#mcd)"/><path d="M0,30H1000" class="z"/>${qs}`;
    const pick = l.filter((e) => e.key || e.tags.some((t) => ['lead', 'winner', 'block', 'dunk'].includes(t.kind))).sort((a, b) => b.weight - a.weight).slice(0, phone() ? 12 : 26); $('.mc-marks').innerHTML = pick.map((e) => `<button tabindex="-1" data-go="${esc(e.eventId)}" class="${e.tags.some((t) => t.kind === 'lead' || t.kind === 'winner') ? 'lead' : ''}" style="left:${(e.gameTime / span) * 100}%;--c:${col[e.blocked ? 1 - e.side : e.side] ?? '#fff'}" title="${esc(`${e.clock} · ${e.description}`)}" aria-hidden="true"></button>`).join('') + Array.from({ length: n }, (_, i) => `<span style="left:${((periodStart(i + 1) + periodLen(i + 1) / 2) / span) * 100}%">${i < 4 ? i + 1 : n > 5 ? tr`ОТ${i - 3}` : tr('ОТ')}</span>`).join('');
  }
  let drag = false; const gx = (e) => { const r = line.getBoundingClientRect(); return clamp((e.clientX - r.left) / r.width, 0, 1) * gameSpan(feed); };
  const seekTo = (g) => { const k = feed.events.at(-1)?.gameTime ?? 0; if (P.canLive() && g >= k - 1) P.goLive(); else P.seekGame(Math.min(g, k)); };
  line.addEventListener('pointerdown', (e) => { if (!feed?.periods.length || e.target.closest('[data-go]')) return; drag = true; line.setPointerCapture(e.pointerId); seekTo(gx(e)); });
  line.addEventListener('pointermove', (e) => { if (!feed?.periods.length) return; const g = gx(e), tip = $('.mc-tip'), q = [...Array(Math.max(4, ...feed.periods))].findLastIndex((_, i) => g >= periodStart(i + 1)) + 1, x = feed.events.findLast((y) => y.gameTime <= g), hide = O.spoil && x && x.i > P.shown(); tip.hidden = false; text(tip, `${periodName(q)}, ${clockOf(g, q)}${x && !hide ? ` · ${x.homeScore}:${x.awayScore}` : ''}`); tip.style.left = `${clamp((g / gameSpan(feed)) * 100, 9, 91)}%`; if (drag && P.mode === '2d') seekTo(g); });
  line.addEventListener('pointerup', (e) => { if (drag && P.mode === '3d') seekTo(gx(e)); drag = false; }); line.addEventListener('pointercancel', () => { drag = false; }); line.addEventListener('pointerleave', () => { $('.mc-tip').hidden = true; });

  /* ---------- боковая часть ---------- */
  const seg = (key, now, items, label) => `<div class="mc-seg small" role="group" aria-label="${label}">${items.map(([k, n]) => `<button data-mc="${key}:${k}" aria-pressed="${String(now) === String(k)}">${n}</button>`).join('')}</div>`;
  function sidePart() {
    if (!feed) return; const k = P.shown(), up = limit(), none = (t) => `<p class="note">${t}</p>`;
    if (O.tab === 'plays') {
      const qs = feed.periods.filter((q) => !O.spoil || q <= (P.q ?? 1)), q = qs.includes(listQ) ? listQ : P.q, l = feed.events.filter((e) => e.period === q && e.i <= up && (O.what === 'all' || e.made)).reverse(), sig = `${S.feedN}|${q}|${O.what}|${O.spoil ? up : ''}|${qs.length}`;
      if (body.sig !== sig) { const y = body.querySelector('ol')?.scrollTop ?? 0; body.sig = sig; body.mcHtml = null; body.innerHTML = `<div class="mc-filters">${seg('listq', q, qs.map((n) => [n, n <= 4 ? tr`${n}-я` : n > 5 ? tr`ОТ${n - 4}` : tr('ОТ')]), tr('Четверть'))}${seg('what', O.what, [['all', tr('Все события')], ['score', tr('Только очки')]], tr('Какие события'))}</div>${l.length ? `<ol class="mc-plays">${l.map((e) => `<li data-i="${e.i}"><button data-go="${esc(e.eventId)}" title="${tr('Показать эпизод')}"><span class="num">${esc(e.clock)}</span><i style="background:${col[e.side] ?? 'var(--edge)'}"></i><span>${esc(e.description)}</span>${e.made ? `<b class="num">${e.homeScore}:${e.awayScore}</b>` : ''}</button></li>`).join('')}</ol>` : none(tr('Здесь пока пусто.'))}`; const o = body.querySelector('ol'); if (o) o.scrollTop = y; }
      const ol = body.querySelector('ol'); let cur = null; for (const li of ol?.children ?? []) { const i = Number(li.dataset.i); li.className = i === k ? 'now' : i > k ? 'later' : ''; if (i <= k && !cur) cur = li; } if (cur && performance.now() - userScroll > 6000) { const to = cur.offsetTop - ol.offsetTop - ol.clientHeight * 0.35; if (Math.abs(ol.scrollTop - to) > 30) ol.scrollTo({ top: to, behavior: calm() ? 'auto' : 'smooth' }); }
    } else if (O.tab === 'stats') {
      body.sig = ''; const st = statsAt(feed, k), five = P.mode === '3d' && arena3 ? new Set(arena3.five(P.t)) : null, l = [...feed.players.values()].filter((p) => p.side === side && st.has(p.id)).sort((a, b) => st.get(b.id).pts - st.get(a.id).pts);
      html(body, `<div class="mc-filters">${seg('side', side, [[0, esc(feed.teams[0].name)], [1, esc(feed.teams[1].name)]], tr('Команда'))}</div>${l.length ? `<div class="scroll box"><table><thead><tr><th>${tr('Игрок')}</th>${[tr('Очки'), tr('Подб'), tr('Пер'), tr('С игры'), tr('3-очк'), tr('Фолы')].map((c) => `<th>${c}</th>`).join('')}</tr></thead><tbody>${l.map((p) => { const v = st.get(p.id); return `<tr><th scope="row"${five?.has(p.id) ? ' class="on"' : ''}>${esc(p.short)}</th><td class="pts">${v.pts}</td><td>${v.reb}</td><td>${v.ast}</td><td>${v.fgm}-${v.fga}</td><td>${v.tpm}-${v.tpa}</td><td>${v.pf}</td></tr>`; }).join('')}</tbody></table></div>` : none(tr('Здесь пока пусто.'))}${none(tr('Статистика к показанному моменту, сложена по событиям ESPN.'))}`);
    } else if (O.tab === 'charts') {
      body.sig = ''; const view = { ...m, plays: m.plays.slice(0, up + 1) }; if (view.plays.length < 2) return html(body, none(tr('Здесь пока пусто.'))); html(body, `<h3>${tr('Кто вёл в счёте и на сколько')}</h3><div class="chart" data-c="lead"></div>${view.plays.some((p) => p.wp !== null) ? `<h3>${tr('Вероятность победы, %')}</h3><div class="chart" data-c="wp"></div><p class="note">${tr('Оценка ESPN. Кэфы на сайте считаются отдельно.')}</p>` : ''}<p class="note">${tr('Нажми на график, чтобы перейти к этому моменту.')}</p>`);
      const o = { at: P.game(), pick: (p) => P.seekEvent(p.id) }, a = body.querySelector('[data-c=lead]'), b = body.querySelector('[data-c=wp]'); if (a) drawFlow(a, view, (p) => p.home - p.away, 'lead', o); if (b) drawFlow(b, view, (p) => (p.wp === null ? null : p.wp * 100 - 50), 'wp', o);
    } else {
      body.sig = ''; const one = shotSide === 'all' ? 0 : Number(shotSide), all = shotsFor(k).filter((e) => e.i <= k), l = all.filter((e) => e.side === one), who = [...new Set(feed.events.filter((e) => e.type === 'shot' && e.side === one && e.i <= k && e.shooter).map((e) => e.shooter))].sort((a, b) => nm(a).localeCompare(nm(b)));
      const mk = (e) => ({ scored: e.made, text: `${e.clock} · ${e.description}`, id: e.eventId, shot: { x: e.coordinates.x, y: e.coordinates.y } });
      html(body, `<div class="mc-filters">${seg('shots', shotSide, [['all', tr('Обе')], [0, esc(feed.teams[0].abbr)], [1, esc(feed.teams[1].abbr)]], tr('Чьи броски'))}${seg('shotq', shotQ, [['all', tr('Весь матч')], ...feed.periods.filter((q) => q <= (P.q ?? 1)).map((n) => [n, n <= 4 ? tr`${n}-я` : tr('ОТ')])], tr('Четверть'))}</div>${(shotSide === 'all' ? [0, 1] : [one]).map((i) => { const z = all.filter((e) => e.side === i); return `<h3>${esc(feed.teams[i].name)} · ${tr`${z.filter((e) => e.made).length} из ${z.length}`}</h3><div class="chart">${court(z.map(mk), i ? 'away' : 'home', { active: feed.events[k]?.eventId, color: col[i] })}</div>`; }).join('')}${shotSide !== 'all' ? `<select class="mc-who" aria-label="${tr('Игрок')}"><option value="">${tr('Все игроки')}</option>${who.map((id) => `<option value="${esc(id)}"${id === shotPid ? ' selected' : ''}>${esc(nm(id))}</option>`).join('')}</select>` : ''}${none(tr('Показаны броски до этого момента. Нажми на бросок, чтобы увидеть его.'))}`); void l;
    }
  }
  const sideNow = () => { body.sig = ''; body.mcHtml = null; sidePart(); };
  body.addEventListener('wheel', () => { userScroll = performance.now(); }, { passive: true }); body.addEventListener('touchmove', () => { userScroll = performance.now(); }, { passive: true });

  /* ---------- управление ---------- */
  function sync() {
    box.dataset.mode = P.mode; box.classList.toggle('over', Boolean(feed?.final)); const press = (k, v) => { for (const b of box.querySelectorAll(`[data-mc^="${k}:"]`)) b.setAttribute('aria-pressed', b.dataset.mc === `${k}:${v}`); }; press('mode', P.mode); press('show', P.show); press('tab', O.tab);
    const p = $('[data-mc=play]'), run = P.playing && P.phase !== 'end'; html(p, icon(run ? 'pause' : 'play')); p.setAttribute('aria-label', run ? tr('Пауза') : tr('Смотреть')); p.title = run ? tr('Пауза') : tr('Смотреть'); const a = $('[data-mc=again]'); a.setAttribute('aria-pressed', Boolean(P.loop)); text(a.querySelector('span'), P.loop ? tr('Вернуться') : tr('Повтор')); text($('[data-mc=speed]'), `${P.speed.toLocaleString(locale)}×`);
    const l = $('.mc-live'); l.hidden = !P.canLive(); l.setAttribute('aria-pressed', P.live); l.title = P.live ? tr('Идёт за матчем') : tr('Вернуться к прямому показу'); $('[data-mc=menu]').setAttribute('aria-expanded', menu);
  }
  function drawMenu() {
    const el = $('.mc-menu'); el.hidden = !menu; if (!menu) return; const tg = (k, n) => `<button role="switch" data-mc="set:${k}" aria-checked="${Boolean(O[k])}"><span>${n}</span><i></i></button>`, grp = (t, k, l) => `<h4>${t}</h4>${seg(k, O[k], l, t)}`;
    html(el, `${tg('spoil', tr('Без спойлеров'))}${P.mode === '2d' ? grp(tr('Площадка'), 'view', [['auto', tr('Авто')], ['half', tr('Половина')], ['full', tr('Вся')]]) + tg('marks', tr('Следы бросков')) : grp(tr('Камера'), 'cam', [['auto', tr('Режиссёр')], ['tv', tr('Трансляция')], ['low', tr('У площадки')], ['rim', tr('За щитом')], ['top', tr('Сверху')], ['player', tr('За игроком')], ['free', tr('Свободная')]]) + (O.cam === 'player' ? `<select class="mc-pid" aria-label="${tr('За кем следить')}">${(arena3?.five(P.t) ?? []).map((id) => `<option value="${esc(id)}"${id === O.pid ? ' selected' : ''}>${esc(nm(id))}</option>`).join('')}</select>` : '') + grp(tr('Качество'), 'quality', [['auto', tr('Авто')], ['high', tr('Высокое')], ['medium', tr('Среднее')], ['low', tr('Экономное')]]) + tg('names', tr('Имена над игроками')) + tg('facts', tr('Точки бросков ESPN'))}${tg('fx', tr('Эффекты'))}`);
  }
  function full() { const isOn = document.fullscreenElement === box || box.classList.contains('wide'); if (isOn) { if (document.fullscreenElement) document.exitFullscreen(); box.classList.remove('wide'); } else if (box.requestFullscreen) box.requestFullscreen().then(() => box.classList.add('wide')).catch(() => box.classList.add('wide')); else box.classList.add('wide'); }
  const fsOff = () => { if (!document.fullscreenElement) box.classList.remove('wide'); }; document.addEventListener('fullscreenchange', fsOff);
  function act(k, v) {
    if (!feed?.periods.length && !['full', 'menu', 'mode'].includes(k)) return;
    if (k === 'play') P.toggle(); else if (k === 'prev') P.step(-1); else if (k === 'next') P.step(1); else if (k === 'again') P.replay(); else if (k === 'live') P.goLive(); else if (k === 'pause') rest.toggle(); else if (k === 'speed') P.setSpeed(SPEEDS[(SPEEDS.indexOf(P.speed) + 1) % SPEEDS.length]); else if (k === 'full') full();
    else if (k === 'mode') setMode(v); else if (k === 'show') P.setShow(v); else if (k === 'menu') menu = !menu; else if (k === 'tab') { O.tab = v; save(); sideNow(); } else if (k === 'listq') { listQ = Number(v) === P.q ? null : Number(v); sideNow(); } else if (k === 'what') { O.what = v; save(); sideNow(); } else if (k === 'side') { side = Number(v); sideNow(); } else if (k === 'shots') { shotSide = v; shotPid = ''; sideNow(); } else if (k === 'shotq') { shotQ = v; sideNow(); }
    else if (k === 'set') { O[v] = !O[v]; save(); S.line = ''; if (v === 'spoil') { listQ = null; sideNow(); onSpoil?.(O.spoil); } } else if (k === 'view') { O.view = v; save(); arena2?.cut(); } else if (k === 'cam') { O.cam = v; save(); arena3?.setCam(v, O.pid); } else if (k === 'quality') { O.quality = v; save(); arena3?.setQuality(v); }
    sync(); drawMenu(); if (!P.playing) draw(0);
  }
  let onSpoil = null;
  box.addEventListener('click', (e) => { const go = e.target.closest('[data-go]'); if (go) { userScroll = 0; P.seekEvent(go.dataset.go); sync(); return; } const mark = e.target.closest('[data-ev]'); if (mark) { P.seekEvent(mark.dataset.ev); sync(); return; } const b = e.target.closest('[data-mc]'); if (b) { const [k, v] = b.dataset.mc.split(':'); act(k, v); return; } if (menu && !e.target.closest('.mc-menu')) { menu = false; drawMenu(); sync(); return; } if (e.target === flat && P.mode === '2d') { const r = flat.getBoundingClientRect(), id = arena2.pick(e.clientX - r.left, e.clientY - r.top); if (id) { P.seekEvent(id); sync(); } } });
  flat.addEventListener('pointermove', (e) => { if (P.mode !== '2d' || e.pointerType === 'touch') return; const r = flat.getBoundingClientRect(); flat.style.cursor = arena2.pick(e.clientX - r.left, e.clientY - r.top) ? 'pointer' : ''; });
  box.addEventListener('change', (e) => { if (e.target.matches('.mc-who')) { shotPid = e.target.value; sideNow(); } if (e.target.matches('.mc-pid')) { O.pid = e.target.value; arena3?.setCam('player', O.pid); } });
  box.addEventListener('error', (e) => { if (e.target.tagName === 'IMG') e.target.remove(); }, true);
  const keys = (e) => { if (!on || e.ctrlKey || e.metaKey || e.altKey || e.target.closest?.('input, select, textarea')) return; const onBtn = e.target.closest?.('button'); if (e.code === 'Space' && !onBtn) act('play'); else if (e.key === 'ArrowLeft') act('prev'); else if (e.key === 'ArrowRight') act('next'); else if (e.code === 'KeyR') act('again'); else if (e.code === 'KeyL' && P.canLive()) act('live'); else if (e.code === 'KeyF') act('full'); else return; e.preventDefault(); }; document.addEventListener('keydown', keys);
  sync();
  const api = { update, resume, pause, lost(v) { stale = v; }, seek(id) { if (feed) P.seekEvent(id); }, spoil: () => O.spoil, set onSpoil(f) { onSpoil = f; },
    close() { alive = false; pause(); rest.close(); close3(); arena2?.dispose(); arena2 = null; ro.disconnect(); document.removeEventListener('fullscreenchange', fsOff); document.removeEventListener('keydown', keys); root.innerHTML = ''; feed = m = null; },
    debug: () => ({ P, feed, got, fps: Math.round(fps), frameMs: Number(frameMs.toFixed(2)), three: arena3?.info(), calc: engine?.stats }) };
  root.center = api; return api;
}

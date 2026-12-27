// Ставки на игроков: разбор линии, приём, запреты, расчёт по статистике, возвраты, повторный запуск
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';

const core = readFileSync(new URL('../supabase/1_core.sql', import.meta.url), 'utf8');
const NAMES = { 1: 'Total Points', 2: 'Total Assists', 3: 'Total Rebounds', 4: 'Total 3-Point Field Goals', 5: 'Total Steals', 6: 'Total Blocks', 87: 'Total Points and Assists', 88: 'Total Points and Rebounds', 89: 'Total Assists and Rebounds', 90: 'Total Points, Rebounds, and Assists',
  92: 'To Record a Double Double', 93: 'To Record a Triple Double', 94: 'First Basket', 218: 'Points Milestones', 219: 'Assists Milestones', 220: 'Rebounds Milestones', 221: '3-Point Field Goals Milestones', 222: 'Steals Milestones', 223: 'Blocks Milestones',
  225: 'Points + Assists + Rebounds Milestones', 226: 'Points + Assists Milestones', 227: 'Points + Rebounds Milestones', 327: 'Rebounds + Assists Milestones' };
const row = (type, player, odds, value, name = NAMES[type]) => ({ type: { id: String(type), name }, athlete: { $ref: `http://x/seasons/2027/athletes/${player}?lang=en` }, provider: { $ref: 'http://x/casinos/100?lang=en' }, odds: { decimal: { value: String(odds) }, ...(value !== undefined && { total: { value: String(value) } }) } });
const MIN = { 1: 218, 2: 219, 3: 220, 4: 221, 5: 222, 6: 223, 87: 226, 88: 227, 89: 327, 90: 225 };
// пара «больше/меньше» и подтверждающая её ставка «N или больше»
const pair = (type, player, line, over = 1.7, under = 2.1) => [row(type, player, over, line), row(type, player, under, line), row(MIN[type], player, over + 0.01, `${Math.floor(line) + 1}+`)];
const full = (p) => [...pair(1, p, 21.5), ...pair(2, p, 4.5), ...pair(3, p, 7.5), ...pair(4, p, 1.5), ...pair(5, p, 0.5), ...pair(6, p, 0.5), ...pair(87, p, 26.5), ...pair(88, p, 29.5), ...pair(89, p, 12.5), ...pair(90, p, 34.5),
  row(218, p, 1.4, '20+'), row(218, p, 2.6, '25+'), row(92, p, 3.1), row(93, p, 19), row(94, p, 6)];

async function setup() {
  const db = new PGlite({ extensions: { pgcrypto } });
  const q = async (s, ...a) => (await db.query(s, a)).rows;
  await db.exec('create role anon; create role authenticated;');
  await db.exec(core); await db.exec(core);
  const invite = (await q('select invite from nba.settings'))[0].invite;
  const reg = async (n) => (await q("select public.nba_register($1, 'secret1', $2) r", n, invite))[0].r.token;
  const call = async (sql, ...x) => (await q(`select public.${sql} r`, ...x))[0].r;
  const game = (id, o = {}) => q(`insert into nba.games values ($1, now() + interval '3 hours', 'pre', $2, now())`, id, JSON.stringify({ id, state: 'pre', status: 'STATUS_SCHEDULED',
    home: { id: `${id}1`, name: `H${id}` }, away: { id: `${id}2`, name: `A${id}` }, odds: { ml: { home: { odds: 150, line: null }, away: { odds: 287, line: null } } }, ...o }));
  const roster = (team, ids) => q('select nba.ingest_roster($1, $2)', team, JSON.stringify({ team: { id: team }, athletes: ids.map((i) => ({ id: String(i), displayName: `Игрок ${i}`, position: { abbreviation: 'G' } })) }));
  const feed = async (id, items) => (await q('select nba.ingest_props($1, $2) n', id, JSON.stringify(items)))[0].n;
  return { db, q, reg, call, game, roster, feed,
    place: (t, legs, stake, key = randomUUID()) => call('nba_place($1, $2, $3, $4)', t, key, JSON.stringify(legs), stake),
    lines: async (id) => (await q('select player_id p, market m, side s, line::float l, odds o, main from nba.props where game_id = $1 order by 1, 2, 3, 4', id)).map((r) => `${r.p} ${r.m} ${r.s} ${r.l} ${r.o}${r.main ? ' *' : ''}`),
    // матч закончился: счёт по сумме очков игроков
    finish: (id, h, a) => q(`update nba.games set state = 'post', start = now() - interval '3 hours', data = data || $2 where id = $1`, id, JSON.stringify({ state: 'post', status: 'STATUS_FINAL', completed: true, home: { id: `${id}1`, name: 'H', score: h }, away: { id: `${id}2`, name: 'A', score: a } })) };
}
const deny = (p, re) => assert.rejects(p, (e) => e.code === 'PT400' && re.test(e.message));
const KEYS = ['minutes', 'points', 'rebounds', 'assists', 'threePointFieldGoalsMade-threePointFieldGoalsAttempted', 'steals', 'blocks'];
const box = (id, home, away, { completed = true, hs, as } = {}) => {
  const side = (w, list) => ({ team: { id: `${id}${w}` }, statistics: [{ keys: KEYS, athletes: Object.entries(list).map(([p, s]) => ({ athlete: { id: p }, didNotPlay: !s, stats: s ? ['30', s[0], s[1], s[2], `${s[3]}-9`, s[4], s[5]].map(String) : [] })) }] });
  const sum = (l) => Object.values(l).reduce((n, s) => n + (s?.[0] ?? 0), 0);
  return { header: { id, competitions: [{ status: { type: { completed, state: completed ? 'post' : 'in' } }, competitors: [{ homeAway: 'home', score: String(hs ?? sum(home)), team: { id: `${id}1` } }, { homeAway: 'away', score: String(as ?? sum(away)), team: { id: `${id}2` } }] }] }, boxscore: { players: [side(2, away), side(1, home)] } };
};

test('линия: направление, дубликаты, лишние рынки, чужие игроки', async () => {
  const { game, roster, feed, lines, q } = await setup();
  await game('1'); await roster('11', [101, 102, 103, 104, 105]); await roster('12', [201, 202, 203, 204, 205]);
  await feed('1', [...full(101), ...full(101).slice(0, 0), row(218, 101, 2.6, '25+')]); // точный повтор строки «25+»
  let l = await lines('1');
  assert.ok(l.includes('101 pts over 21.5 170 *') && l.includes('101 pts under 21.5 210 *'));
  assert.deepEqual(l.filter((x) => x.includes('pts atleast')), ['101 pts atleast 20 140', '101 pts atleast 25 260']); // «22+» = «больше 21.5», второй раз не нужна
  assert.ok(l.includes('101 dd yes 0 310 *') && l.includes('101 td yes 0 1900 *'));
  assert.deepEqual([...new Set(l.map((x) => x.split(' ')[1]))].sort(), ['ast', 'blk', 'dd', 'pa', 'pr', 'pra', 'pts', 'ra', 'reb', 'stl', 'td', 'tpm']); // «First Basket» нет
  // пара без подтверждения: берётся, пока остальные подтверждают порядок
  const lone = [row(1, 102, 1.9, 15.5), row(1, 102, 1.92, 15.5)];
  await feed('1', [...full(101), ...lone]); assert.ok((await lines('1')).includes('102 pts over 15.5 190 *'));
  await feed('1', [...pair(1, 101, 21.5), ...lone]); // подтверждений мало
  assert.deepEqual(await lines('1'), ['101 pts over 21.5 170 *', '101 pts under 21.5 210 *']);
  // пара противоречит «N или больше»: её нет, непроверенных тоже, подтверждённые остались
  await feed('1', [...full(101), ...lone, row(3, 103, 2.2, 5.5), row(3, 103, 1.65, 5.5), row(220, 103, 1.66, '6+')]);
  l = await lines('1');
  assert.ok(!l.some((x) => /^102|^103 reb (over|under)/.test(x)) && l.includes('103 reb atleast 6 166 *') && l.includes('101 pts over 21.5 170 *'));
  // мусор: одна ставка с разными кэфами, три строки в паре, невозможная маржа, другой букмекер, игрок не из этих команд, чужое название рынка
  const other = row(219, 104, 1.8, '5+'); other.provider.$ref = 'http://x/casinos/58';
  await feed('1', [row(218, 104, 1.8, '10+'), row(218, 104, 1.9, '10+'), row(2, 104, 1.7, 4.5), row(2, 104, 2.1, 4.5), row(2, 104, 2.1, 4.5), ...pair(3, 104, 5.5, 3, 3.1).slice(0, 2), other, row(218, 999, 1.8, '10+'), row(218, 104, 1.8, '12+', 'Something')]);
  assert.deepEqual(await lines('1'), []);
  assert.equal((await q('select unknown from nba.prop_feed'))[0].unknown, 1);
});

test('приём: кэф из базы, запреты, устаревшая линия, начало матча', async () => {
  const { q, reg, call, game, roster, feed, place, db } = await setup();
  const a = await reg('Вася'), b = await reg('Петя');
  for (const id of ['1', '2']) { await game(id); await roster(`${id}1`, [1, 2, 3, 4, 5].map((n) => `${id}0${n}`)); await roster(`${id}2`, [6, 7, 8, 9].map((n) => `${id}0${n}`).concat(`${id}10`)); await feed(id, [...full(`${id}01`), ...full(`${id}02`)]); }
  const pr = (g, p, market, side, line, odds) => ({ game: g, player: p, market, side, line, odds });
  const over = pr('1', '101', 'pts', 'over', 21.5, 170), ml = (g) => ({ game: g, market: 'ml', side: 'home', odds: 150, line: null });
  const v = await call('nba_props($1, $2)', a, '1');
  assert.equal(v.open, true); assert.equal(v.players.length, 2); assert.ok(v.lines.some((x) => x.join() === '101,pts,over,21.5,170,true') && v.lines.some((x) => x.join() === '101,dd,yes,,310,true'));
  await assert.rejects(call('nba_props($1, $2)', 'x', '1'), (e) => e.code === 'PT401');
  // один матч: любые сочетания запрещены
  for (const second of [pr('1', '101', 'reb', 'over', 7.5, 170), pr('1', '102', 'pts', 'over', 21.5, 170), ml('1'), over]) await deny(place(a, [over, second], 5), /только одно событие с матча/);
  await deny(place(a, [ml('1'), over], 5), /только одно событие/);
  // подмена условий
  await deny(place(a, [{ ...over, odds: 900 }], 5), /коэффициент изменился/);
  await deny(place(a, [{ ...over, line: 1.5 }], 5), /нет в линии/);
  await deny(place(a, [{ ...over, player: '201' }], 5), /нет в линии/);
  await deny(place(a, [{ ...over, market: 'ml', side: 'home', line: null }], 5), /нет в линии/);
  await deny(place(a, [{ ...over, player: undefined }], 5), /нет в линии/);
  await deny(place(a, [{ ...over, line: 'x' }], 5), /Обнови/);
  await deny(place(a, [over], 101), /Не хватает/);
  // разные матчи: игрок + игрок, игрок + команда. Повтор запроса не создаёт вторую ставку
  const key = randomUUID();
  let s = await place(a, [over, pr('2', '201', 'dd', 'yes', null, 310)], 10, key); s = await place(a, [over, pr('2', '201', 'dd', 'yes', null, 310)], 10, key);
  assert.equal(s.me.balance, 9000); assert.equal(s.bets.length, 1); assert.equal(s.bets[0].odds, 527);
  assert.deepEqual(s.bets[0].legs.map((l) => [l.player, l.market, l.side, l.line, l.odds]), [['Игрок 101', 'pts', 'over', 21.5, 170], ['Игрок 201', 'dd', 'yes', null, 310]]);
  s = await place(b, [over, ml('2')], 10); assert.equal(s.me.balance, 9000);
  assert.equal((await q("select source from nba.legs where player_id = '101' limit 1"))[0].source, '1 Total Points');
  // линия ушла: принятая ставка не меняется, по старому кэфу больше не принимаем
  await feed('1', [...full('101').map((r) => (r.type.id === '1' && r.odds.decimal.value === '1.7' ? row(1, '101', 1.72, 21.5) : r))]);
  await deny(place(b, [over], 5), /коэффициент изменился/);
  assert.equal((await q("select distinct odds from nba.legs where player_id = '101'"))[0].odds, 170);
  await place(b, [{ ...over, odds: 172 }], 5);
  // изменение ставки на игрока
  const id = (await call('nba_state($1)', b)).bets.find((x) => x.legs.length === 1).id;
  s = await call('nba_change($1, $2, $3, $4, $5)', b, id, randomUUID(), JSON.stringify([pr('1', '101', 'pts', 'atleast', 25, 260)]), 7); assert.equal(s.me.balance, 8300);
  // источник молчит 20 минут: игроки закрыты, команды открыты
  await db.exec("update nba.prop_feed set fetched = now() - interval '21 minutes'");
  await deny(place(b, [{ ...over, odds: 172 }], 5), /не принимаются/); assert.equal((await call('nba_props($1, $2)', a, '1')).open, false);
  await place(b, [ml('2')], 1);
  await db.exec("update nba.prop_feed set fetched = now(); update nba.games set start = now() - interval '1 second' where id = '1'");
  await deny(place(b, [{ ...over, odds: 172 }], 5), /закрыт/);
  // во время матча с лайв-линией ставка на игрока не проходит как лайв
  await db.exec(`update nba.games set state = 'in', data = data || '{"state":"in","odds":{"live":true}}' where id = '1'`);
  await deny(place(b, [{ ...over, odds: 172 }], 5), /закрыт/);
  await db.exec('set role anon');
  for (const t of ['props', 'players', 'prop_feed', 'boxes', 'rosters']) await assert.rejects(db.query(`select * from nba.${t}`), /permission denied/);
});

test('исход: все рынки и границы', async () => {
  const { q } = await setup();
  const v = { pts: 25, reb: 10, ast: 9, tpm: 3, stl: 2, blk: 0 };
  const r = async (m, s, l, x = v) => (await q('select nba.prop_outcome($1, $2, $3, $4) r', x && JSON.stringify(x), m, s, l))[0].r;
  for (const [m, x] of Object.entries({ pts: 25, reb: 10, ast: 9, tpm: 3, stl: 2, blk: 0, pra: 44, pr: 35, pa: 34, ra: 19 })) {
    assert.deepEqual([await r(m, 'over', x - 0.5), await r(m, 'under', x - 0.5), await r(m, 'over', x + 0.5), await r(m, 'under', x + 0.5)], ['won', 'lost', 'lost', 'won'], m);
    assert.deepEqual([await r(m, 'over', x), await r(m, 'under', x), await r(m, 'atleast', x), await r(m, 'atleast', x + 1)], ['push', 'push', 'won', 'lost'], m);
  }
  assert.deepEqual([await r('dd', 'yes', null), await r('td', 'yes', null), await r('td', 'yes', null, { ...v, ast: 10 }), await r('dd', 'yes', null, { ...v, reb: 9 })], ['won', 'lost', 'won', 'lost']);
  assert.equal(await r('dd', 'yes', null, { ...v, reb: 1, stl: 10 }), 'won');
  assert.deepEqual([await r('pts', 'over', 1.5, null), await r('dd', 'yes', null, null)], ['push', 'push']);
});

test('расчёт: ждём полную статистику, возвраты, экспрессы, повторный запуск', async () => {
  const { q, reg, call, game, roster, feed, place, finish, db } = await setup();
  const a = await reg('Вася');
  for (const id of ['1', '2', '3']) { await game(id); await roster(`${id}1`, [1, 2, 3, 4, 5].map((n) => `${id}0${n}`)); await roster(`${id}2`, [6, 7, 8, 9, 5].map((n) => `${id}1${n}`)); await feed(id, [...full(`${id}01`), ...full(`${id}02`), ...full(`${id}03`)]); }
  const pr = (g, p, market, side, line, odds) => ({ game: g, player: p, market, side, line, odds });
  const O = (g, p) => pr(g, p, 'pts', 'over', 21.5, 170);
  await place(a, [O('1', '101')], 10); // зайдёт
  await place(a, [pr('1', '101', 'reb', 'under', 7.5, 210)], 10); // не зайдёт
  await place(a, [O('1', '102')], 10); // не вышел
  await place(a, [O('1', '103')], 10); // его вообще нет в статистике
  await place(a, [O('1', '102'), O('2', '201')], 10); // возврат + выигрыш = кэф одного события
  await place(a, [O('1', '102'), O('2', '202')], 10); // всё возврат
  await place(a, [O('3', '301')], 10); // матч отменят
  const st = async () => (await call('nba_state($1)', a)).bets.map((b) => b.status).reverse();
  const boxIn = async (id, b) => (await q('select nba.ingest_box($1, $2) r', id, JSON.stringify(b)))[0].r;
  const ready = () => db.exec("update nba.boxes set seen = seen - interval '11 minutes'");
  const settle = () => db.exec('select nba.settle()');
  const good = box('1', { 101: [30, 8, 1, 2, 0, 0], 102: null, 104: [70, 1, 1, 0, 0, 0] }, { 116: [90, 5, 5, 1, 1, 1] });
  await finish('1', 100, 90);
  await settle(); assert.deepEqual(await st(), Array(7).fill('pending')); // матч закончился, статистики нет: ждём
  for (const bad of [box('1', { 101: [30, 8, 1, 2, 0, 0] }, { 116: [90, 5, 5, 1, 1, 1] }, { hs: 100 }), { ...good, boxscore: {} }, box('1', { 101: [100, 8, 1, 2, 0, 0] }, { 116: [90, 5, 5, 1, 1, 1] }, { completed: false }), box('1', { 101: [101, 8, 1, 2, 0, 0] }, { 116: [90, 5, 5, 1, 1, 1] })]) {
    assert.equal(await boxIn('1', bad), false); await ready(); assert.equal(await boxIn('1', bad), false); }
  await assert.rejects(boxIn('1', { ...good, header: { ...good.header, id: '9' } }), /не тот матч/);
  assert.equal(await boxIn('1', good), false); assert.equal(await boxIn('1', good), false); await settle(); assert.equal((await st())[0], 'pending'); // 10 минут не прошло
  const fixed = structuredClone(good); fixed.boxscore.players[1].statistics[0].athletes[0].stats[2] = '9'; await ready(); assert.equal(await boxIn('1', fixed), false); // поправка: отсчёт заново
  assert.equal(await boxIn('1', fixed), false); await ready(); assert.equal(await boxIn('1', fixed), true);
  await settle(); await settle();
  assert.deepEqual(await st(), ['won', 'lost', 'push', 'push', 'pending', 'pending', 'pending']);
  assert.equal(await boxIn('1', good), true); assert.equal((await q("select stats #>> '{101,reb}' r from nba.boxes"))[0].r, '9'); // окончательную больше не трогаем
  await finish('2', 60, 50); const b2 = box('2', { 201: [22, 0, 0, 0, 0, 0], 202: null, 204: [38, 0, 0, 0, 0, 0] }, { 216: [50, 1, 1, 1, 1, 1] }); await boxIn('2', b2); await ready(); await boxIn('2', b2);
  await q(`update nba.games set data = data || '{"status":"STATUS_POSTPONED"}' where id = '3'`);
  await settle(); await settle(); await settle();
  assert.deepEqual(await st(), ['won', 'lost', 'push', 'push', 'won', 'push', 'push']);
  const s = await call('nba_state($1)', a);
  assert.equal(s.me.balance, 10000 - 7000 + 1700 + 1000 + 1000 + 1700 + 1000 + 1000);
  assert.equal(Number((await q("select count(*) n from nba.ledger where kind = 'payout'"))[0].n), 6);
  assert.deepEqual(s.bets.at(-1).legs.map((l) => l.actual), [30]); assert.equal(s.bets.at(-3).legs[0].actual, null);
});

test('загрузка: составы, страницы, 404, сбой источника, статистика после матча', async () => {
  const { q, db, reg, call, game, place, finish } = await setup();
  await db.exec(`create table public.fake (u text primary key, s int, c text);
    create function extensions.http_set_curlopt(a text, b text) returns boolean language sql as 'select true';
    create function extensions.http_get(p text) returns table (status int, content text) language sql as 'select coalesce(max(s), 500), max(c) from public.fake where u = p';`);
  await db.exec(readFileSync(new URL('../supabase/2_sync.sql', import.meta.url), 'utf8').replace(/create extension.*\n/g, '').replace(/select cron[^\n]*\n/g, ''));
  const put = (u, s, c) => q('insert into fake values ($1, $2, $3) on conflict (u) do update set s = excluded.s, c = excluded.c', u, s, JSON.stringify(c));
  const url = (g, p) => `https://sports.core.api.espn.com/v2/sports/basketball/leagues/nba/events/${g}/competitions/${g}/odds/100/propBets?limit=1000&page=${p}`;
  const run = async () => (await q('select nba.sync_props() r'))[0].r;
  const feed = async (g) => (await q('select fetched is not null ok, note from nba.prop_feed where game_id = $1', g))[0];
  const older = (m) => q("update nba.prop_feed set tried = tried - $1::interval, fetched = fetched - $1::interval", `${m} minutes`);
  for (const g of ['1', '2']) { await game(g); for (const t of ['1', '2']) await put(`https://site.api.espn.com/apis/site/v2/sports/basketball/nba/teams/${g}${t}/roster`, 200, { team: { id: `${g}${t}` }, athletes: [1, 2, 3, 4, 5].map((n) => ({ id: `${g}${t}${n}`, displayName: `P${g}${t}${n}` })) }); }
  const items = full('111');
  await put(url('1', 1), 200, { pageCount: 2, items: items.slice(0, 12) }); await put(url('1', 2), 200, { pageCount: 2, items: items.slice(12) }); await put(url('2', 1), 404, {});
  assert.match(await run(), /загружено: 6, ошибок: 0/);
  const count = async () => (await q('select count(*)::int n from nba.props'))[0].n, n = await count();
  assert.ok(n > 20); assert.deepEqual(await feed('2'), { ok: true, note: null });
  assert.match(await run(), /загружено: 0/); // раньше срока ESPN не трогаем
  // источник сломался: старая линия на месте, через 20 минут приём закрыт
  const a = await reg('Вася'), leg = { game: '1', player: '111', market: 'pts', side: 'over', line: 21.5, odds: 170 };
  await place(a, [leg], 10);
  await put(url('1', 2), 503, {}); await older(10); assert.match(await run(), /ошибок: 1/);
  assert.equal(await count(), n); assert.match((await feed('1')).note, /503/); await place(a, [leg], 10);
  await older(11); await run(); await deny(place(a, [leg], 10), /не принимаются/);
  // починился, но рынок исчез: ставки больше нет
  await put(url('1', 2), 404, {}); await put(url('1', 1), 200, { pageCount: 1, items: [] }); await older(10); await run();
  await deny(place(a, [leg], 10), /нет в линии/);
  // матч закончился: статистика приходит дважды, лишних запросов нет, расчёт один раз
  await finish('1', 30, 20);
  const sum = 'https://site.api.espn.com/apis/site/v2/sports/basketball/nba/summary?event=1';
  assert.match(await run(), /ESPN ответил 500/); await db.exec('select nba.settle()'); assert.equal((await call('nba_state($1)', a)).bets[0].status, 'pending');
  await put(sum, 200, box('1', { 111: [30, 1, 1, 1, 1, 1] }, { 121: [20, 1, 1, 1, 1, 1] }));
  const later = () => db.exec("update nba.boxes set tried = tried - interval '11 minutes', seen = seen - interval '11 minutes'");
  await later(); assert.match(await run(), /загружено: 1/); assert.match(await run(), /загружено: 0/); await later(); await run();
  await db.exec('select nba.settle(); select nba.settle();');
  const s = await call('nba_state($1)', a); assert.deepEqual(s.bets.map((b) => b.status), ['won', 'won']); assert.equal(s.me.balance, 10000 - 2000 + 3400);
  await later(); assert.match(await run(), /загружено: 0/);
});

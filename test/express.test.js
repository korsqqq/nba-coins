// Экспрессы: приём, расчёт, возвраты и переезд со старой схемы без потери ставок
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { totalOdds } from '../public/format.js';

const core = readFileSync(new URL('../supabase/1_core.sql', import.meta.url), 'utf8');

test('экспрессы', async () => {
  const db = new PGlite({ extensions: { pgcrypto } });
  const q = async (s, ...a) => (await db.query(s, a)).rows;
  await db.exec('create role anon; create role authenticated;');
  await db.exec(core);
  const invite = (await q('select invite from nba.settings'))[0].invite;
  const t = (await q("select public.nba_register('Вася', 'secret1', $1) r", invite))[0].r.token;
  const odds = (home, away) => ({ ml: { home: { odds: home, line: null }, away: { odds: away, line: null } }, total: { over: { odds: 191, line: 200 }, under: { odds: 191, line: 200 } } });
  const add = (id) => q(`insert into nba.games values ($1, now() + interval '1 hour', 'pre', $2, now())`, id,
    JSON.stringify({ id, status: 'STATUS_SCHEDULED', completed: false, home: { name: `H${id}`, score: 0 }, away: { name: `A${id}`, score: 0 }, odds: odds(150, 287) }));
  for (let i = 1; i <= 11; i++) await add(String(i));
  const finish = (id, h, a, status = 'STATUS_FINAL') => q(`update nba.games set state = 'post', data = data || jsonb_build_object('completed', $4 = 'STATUS_FINAL', 'status', $4::text,
    'home', data->'home' || jsonb_build_object('score', $2::int), 'away', data->'away' || jsonb_build_object('score', $3::int)) where id = $1`, id, h, a, status);
  const leg = (game, side = 'home', o = {}) => ({ game, market: 'ml', side, odds: side === 'home' ? 150 : 287, line: null, ...o });
  const place = async (legs, stake = 10, key = randomUUID()) => (await q('select public.nba_place($1, $2, $3, $4) r', t, key, JSON.stringify(legs), stake))[0].r;
  const settle = async () => { await q('select nba.settle()'); return (await q('select public.nba_state($1) r', t))[0].r; };
  const deny = (legs, re) => assert.rejects(place(legs), (e) => e.code === 'PT400' && re.test(e.message));

  // отказы
  await deny([], /хотя бы одно/);
  await deny([leg('1'), leg('1', 'away')], /только одно событие/);
  await deny([leg('1'), leg('2', 'home', { odds: 999 })], /H2 – A2: коэффициент изменился/);
  await deny([leg('1'), { game: '2', market: 'total', side: 'over', odds: 191, line: 201 }], /изменился/);
  await deny(Array.from({ length: 11 }, (_, i) => leg(String(i + 1))), /не больше 10/);
  await deny(Array.from({ length: 7 }, (_, i) => leg(String(i + 1), 'away')), /больше 1000/);

  // приём, общий коэффициент как на экране, повтор запроса
  const legs = [leg('1'), leg('2', 'away'), leg('3')], key = randomUUID();
  await place(legs, 10, key);
  let s = await place(legs, 10, key);
  assert.equal(s.bets.length, 1);
  assert.equal(s.bets[0].odds, 646); // 1.5 * 2.87 * 1.5 = 6.4575
  assert.equal(s.bets[0].odds, totalOdds(legs));
  assert.equal(s.me.balance, 9000);

  await place([leg('1'), leg('4')]);                                                                   // проиграет на первом матче
  await place([leg('1'), leg('5')]);                                                                   // второе событие вернётся
  await place([leg('5'), { game: '6', market: 'total', side: 'over', odds: 191, line: 200 }]);         // вернётся целиком
  await finish('1', 100, 90);
  s = await settle();
  assert.ok(s.bets.every((b) => b.status === 'pending')); // одно событие зашло, остальных ждём
  await finish('4', 90, 100);
  await finish('5', 0, 0, 'STATUS_POSTPONED');
  await finish('6', 100, 100);
  s = await settle();
  const by = Object.fromEntries(s.bets.map((b) => [b.id, b]));
  assert.deepEqual([by[2].status, by[2].payout], ['lost', 0]);
  assert.deepEqual([by[3].status, by[3].payout], ['won', 1500]);
  assert.deepEqual([by[4].status, by[4].payout], ['push', 1000]);
  assert.equal(by[1].status, 'pending');
  await finish('2', 90, 100);
  await finish('3', 100, 90);
  await settle();
  s = await settle();
  assert.equal(s.bets.at(-1).payout, 6460);
  assert.equal(s.me.balance, 10000 - 4000 + 1500 + 1000 + 6460);

  // проигрыш закрывает купон сразу, не дожидаясь остальных матчей
  await place([leg('7'), leg('8')]);
  await finish('7', 90, 100);
  s = await settle();
  assert.equal(s.bets[0].status, 'lost');

  // переезд: возвращаем старый вид таблицы с одним событием в строке и запускаем скрипт ещё раз
  await db.exec(`delete from nba.legs where bet_id <> 1; delete from nba.bets where id <> 1; alter table nba.bets add game_id text, add market text, add side text, add line numeric;
    update nba.bets set game_id = '9', market = 'spread', side = 'away', line = -4.5, odds = 188, status = 'pending'; delete from nba.legs;`);
  await db.exec(core);
  await db.exec(core);
  assert.deepEqual(await q('select game_id, market, side, line, odds, status from nba.legs'), [{ game_id: '9', market: 'spread', side: 'away', line: '-4.5', odds: 188, status: 'pending' }]);
});

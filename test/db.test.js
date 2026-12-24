// Проверяет SQL из папки supabase на настоящем Postgres (PGlite), без сети и без доступа к рабочей базе
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { espn } from './fixture.mjs';
import { playerStats } from '../public/stats.js';

const read = (f) => readFileSync(new URL(`../supabase/${f}`, import.meta.url), 'utf8');

test('база: доступ, деньги, ставки, расчёт', async () => {
  const db = new PGlite({ extensions: { pgcrypto } });
  const q = async (s, ...a) => (await db.query(s, a)).rows;
  const call = async (f, ...a) => (await q(`select public.${f}(${a.map((_, i) => `$${i + 1}`).join()}) r`, ...a))[0].r;
  await db.exec('create role anon; create role authenticated;');
  await db.exec(read('1_core.sql'));
  await db.exec(read('1_core.sql')); // повторный запуск не должен падать

  // подменяем только сеть и планировщик
  await db.exec(`create table public.fake (c text);
    create function extensions.http_set_curlopt(a text, b text) returns boolean language sql as 'select true';
    create function extensions.http_get(u text) returns table (status int, content text) language sql as 'select 200, c from public.fake';`);
  await q('insert into fake values ($1)', JSON.stringify(espn()));
  const sum = (await db.exec(read('2_sync.sql').replace(/create extension.*\n/g, '').replace(/select cron[^\n]*\n/g, ''))).at(-1).rows[0];
  assert.equal(sum.ESPN, 'работает');
  assert.equal(Number(sum['Матчей в базе']), 3);
  const invite = sum['Код приглашения'];

  // закрыто снаружи
  await db.exec('set role anon');
  for (const s of ['settings', 'users', 'sessions', 'attempts', 'games', 'bets', 'legs', 'ledger'].map((t) => `select * from nba.${t}`)
    .concat("insert into nba.ledger (user_id, kind, ref, amount) values (1, 'topup', 'x', 99999)", 'select nba.settle()', 'select nba.sync()', 'select nba.new_session(1)'))
    await assert.rejects(db.query(s), /permission denied/, s);

  // аккаунты
  assert.match((await call('nba_register', 'Вася', 'secret1', 'bad')).error, /приглашения/);
  const A = (await call('nba_register', 'Вася', 'secret1', invite)).token;
  const B = (await call('nba_register', 'Друг', 'secret2', invite.toUpperCase())).token;
  assert.match((await call('nba_register', 'ВАСЯ', 'secret1', invite)).error, /занято/);
  const A2 = (await call('nba_login', 'вася', 'secret1')).token;
  await assert.rejects(call('nba_state', 'x'), (e) => e.code === 'PT401');
  let s = await call('nba_state', A);
  assert.equal(s.me.balance, 10000);
  assert.doesNotMatch(JSON.stringify(s), /hash|\$2a|KORS100/);
  assert.ok(!JSON.stringify(s).includes(invite));

  // линия
  const g = s.games.find((x) => x.id === '1');
  assert.deepEqual(g.odds, { ml: { home: { odds: 264, line: null }, away: { odds: 151, line: null } },
    spread: { home: { odds: 194, line: 4.5 }, away: { odds: 188, line: -4.5 } }, total: { over: { odds: 195, line: 214.5 }, under: { odds: 187, line: 214.5 } } });
  assert.equal(s.games.find((x) => x.id === '3').odds, null);

  // ставки
  const bet = (t, o = {}) => {
    const p = { k: randomUUID(), g: '1', m: 'ml', s: 'home', o: 264, l: null, st: 20, ...o };
    return call('nba_place', t, p.k, JSON.stringify(p.legs ?? [{ game: p.g, market: p.m, side: p.s, odds: p.o, line: p.l }]), p.st);
  };
  const deny = (p) => assert.rejects(p, (e) => e.code === 'PT400');
  for (const o of [{ st: 0 }, { st: -5 }, { st: 101 }, { o: 900 }, { m: 'zzz' }, { s: 'over' }, { k: null }, { g: 'nope' }, { g: '2' }, { g: '3' }]) await deny(bet(A, o));
  const k = randomUUID();
  await bet(A, { k });
  s = await bet(A, { k }); // повтор того же запроса
  assert.equal(s.me.balance, 8000);
  assert.equal(s.bets.length, 1);

  // пополнение
  await deny(call('nba_topup', A, 'KORS100'));
  s = await bet(A2, { m: 'spread', s: 'away', o: 188, l: -4.5, st: 70 });
  assert.equal(s.me.balance, 1000);
  await deny(call('nba_topup', A, 'KORS100')); // ровно 10 — ещё нельзя
  await bet(A, { m: 'total', s: 'under', o: 187, l: 214.5, st: 1 });
  await deny(call('nba_topup', A, 'nope'));
  s = await call('nba_topup', A, ' kors100 ');
  assert.equal(s.me.balance, 10900);
  assert.equal(s.users[0].topups, 1);
  await deny(call('nba_topup', A, 'KORS100'));
  s = await call('nba_state', B);
  assert.equal(s.me.balance, 10000);
  assert.equal(s.bets.length, 3);

  // время
  await db.exec('reset role');
  await q("update nba.games set updated = now() - interval '20 min' where id = '1'");
  await assert.rejects(bet(B), /устарели/);
  await q("update nba.games set updated = now(), start = now() - interval '1 s' where id = '1'");
  await assert.rejects(bet(B), /закрыт/);

  // расчёт: 120:100, победа дома, фора -4.5 гостей проиграла, тотал меньше 214.5 проиграл
  await q(`update nba.games set state = 'post', data = data || '{"completed":true,"status":"STATUS_FINAL"}'
    || jsonb_build_object('home', data->'home' || '{"score":120}', 'away', data->'away' || '{"score":100}') where id = '1'`);
  assert.equal((await q('select nba.settle() n'))[0].n, 3);
  assert.equal((await q('select nba.settle() n'))[0].n, 0);
  s = await call('nba_state', A);
  assert.equal(s.me.balance, 10900 + 5280);
  const st = playerStats(s.users[0], s.bets);
  assert.deepEqual([st.won, st.lost, st.profit], [1, 2, 5280 - 9100]);
  assert.equal(s.me.balance, s.users[0].deposited + st.profit);

  // исходы
  for (const [m, sd, l, h, a, want] of [['ml', 'away', null, 90, 91, 'won'], ['spread', 'home', 4, 100, 104, 'push'], ['spread', 'home', 4.5, 100, 104, 'won'],
    ['total', 'over', 200, 100, 100, 'push'], ['total', 'over', 199.5, 100, 100, 'won'], ['total', 'under', 199.5, 100, 100, 'lost']])
    assert.equal((await q('select nba.outcome($1,$2,$3,$4,$5) o', m, sd, l, h, a))[0].o, want);

  // подбор пароля, выход, обновление правил без потери данных
  for (let i = 0; i < 10; i++) await call('nba_login', 'друг', 'bad');
  assert.match((await call('nba_login', 'друг', 'secret2')).error, /Слишком/);
  await call('nba_logout', A);
  await assert.rejects(call('nba_state', A), (e) => e.code === 'PT401');
  await db.exec(read('1_core.sql'));
  assert.equal((await call('nba_state', A2)).bets.length, 3);
});

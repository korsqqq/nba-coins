// Удаление и изменение своих ставок: деньги, сроки, чужие ставки, накрутка через пополнение
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';

const core = readFileSync(new URL('../supabase/1_core.sql', import.meta.url), 'utf8');

test('удаление и изменение ставок', async () => {
  const db = new PGlite({ extensions: { pgcrypto } });
  const q = async (s, ...a) => (await db.query(s, a)).rows;
  await db.exec('create role anon; create role authenticated;');
  await db.exec(core);
  const invite = (await q('select invite from nba.settings'))[0].invite;
  const reg = async (n) => (await q("select public.nba_register($1, 'secret1', $2) r", n, invite))[0].r.token;
  const a = await reg('Вася'), b = await reg('Петя');
  for (const id of ['1', '2', '3']) await q(`insert into nba.games values ($1, now() + interval '1 hour', 'pre', $2, now())`, id,
    JSON.stringify({ id, status: 'STATUS_SCHEDULED', home: { name: `H${id}` }, away: { name: `A${id}` }, odds: { ml: { home: { odds: 150, line: null }, away: { odds: 287, line: null } } } }));
  const leg = (game, side = 'home', odds = side === 'home' ? 150 : 287) => ({ game, market: 'ml', side, odds, line: null });
  const call = async (sql, ...x) => (await q(`select public.${sql} r`, ...x))[0].r;
  const place = (t, legs, stake) => call('nba_place($1, $2, $3, $4)', t, randomUUID(), JSON.stringify(legs), stake);
  const remove = (t, id) => call('nba_remove($1, $2)', t, id);
  const change = (t, id, legs, stake, key = randomUUID()) => call('nba_change($1, $2, $3, $4, $5)', t, id, key, JSON.stringify(legs), stake);
  const state = (t) => call('nba_state($1)', t);
  const deny = (p, re) => assert.rejects(p, (e) => e.code === 'PT400' && re.test(e.message));

  // удаление: деньги вернулись один раз, ставки не видно ни в одной выдаче
  let s = await place(a, [leg('1'), leg('2')], 30);
  let id = s.bets[0].id;
  await deny(remove(b, id), /не найдена/);
  await deny(change(b, id, [leg('1')], 5), /не найдена/);
  await remove(a, id);
  s = await remove(a, id);
  assert.deepEqual([s.me.balance, s.bets.length], [10000, 0]);
  assert.equal(JSON.stringify((await call("nba_poll($1, '{}')", a)).parts).includes('"stake"'), false);
  await deny(change(a, id, [leg('1')], 5), /уже удалена/);

  // изменение: новая сумма и событие, повтор запроса ничего не меняет, денег хватает с учётом возврата
  s = await place(a, [leg('1')], 80);
  id = s.bets[0].id;
  const key = randomUUID();
  await change(a, id, [leg('1', 'away')], 95, key);
  s = await change(a, id, [leg('1', 'away')], 95, key);
  assert.deepEqual([s.me.balance, s.bets.length, s.bets[0].stake, s.bets[0].odds, s.bets[0].legs[0].side], [500, 1, 95, 287, 'away']);

  // новая не принята: старая и баланс как были. Коэффициент берётся текущий, а не старый
  id = s.bets[0].id;
  await deny(change(a, id, [leg('1')], 101), /Не хватает/);
  await q(`update nba.games set data = jsonb_set(data, '{odds,ml,away,odds}', '250') where id = '1'`);
  await deny(change(a, id, [leg('1', 'away')], 50), /изменился/);
  s = await state(a);
  assert.deepEqual([s.me.balance, s.bets.length, s.bets[0].id, s.bets[0].status, s.bets[0].legs[0].status], [500, 1, id, 'pending', 'pending']);

  // после пополнения старую ставку не вернуть, новую можно
  assert.equal(s.bets[0].topped, false);
  s = await call("nba_topup($1, 'KORS100')", a);
  assert.equal(s.bets[0].topped, true);
  await deny(remove(a, id), /пополнял/);
  await deny(change(a, id, [leg('1')], 1), /пополнял/);
  s = await place(a, [leg('2')], 20);
  assert.equal(s.bets[0].topped, false);
  s = await remove(a, s.bets[0].id);
  assert.equal(s.me.balance, 10500);

  // начался хотя бы один матч экспресса: поздно. Время проверяется и до обновления счёта
  s = await place(b, [leg('2'), leg('3')], 10);
  const ex = s.bets[0].id;
  await q(`update nba.games set start = now() - interval '1 second' where id = '3'`);
  await deny(remove(b, ex), /уже начался/);
  await deny(change(b, ex, [leg('2')], 10), /уже начался/);
  await q(`update nba.games set state = 'post', data = data || '{"completed": true, "status": "STATUS_FINAL"}' || jsonb_build_object('home', data->'home' || '{"score": 90}', 'away', data->'away' || '{"score": 100}')`);
  await q('select nba.settle()');
  await deny(remove(b, ex), /уже рассчитана/);
  // удалённые ставки расчёт не трогает, на балансе только журнал
  s = await state(a);
  assert.equal(s.me.balance, 10500 + 95 * 287);
  assert.equal((await q("select count(*)::int n from nba.bets where status = 'removed' and payout = stake * 100"))[0].n, 3);

  // лайв не отменяется
  await q(`update nba.games set state = 'pre', start = now() + interval '1 hour' where id = '2'`);
  const live = (await q("insert into nba.bets (user_id, odds, stake, placed, live) values (2, 150, 1, now(), true) returning id"))[0].id;
  await deny(remove(b, live), /Лайв/);

  await deny(change(a, null, [leg('1')], 5), /не найдена/);
  await assert.rejects(remove('x', ex), (e) => e.code === 'PT401');
  await db.exec('set role anon');
  await assert.rejects(q('select nba.remove_bet(1, 1)'), /permission denied/);
  await assert.rejects(remove('x', 1), (e) => e.code === 'PT401'); // сама функция снаружи доступна
});

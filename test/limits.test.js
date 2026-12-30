// Личные правила игрока: фиксированная сумма, без экспрессов, лимит за сутки
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { addPick, quota, rulesText } from '../public/props.js';

test('база: сумма, экспресс, три ставки за сутки', async () => {
  const db = new PGlite({ extensions: { pgcrypto } }), q = async (s, ...a) => (await db.query(s, a)).rows;
  await db.exec('create role anon; create role authenticated;');
  await db.exec(readFileSync(new URL('../supabase/1_core.sql', import.meta.url), 'utf8'));
  const invite = (await q('select invite from nba.settings'))[0].invite;
  const reg = async (n) => (await q("select public.nba_register($1, 'secret1', $2) r", n, invite))[0].r.token;
  const a = await reg('Особый'), b = await reg('Обычный');
  await db.exec(`update nba.users set limits = '{"stake": 10, "single": true, "day": 3}' where name = 'Особый'`);
  for (const id of ['1', '2', '3', '4', '5']) await q(`insert into nba.games values ($1, now() + interval '1 hour', 'pre', $2, now())`, id,
    JSON.stringify({ id, status: 'STATUS_SCHEDULED', home: { name: 'H' }, away: { name: 'A' }, odds: { ml: { home: { odds: 150, line: null }, away: { odds: 287, line: null } } } }));
  const legs = (...ids) => JSON.stringify(ids.map((game) => ({ game, market: 'ml', side: 'home', odds: 150, line: null })));
  const place = async (t, stake, ...ids) => (await q('select public.nba_place($1, $2, $3, $4) r', t, randomUUID(), legs(...ids), stake))[0].r;
  const change = async (id, stake, game) => (await q('select public.nba_change($1, $2, $3, $4, $5) r', a, id, randomUUID(), legs(game), stake))[0].r;
  const deny = (p, re) => assert.rejects(p, (e) => e.code === 'PT400' && re.test(e.message));

  await deny(place(a, 5, '1'), /ровно 10/); await deny(place(a, 11, '1'), /ровно 10/); await deny(place(a, 10, '1', '2'), /экспрессы/);
  await place(a, 10, '1'); await place(a, 10, '2');
  let s = await place(a, 10, '3');
  assert.deepEqual([s.me.limits.day, s.me.balance, quota(s).left], [3, 7000, 0]);
  await deny(place(a, 10, '4'), /не больше 3/);
  assert.equal((await q("select nba.balance(id)::int b from nba.users where name = 'Особый'"))[0].b, 7000);

  // изменить можно и при полном лимите, но только на те же 10 €
  const id = s.bets[0].id;
  await deny(change(id, 20, '4'), /ровно 10/);
  s = await change(id, 10, '4');
  assert.equal(s.bets.length, 3);
  // удалённая и отменённая места не занимают
  await q('select public.nba_remove($1, $2)', a, s.bets[0].id);
  s = await place(a, 10, '5');
  await deny(place(a, 10, '4'), /не больше 3/);
  await q("update nba.bets set status = 'void' where id = $1", s.bets[0].id);
  await place(a, 10, '4');
  // через сутки место освобождается
  await deny(place(a, 10, '5'), /не больше 3/);
  await db.exec("update nba.bets set placed = placed - interval '24 hours' where id = (select min(id) from nba.bets)");
  await place(a, 10, '5');

  // остальных правила не касаются
  s = await place(b, 5, '1', '2');
  assert.equal(s.me.limits, null);
  for (let i = 0; i < 4; i++) await place(b, 7, '3');
});

test('купон: замена вместо экспресса и подсказка по лимиту', () => {
  const p = (gameId, side = 'home') => ({ gameId, market: 'ml', side, odds: 150, line: null, live: false });
  assert.deepEqual(addPick([p('1')], p('2'), 1).picks, [p('2')]);
  assert.deepEqual(addPick([p('1')], p('1', 'away'), 1).picks, [p('1', 'away')]);
  assert.deepEqual(addPick([p('1')], p('1'), 1).picks, []);
  const now = 1e12, h = 36e5, bet = (id, ago, o = {}) => ({ id, user_id: 1, status: 'pending', placed: now - ago * h, ...o });
  const S = { me: { id: 1, limits: { stake: 10, single: true, day: 3 } }, bets: [bet(1, 1), bet(2, 5), bet(3, 20), bet(4, 25), bet(5, 2, { user_id: 2 }), bet(6, 2, { status: 'void' })] };
  assert.deepEqual(quota(S, null, now), { day: 3, left: 0, next: now + 4 * h });
  assert.equal(quota(S, 1, now).left, 1);
  assert.equal(quota({ me: { id: 1, limits: null }, bets: [] }), null);
  assert.equal(rulesText(S.me.limits), 'ставка ровно 10 €, без экспрессов, не больше 3 ставок за сутки');
});

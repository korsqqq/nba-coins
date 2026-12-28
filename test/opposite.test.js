// Нельзя ставить на обе стороны одного исхода, пока прежняя ставка не рассчитана
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';

const core = readFileSync(new URL('../supabase/1_core.sql', import.meta.url), 'utf8');

test('ставки на противоположные исходы', async () => {
  const db = new PGlite({ extensions: { pgcrypto } });
  const q = async (s, ...a) => (await db.query(s, a)).rows;
  await db.exec('create role anon; create role authenticated;');
  await db.exec(core);
  const invite = (await q('select invite from nba.settings'))[0].invite;
  const reg = async (n) => (await q("select public.nba_register($1, 'secret1', $2) r", n, invite))[0].r.token;
  const a = await reg('Вася'), b = await reg('Петя');
  const o = (line = null) => ({ odds: 190, line });
  const odds = { ml: { home: o(), away: o() }, spread: { home: o(-4.5), away: o(4.5) }, total: { over: o(210.5), under: o(210.5) } };
  for (const id of ['1', '2', '3']) await q(`insert into nba.games values ($1, now() + interval '1 hour', 'pre', $2, now())`, id,
    JSON.stringify({ id, status: 'STATUS_SCHEDULED', home: { name: `H${id}` }, away: { name: `A${id}` }, odds }));
  await db.exec(`insert into nba.players select x, 'Игрок ' || x, null, null, now() from unnest(array['7', '8']) x;
    insert into nba.prop_feed (game_id, fetched, tried) values ('1', now(), now());
    insert into nba.props select '1', p, m, s, l, 190, true, 'x', now() from unnest(array['7', '8']) p, unnest(array['pts', 'reb']) m, (values ('over', 20.5), ('under', 20.5), ('atleast', 25)) v(s, l)`);
  const leg = (game, market, side, x = {}) => ({ game, market, side, ...odds[market]?.[side], ...x });
  const pr = (player, market, side) => ({ game: '1', player, market, side, odds: 190, line: side === 'atleast' ? 25 : 20.5 });
  const call = async (sql, ...x) => (await q(`select public.${sql} r`, ...x))[0].r;
  const place = (t, ...legs) => call('nba_place($1, $2, $3, 1)', t, randomUUID(), JSON.stringify(legs));
  const deny = (p) => assert.rejects(p, (e) => e.code === 'PT400' && /противоположный исход/.test(e.message));

  let s = await place(a, leg('1', 'ml', 'home'));
  const first = s.bets[0].id;
  await deny(place(a, leg('1', 'ml', 'away')));
  await deny(place(a, leg('1', 'ml', 'away'), leg('2', 'ml', 'home'))); // спрятать в экспресс тоже нельзя
  assert.equal((await call('nba_state($1)', a)).me.balance, 9900);
  await place(a, leg('1', 'ml', 'home')); // та же сторона ещё раз
  await place(b, leg('1', 'ml', 'away')); // другому участнику не мешает
  await place(a, leg('2', 'ml', 'away'));

  // событие внутри экспресса считается так же, как одиночная ставка
  await place(a, leg('3', 'ml', 'home'), leg('2', 'total', 'over'));
  await deny(place(a, leg('3', 'ml', 'away')));
  await deny(place(a, leg('2', 'total', 'under')));
  await place(a, leg('1', 'spread', 'away'));
  await deny(place(a, leg('1', 'spread', 'home')));

  // игроки: 25+ и «больше» в одну сторону, другой игрок и другой показатель не мешают
  await place(a, pr('7', 'pts', 'over'));
  await place(a, pr('7', 'pts', 'atleast'));
  await deny(place(a, pr('7', 'pts', 'under')));
  await place(a, pr('8', 'pts', 'under'));
  await deny(place(a, pr('8', 'pts', 'atleast')));
  await place(a, pr('7', 'reb', 'under'));

  // у Пети одна ставка: её можно перевернуть, а после удаления поставить на другую сторону
  const id = (await call('nba_state($1)', b)).bets.find((x) => x.user === 'Петя').id;
  s = await call('nba_change($1, $2, $3, $4, 1)', b, id, randomUUID(), JSON.stringify([leg('1', 'ml', 'home')]));
  const next = s.bets.find((x) => x.user === 'Петя');
  assert.equal(next.legs[0].side, 'home');
  await deny(place(b, leg('1', 'ml', 'away')));
  await call('nba_remove($1, $2)', b, next.id);
  await place(b, leg('1', 'ml', 'away'));

  // у Васи две ставки на хозяев: изменить одну на гостей нельзя, она остаётся как была
  await deny(call('nba_change($1, $2, $3, $4, 1)', a, first, randomUUID(), JSON.stringify([leg('1', 'ml', 'away')])));
  assert.equal((await call('nba_state($1)', a)).bets.find((x) => x.id === first).status, 'pending');

  // лайв: против ставки, сделанной до матча, тоже нельзя, на ту же сторону можно
  await q(`update nba.games set state = 'in', updated = now(), data = data || '{"left": 720}' || jsonb_build_object('odds', data->'odds' || '{"live": true}')`);
  await deny(place(a, leg('1', 'ml', 'away')));
  await place(a, leg('1', 'ml', 'home'));
  await deny(place(a, leg('2', 'ml', 'home'))); // и против непроверенной
});

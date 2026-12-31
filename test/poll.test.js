// Обновление экрана: приходит только изменившееся, а собранное состояние всегда равно полному
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { collector } from '../public/parts.js';

test('обновления по частям', async () => {
  const db = new PGlite({ extensions: { pgcrypto } });
  const q = async (s, ...a) => (await db.query(s, a)).rows;
  await db.exec('create role anon; create role authenticated;');
  await db.exec(readFileSync(new URL('../supabase/1_core.sql', import.meta.url), 'utf8'));
  const t = (await q("select public.nba_register('Вася', 'secret1', (select invite from nba.settings)) r"))[0].r.token;
  const odds = { ml: { home: { odds: 150, line: null }, away: { odds: 287, line: null } } };
  for (const id of ['1', '2', '3']) await q("insert into nba.games values ($1, now() + interval '1 hour', 'pre', $2, now())", id,
    JSON.stringify({ id, status: 'STATUS_SCHEDULED', completed: false, home: { name: `H${id}`, score: 0 }, away: { name: `A${id}`, score: 0 }, odds }));
  const set = (id, state, h, a) => q(`update nba.games set state = $2, data = data || jsonb_build_object('completed', $2 = 'post', 'status', 'X', 'home', data->'home' || jsonb_build_object('score', $3::int), 'away', data->'away' || jsonb_build_object('score', $4::int)) where id = $1`, id, state, h, a);
  const place = (...ids) => q('select public.nba_place($1, $2, $3, 5)', t, randomUUID(), JSON.stringify(ids.map((game) => ({ game, market: 'ml', side: 'home', odds: 150, line: null }))));

  const c = collector();
  // возвращает названия присланных частей и сверяет собранное с полным состоянием
  const poll = async () => {
    const r = (await q('select public.nba_poll($1, $2) r', t, JSON.stringify(c.seen())))[0].r, sent = Object.keys(r.parts).sort();
    const mine = c.merge(r), full = (await q('select public.nba_state($1) r', t))[0].r;
    for (const s of [mine, full]) delete s.now;
    assert.deepEqual(mine, full);
    return sent;
  };
  assert.deepEqual(await poll(), ['done', 'faces', 'games', 'live', 'open', 'votes']);
  assert.deepEqual(await poll(), []);
  await q("select public.nba_profile($1, '', 'data:image/jpeg;base64,/9j/AAAA')", t);
  assert.deepEqual(await poll(), ['faces']);
  await q("select public.nba_forecast($1, 'champ', '[\"LAL\"]')", t);
  assert.deepEqual(await poll(), ['votes']);
  await place('1'); await place('2', '3'); await place('3');
  assert.deepEqual(await poll(), ['open']);
  await set('1', 'in', 10, 5);
  assert.deepEqual(await poll(), ['games', 'live', 'open']);
  await set('1', 'post', 100, 90); await q('select nba.settle()');
  assert.deepEqual(await poll(), ['done', 'games', 'live', 'open']);
  // проигранный экспресс ждёт второй матч среди активных: его счёт не тянет за собой историю
  await set('2', 'post', 90, 100); await set('3', 'in', 1, 0); await q('select nba.settle()');
  assert.deepEqual(await poll(), ['games', 'live', 'open']);
  await set('3', 'in', 3, 0);
  assert.deepEqual(await poll(), ['live', 'open']);
  await set('3', 'post', 100, 90); await q('select nba.settle()');
  assert.deepEqual(await poll(), ['done', 'games', 'live', 'open']);
  assert.deepEqual(await poll(), []);
  await assert.rejects(q("select public.nba_poll('x', '{}')"), (e) => e.code === 'PT401');
  assert.deepEqual((await q("select has_function_privilege('anon', 'public.nba_poll(text,jsonb)', 'execute') a, has_function_privilege('anon', 'nba.bets_json(boolean)', 'execute') b, has_schema_privilege('anon', 'nba', 'usage') c"))[0], { a: true, b: false, c: false });
});

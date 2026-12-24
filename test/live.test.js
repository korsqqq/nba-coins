// Лайв: расчётная линия, приём, проверка по новому счёту, отмена и расчёт
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { espn } from './fixture.mjs';

const core = readFileSync(new URL('../supabase/1_core.sql', import.meta.url), 'utf8');

test('лайв', async () => {
  const db = new PGlite({ extensions: { pgcrypto } });
  const q = async (s, ...a) => (await db.query(s, a)).rows;
  await db.exec('create role anon; create role authenticated;');
  await db.exec(core);
  const t = (await q("select public.nba_register('Вася', 'secret1', (select invite from nba.settings)) r"))[0].r.token;
  const state = async () => (await q('select public.nba_state($1) r', t))[0].r;
  // тот же матч Knicks – Spurs (фора хозяев +4.5) в разные моменты игры
  const feed = (period, clock, h, a, over = {}) => {
    const e = espn().events[0], c = e.competitions[0];
    e.date = new Date(Date.now() - 36e5).toISOString();
    e.status = { period, clock, type: { name: 'STATUS_IN_PROGRESS', state: 'in', completed: false, shortDetail: '' }, ...over };
    c.competitors[0].score = String(h); c.competitors[1].score = String(a);
    return q('select nba.ingest($1)', JSON.stringify({ events: [e] }));
  };
  const line = async () => (await state()).games.find((g) => g.id === '1').odds;

  // без линии до матча лайва нет
  await feed(1, 720, 0, 0);
  assert.equal(await line(), null);
  await q('delete from nba.games');
  await q('select nba.ingest($1)', JSON.stringify(espn()));
  assert.equal(Number((await q("select pre from nba.games where id = '1'"))[0].pre), -4.5);

  // линия
  const p = async (diff, mins, pre) => (await q('select nba.live_p($1, $2, $3, $4, null) p', diff, mins, pre, 'home'))[0].p;
  assert.ok(Math.abs((await p(0, 24, 0)) - 0.5) < 1e-6);
  assert.ok(Math.abs((await p(12, 24, 0)) - 0.8409) < 0.001); // 12 / (17 * sqrt(0.5)) = 0.998
  await feed(3, 720, 60, 50);
  let o = await line();
  assert.equal(o.live, true);
  assert.equal(o.total, undefined);
  assert.equal(o.spread.home.line, -7.5); // +10 сейчас и ещё -2.25 ожидается
  assert.equal(o.spread.away.line, 7.5);
  for (const m of [o.ml, o.spread]) assert.ok(Math.abs(100 / m.home.odds + 100 / m.away.odds - 1.05) < 0.02, 'маржа около 5%');
  await feed(4, 299, 90, 80);
  assert.equal(await line(), null); // меньше 5 минут
  await feed(5, 300, 100, 100);
  assert.equal(await line(), null); // овертайм
  await feed(3, 720, 90, 40);
  o = await line();
  assert.equal(o.ml, undefined); // исход уже ясен, осталась только фора
  assert.ok(o.spread);

  // приём
  const place = async (over = {}, stake = 10, extra = []) => {
    const cur = await line(), l = { game: '1', market: 'ml', side: 'home', odds: cur?.ml?.home.odds, line: null, ...over };
    return (await q('select public.nba_place($1, $2, $3, $4) r', t, randomUUID(), JSON.stringify([l, ...extra]), stake))[0].r;
  };
  const older = (sec) => q("update nba.bets set placed = placed - $1 * interval '1 second' where status = 'check'", sec);
  const confirm = async () => { await q('select nba.confirm(), nba.settle()'); return (await state()); };
  await feed(3, 720, 60, 55);
  const seen = (await line()).ml.home.odds;
  await assert.rejects(place({ odds: Math.round(seen * 1.2) }), /изменился/);
  await assert.rejects(place({ market: 'total', side: 'over' }), /нет в линии/);
  await assert.rejects(place({}, 10, [{ game: '3', market: 'ml', side: 'home', odds: 150, line: null }]), /только ординаром/);
  let s = await place({ odds: Math.round(seen * 1.03) });
  assert.deepEqual([s.bets[0].status, s.bets[0].live, s.bets[0].odds, s.me.balance], ['check', true, seen, 9000]);

  // проверка ждёт счёт, полученный минимум через 15 секунд
  s = await confirm();
  assert.equal(s.bets[0].status, 'check');
  await older(20);
  await feed(3, 700, 60, 55);
  s = await confirm();
  assert.equal(s.bets[0].status, 'pending');

  // счёт резко изменился: отмена и возврат, один раз
  s = await place();
  assert.equal(s.me.balance, 8000);
  await older(20);
  await feed(3, 660, 66, 55);
  await confirm();
  s = await confirm();
  assert.deepEqual([s.bets[0].status, s.bets[0].payout, s.me.balance], ['void', 1000, 9000]);

  // матч закончился раньше проверки: тоже отмена, а не выигрыш
  await place();
  await older(20);
  const end = { type: { name: 'STATUS_FINAL', state: 'post', completed: true, shortDetail: '' } };
  await feed(4, 0, 110, 100, end);
  await q('select nba.settle()');
  assert.equal((await state()).bets[0].status, 'check'); // расчёт непроверенную ставку не трогает
  s = await confirm();
  assert.equal(s.bets[0].status, 'void');
  const first = s.bets.at(-1);
  assert.deepEqual([first.status, first.payout], ['won', 10 * seen]);
  assert.equal(s.me.balance, 9000 + 10 * seen);
  await db.exec(core);
  assert.equal((await state()).me.balance, 9000 + 10 * seen);
});

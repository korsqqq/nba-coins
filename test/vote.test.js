// Прогнозы и голосование: проверки базы, срок, итоги, очки, экран
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { TEAMS } from '../public/teams.js';
import { SEASON, BEST, EAST, conf, tally, board, at, facts, voteView, sortFor, question } from '../public/views/vote.js';

test('прогнозы в базе', async () => {
  const db = new PGlite({ extensions: { pgcrypto } }), q = async (s, ...a) => (await db.query(s, a)).rows;
  await db.exec('create role anon; create role authenticated;');
  const sql = readFileSync(new URL('../supabase/1_core.sql', import.meta.url), 'utf8');
  await db.exec(sql); await db.exec(sql); // повторный запуск безопасен
  const reg = async (n) => (await q('select public.nba_register($1, $2, (select invite from nba.settings)) r', n, 'secret1'))[0].r.token;
  const a = await reg('Вася'), b = await reg('Петя');
  await q("update nba.users set admin = true where name = 'Петя'");
  const put = async (t, key, pick, result = false) => (await q('select public.nba_forecast($1, $2, $3, $4) r', t, key, JSON.stringify(pick), result))[0].r;
  const deny = (re, ...args) => assert.rejects(put(...args), (e) => e.code === 'PT400' && re.test(e.message));
  const man = (id, team, name = 'Игрок') => [{ id, name, team }];

  // каждый вопрос сайта база знает, и чужая конференция не проходит
  for (const x of [...SEASON, ...BEST].flatMap(([, l]) => l)) {
    const own = conf(x.side), i = BEST.flatMap(([, l]) => l).indexOf(x) + 100;
    const r = await put(a, x.key, x.kind === 'team' ? own.slice(-x.n) : man(String(i), own[0]));
    assert.equal(r.votes.picks[x.key][r.me.id].length, x.n);
    if (x.side) await deny(/конференции/, a, x.key, x.kind === 'team' ? conf(x.side === 'e' ? 'w' : 'e').slice(0, x.n) : man('999', conf(x.side === 'e' ? 'w' : 'e')[0]));
  }
  assert.equal(EAST.length, 15); assert.equal(conf('w').length, 15);

  await deny(/8 разных/, a, 'po_e', EAST.slice(0, 7)); await deny(/8 разных/, a, 'po_e', [...EAST.slice(0, 7), EAST[0]]);
  await deny(/одну команду/, a, 'champ', ['LAL', 'GS']); await deny(/Такой команды/, a, 'champ', ['XXX']);
  await deny(/Обнови/, a, 'чужой', ['LAL']); await deny(/Обнови/, a, 'champ', { a: 1 }); await deny(/Обнови/, a, 'champ', null);
  for (const bad of [['LAL'], [{}], man('1x', 'LAL'), man('1', 'LAL', ' '), man('1', 'LAL', 'я'.repeat(41)), [...man('1', 'LAL'), ...man('2', 'LAL')], [null]]) await deny(/одного игрока/, a, 'mvp', bad);
  await deny(/конференции/, a, 'mvp', man('1', 'XXX')); await deny(/конференции/, a, 'mvp', [{ id: '1', name: 'Игрок' }]);
  await put(b, 'as_e_pg', man('7', 'NY')); await deny(/другой позиции/, b, 'as_e_sg', man('7', 'NY')); await put(b, 'as_e_pg', man('7', 'NY', 'Другой'));
  await assert.rejects(put('чужой', 'champ', ['LAL']), (e) => e.code === 'PT401');

  // лишние поля не хранятся, выбор можно снять
  assert.deepEqual((await put(a, 'mvp', [{ id: '5', name: ' Имя ', team: 'LAL', x: 1 }])).votes.picks.mvp[1], man('5', 'LAL', 'Имя'));
  assert.equal((await put(a, 'mvp', [])).votes.picks.mvp, undefined);

  // итоги только у админа, после срока сезон закрыт, голосование открыто
  await deny(/только админ/, a, 'champ', ['LAL'], true); await deny(/нет итога/, b, 'as_e_pg', man('7', 'NY'), true);
  // туры: закрытый не меняется, новый ложится рядом, снятие возвращает прошлый выбор
  assert.equal((await put(a, 'ast', man('50', 'LAL'))).votes.log.ast[1][1][0].id, '50'); // «ast» не путается с голосованием as_
  await put(b, 'ast', man('50', 'LAL'), true); await put(b, 'ast', [], true);
  await put(a, 'champ', ['LAL']);
  await q("update nba.rounds set opens = now() - interval '2 day', closes = now() - interval '1 day' where n = 1");
  await deny(/зафиксированы/, a, 'champ', ['GS']); await deny(/зафиксированы/, a, 'champ', []);
  assert.equal((await q('select nba.votes_json() v'))[0].v.until, 0);
  await q("update nba.rounds set opens = now() - interval '1 hour', closes = now() + interval '1 hour' where n = 2");
  let v = (await put(a, 'champ', ['GS'])).votes;
  assert.deepEqual([v.log.champ[1], v.picks.champ[1], v.until > 0, v.rounds.length], [{ 1: ['LAL'], 2: ['GS'] }, ['GS'], true, 4]);
  v = (await put(a, 'champ', [])).votes; assert.deepEqual([v.log.champ[1], v.picks.champ[1]], [{ 1: ['LAL'] }, ['LAL']]);
  await put(a, 'champ', []); // прошлый тур снять нельзя
  await db.exec(sql); assert.deepEqual((await q('select nba.votes_json() v'))[0].v.log.champ[1], { 1: ['LAL'] }); // повторный запуск не сдвигает туры
  await q("update nba.rounds set closes = now() where n = 2");
  await put(b, 'as_e_pg', []);
  await put(b, 'champ', ['LAL'], true); const r = await put(b, 'champ', ['GS'], true);
  assert.deepEqual(r.votes.results, { champ: ['GS'] }); assert.equal(r.votes.picks.champ[1].length, 1);
  assert.deepEqual((await put(b, 'champ', [], true)).votes.results, {});
  assert.deepEqual((await q("select has_function_privilege('anon', 'public.nba_forecast(text,text,jsonb,boolean)', 'execute') a, has_function_privilege('anon', 'nba.votes_json()', 'execute') b, has_table_privilege('anon', 'nba.forecasts', 'select') c"))[0], { a: true, b: false, c: false });
  await q('delete from nba.sessions'); await q('delete from nba.ledger'); await q('delete from nba.users'); // удаление игрока забирает его прогнозы
  assert.equal((await q('select count(*)::int n from nba.forecasts'))[0].n, 0);
});

const east = EAST.slice(0, 8), A = { id: '1', name: '<b>Анна', team: 'NY' };
const RND = [1, 2, 3, 4].map((n) => ({ n, opens: n * 100 - 100, closes: n * 100 - 90 }));
const S = { now: 1, me: { id: 1, admin: false }, users: [{ id: 1, name: 'А' }, { id: 2, name: 'Б' }, { id: 3, name: 'В' }],
  votes: { until: 10, rounds: RND, log: { po_e: { 1: { 1: east }, 2: { 1: [...east.slice(0, 7), 'WSH'] } }, champ: { 1: { 1: ['NY'] }, 2: { 1: ['LAL'] } } }, picks: { po_e: { 1: east, 2: [...east.slice(0, 7), 'WSH'] }, champ: { 1: ['NY'], 2: ['LAL'] }, as_e_pg: { 1: [A] } }, results: {} } };

test('подсчёт и очки', () => {
  assert.deepEqual([tally(S, 'champ').total, tally(S, 'po_e').list[0].who.length, tally(S, 'po_e').list.length], [2, 2, 9]);
  assert.deepEqual(board(S), []);
  const T = { ...S, votes: { ...S.votes, results: { po_e: [...east.slice(0, 7), 'WSH'], champ: ['NY'] } } };
  assert.deepEqual(board(T).map((x) => [x.u.id, x.points]), [[1, 48], [2, 32]]); // третий не участвовал, первый тур x4
  // второй тур: Б передумал и угадал, А оставил прежний выбор
  const L = { ...T, now: 101, votes: { ...T.votes, log: { ...T.votes.log, champ: { 1: { 1: ['NY'] }, 2: { 1: ['LAL'], 2: ['NY'] } } }, picks: { ...T.votes.picks, champ: { 1: ['NY'], 2: ['NY'] } } } };
  assert.deepEqual(board(L).map((x) => [x.u.id, x.by, x.points]), [[1, [48, 36], 84], [2, [32, 39], 71]]);
  assert.deepEqual([at(L, 'champ', 2, 1), at(L, 'champ', 1, 2), at(L, 'champ', 3, 2)], [['LAL'], ['NY'], null]);
  const f = facts(L); assert.deepEqual(f.filter((x) => /Флюгер|Верен/.test(x.title)).map((x) => [x.title, x.who[0].id]), [['Флюгер', 2], ['Верен себе', 1]]);
  const h = voteView(L, { vote: 'path', open: new Set(['h:champ', 'h:po_e']) });
  assert.equal(h.match(/class="moved"/g).length, 1); assert.match(h, /class="done"/); assert.match(h, /class="now"/);
  assert.deepEqual(facts({ ...S, users: S.users.slice(0, 1) }), []);
  assert.match(voteView({ ...S, votes: { until: 0, rounds: [], picks: {}, log: {}, results: {} } }, { vote: 'path', open: new Set() }), /Пока никто/);
  assert.deepEqual(sortFor(question('as_w_c'), [{ name: 'а', pos: 'G' }, { name: 'б', pos: 'F' }, { name: 'в', pos: 'C' }]).map((p) => p.pos), ['C', 'F', 'G']);
  assert.equal(sortFor(question('roy'), [{ name: 'а', rookie: false }, { name: 'б', rookie: true }])[0].name, 'б');
});
test('экран: закрытые прогнозы, итоги для админа, имена обезврежены', () => {
  const ui = { vote: 'season', open: new Set(['v:po_e', 'v:champ']) }, html = voteView(S, ui);
  assert.match(html, /Выбрано 2 из 15/); assert.match(html, /data-vote="champ"/); assert.doesNotMatch(html, /data-result/); assert.match(html, /Не выйдут, по мнению всех/);
  assert.doesNotMatch(html, /data-fold="votes"/); // никто не выбрал любимых
  const fans = { ...S, users: [{ ...S.users[0], teams: ['LAL', 'GS', 'BOS'] }, ...S.users.slice(1)] };
  for (const vote of ['season', 'best']) assert.match(voteView(fans, { vote, open: new Set() }), /data-fold="votes" aria-expanded="false"/);
  assert.match(voteView(fans, { vote: 'season', open: new Set(['votes']) }), /Проголосовали 1 из 3[\s\S]*class="track"/);
  const late = voteView({ ...S, now: 11, me: { id: 1, admin: true } }, ui);
  assert.doesNotMatch(late, /data-vote/); assert.match(late, /data-result="champ"/);
  const best = voteView({ ...S, now: 11 }, { vote: 'best', open: new Set(['v:as_e_pg']) });
  assert.match(best, /data-vote="as_e_pg"/); assert.doesNotMatch(best, /<b>Анна/);
  assert.ok(Object.keys(TEAMS).length === 30);
});

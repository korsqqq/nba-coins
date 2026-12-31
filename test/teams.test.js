// Любимые команды: цвета читаемы у всех 30, выбор случайной, голоса, проверка в базе
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { TEAMS, PAINT, palette, choose } from '../public/teams.js';
import { votes, votesBanner } from '../public/views/fans.js';
import { teamId } from '../public/nba.js';

const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
const base = Object.fromEntries([...read('public/style.css').split('}')[0].matchAll(/--([a-z]+): (#[0-9a-f]+)/g)].map((m) => [m[1], m[2]]));
const lum = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

test('цвета: 30 команд, текст читается у каждой', () => {
  assert.equal(Object.keys(TEAMS).length, 30);
  assert.ok(Object.keys(TEAMS).every(teamId));
  for (const k of [...PAINT.back, ...PAINT.accent]) assert.match(base[k] ?? '', /^#[0-9a-f]{6}([0-9a-f]{2})?$/, k);
  const bad = [];
  for (const t of Object.keys(TEAMS)) {
    const p = { ...base, ...palette(base, t) };
    for (const [a, b, min] of [['text', 'top', 7], ['text', 'card', 7], ['text', 'fill', 4.5], ['muted', 'top', 4.5], ['muted', 'card', 4.5], ['muted', 'raised', 4.5], ['link', 'card', 4.5], ['ink', 'accent', 4.5], ['ink', 'press', 4.5], ['ink', 'note', 4.5],
      ['good', 'card', 4.5], ['bad', 'card', 4.5], ['good', 'raised', 4.5], ['bad', 'raised', 4.5], ['accent', 'dock', 4.5]]) {
      const c = contrast(p[a], p[b]); if (c < min) bad.push(`${t} ${a}/${b} ${c.toFixed(2)}`);
    }
  }
  assert.deepEqual(bad, []);
  assert.equal(palette(base, 'LAL').glass.slice(7), base.glass.slice(7)); // прозрачность сохранена
});

test('случайная команда: не та же, что в прошлый раз, неизвестные пропускаются', () => {
  const seen = new Set(Array.from({ length: 60 }, (_, i) => choose(['LAL', 'GS', 'BOS'], 'GS', () => i / 60)));
  assert.deepEqual([...seen].sort(), ['BOS', 'LAL']);
  assert.equal(choose(['XXX', 'GS'], 'GS'), 'GS');
  assert.equal(choose(null), null);
});

test('свой дизайн: важнее топ-3, у каждого игрока свой, пустой список возвращает топ-3', async () => {
  const mem = new Map(), none = () => {};
  globalThis.localStorage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v) };
  const box = {}, root = { classList: { toggle: none }, style: { setProperty: none, removeProperty: none } };
  globalThis.document = { documentElement: root, querySelector: (s) => (s === '#fan' ? box : { content: '' }) };
  globalThis.getComputedStyle = () => ({ getPropertyValue: (k) => base[k.slice(2)] });
  const t = await import('../public/teams.js?look'), top = ['LAL', 'GS', 'BOS'], on = (k) => box.innerHTML.includes(`/${k}.png`);
  t.setLook(1, ['MIA']); t.dress(top, 1);
  assert.ok(on('mia')); assert.deepEqual(t.fan.teams(), ['MIA']);
  t.toggle(); assert.equal(box.innerHTML, '');
  t.setLook(1, ['DEN', 'NY']); t.dress(top, 1); // выбор включает оформление обратно
  assert.ok(on('den') || on('ny'));
  t.dress(top, 2); assert.ok(on('lal') || on('gs') || on('bos'));
  t.undress(); assert.equal(box.innerHTML, ''); assert.equal(t.fan.teams(), null);
  assert.deepEqual(t.fan.look(1), ['DEN', 'NY']); // выход из аккаунта выбор не стирает
  t.setLook(1, []); t.dress(top, 1); assert.ok(on('lal') || on('gs') || on('bos'));
  t.dress(null, 1); assert.equal(box.innerHTML, ''); assert.equal(t.fan.teams(), null);
});

test('голоса: больше голосов выше, при равенстве решают места', () => {
  const S = { users: [{ name: 'А', teams: ['GS', 'LAL', 'BOS'] }, { name: 'Б', teams: ['LAL', 'NY', 'GS'] }, { name: 'В', teams: null }] };
  assert.deepEqual(votes(S).map((v) => [v.team, v.who.length]), [['LAL', 2], ['GS', 2], ['NY', 1], ['BOS', 1]]);
  assert.equal(votesBanner({ users: [{ name: 'А', teams: null }] }, new Set()), '');
  // no_poll: ни голосов, ни имени, ни места в счётчике
  const T = { me: { teams: null }, users: [...S.users.map((u, id) => ({ ...u, id })), { id: 9, name: 'Скрытый', teams: ['LAL', 'NY', 'MIA'], no_poll: true }, { id: 10, name: 'Тихий', teams: null, no_poll: true }] };
  assert.deepEqual(votes(T).map((v) => [v.team, v.who.length]), [['LAL', 2], ['GS', 2], ['NY', 1], ['BOS', 1]]);
  const html = votesBanner(T, new Set(['votes']));
  assert.match(html, /Проголосовали 2 из 3/); assert.doesNotMatch(html, /Скрытый|Тихий/); assert.match(html, /Ещё не выбрали: В\./);
});

test('база принимает только три разные настоящие команды', async () => {
  const db = new PGlite({ extensions: { pgcrypto } }), q = async (s, ...a) => (await db.query(s, a)).rows;
  await db.exec('create role anon; create role authenticated;');
  await db.exec(read('supabase/1_core.sql'));
  const invite = (await q('select invite from nba.settings'))[0].invite;
  const reg = async (n) => (await q("select public.nba_register($1, 'secret1', $2) r", n, invite))[0].r.token;
  const a = await reg('Вася'), b = await reg('Петя');
  const pick = async (t, list) => (await q('select public.nba_teams($1, $2) r', t, JSON.stringify(list)))[0].r;
  const deny = (list, re) => assert.rejects(pick(a, list), (e) => e.code === 'PT400' && re.test(e.message));
  await deny(['LAL', 'GS'], /три разные/); await deny(['LAL', 'LAL', 'GS'], /три разные/); await deny(['LAL', 'GS', 'XXX'], /нет/); await deny(['LAL', 'GS', null], /три разные|нет/); await deny('LAL', /Обнови/); await deny([], /три разные/);
  await assert.rejects(pick('чужой', ['LAL', 'GS', 'BOS']), (e) => e.code === 'PT401');
  await pick(a, Object.keys(TEAMS).slice(0, 3));
  const s = await pick(a, ['NY', 'GS', 'LAL']);
  assert.deepEqual(s.me.teams, ['NY', 'GS', 'LAL']);
  const poll = (await q("select public.nba_poll($1, '{}') r", b))[0].r;
  assert.equal(poll.me.teams, null);
  assert.deepEqual(poll.users.map((u) => u.no_poll), [false, false]);
  assert.deepEqual(poll.users.map((u) => u.teams), [['NY', 'GS', 'LAL'], null]);
  for (const t of Object.keys(TEAMS)) await pick(b, [t, ...['LAL', 'GS', 'BOS'].filter((x) => x !== t).slice(0, 2)]);
});

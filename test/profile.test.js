// Ник и фото: проверка значений, занятые имена, вход по старому имени
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';

const core = readFileSync(new URL('../supabase/1_core.sql', import.meta.url), 'utf8');

test('профиль', async () => {
  const db = new PGlite({ extensions: { pgcrypto } });
  const q = async (s, ...a) => (await db.query(s, a)).rows;
  await db.exec('create role anon; create role authenticated;');
  await db.exec(core);
  await db.exec(core); // повторный запуск безопасен
  const invite = (await q('select invite from nba.settings'))[0].invite;
  const reg = async (n) => (await q("select public.nba_register($1, 'secret1', $2) r", n, invite))[0].r;
  const a = (await reg('Вася')).token, b = (await reg('Петя')).token;
  const save = async (t, nick, face = null) => (await q('select public.nba_profile($1, $2, $3) r', t, nick, face))[0].r;
  const deny = (p, re) => assert.rejects(p, (e) => e.code === 'PT400' && re.test(e.message));
  const jpg = 'data:image/jpeg;base64,/9j/4AAQ';

  let s = await save(a, '  Король Данков ', jpg);
  assert.deepEqual([s.me.name, s.me.login, s.users[0].name, s.faces], ['Король Данков', 'Вася', 'Король Данков', { 1: jpg }]);
  s = await save(a, 'Король Данков'); // фото не трогали
  assert.equal(s.faces[1], jpg);

  // чужой ник и чужое имя для входа заняты, в том числе при регистрации
  await deny(save(b, 'король данков'), /занят/);
  await deny(save(b, 'вася'), /занят/);
  await save(a, 'Данк');
  assert.match((await reg('данк')).error, /занято/);
  for (const bad of ['я', 'x'.repeat(21), '<b>hi</b>', 'a  b', 'a\nb']) await deny(save(a, bad), /Ник/);
  for (const bad of ['https://example.com/a.jpg', 'data:image/svg+xml;base64,AAAA', `${jpg}" onerror="x`, `${jpg}\n`]) await deny(save(a, 'Данк', bad), /фото/);
  await deny(save(a, 'Данк', jpg + 'A'.repeat(30000)), /большое/);

  // вход по имени из регистрации, ник для входа не годится
  const login = async (n) => (await q("select public.nba_login($1, 'secret1') r", n))[0].r;
  assert.ok((await login('Вася')).token);
  assert.ok((await login('Данк')).error);

  s = await save(a, '', '');
  assert.deepEqual([s.me.name, s.faces], ['Вася', {}]);
  await assert.rejects(save('x', 'Кто'), (e) => e.code === 'PT401');
});

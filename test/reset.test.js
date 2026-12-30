// Сброс пароля: временный пароль по имени, затем новый
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';

const core = readFileSync(new URL('../supabase/1_core.sql', import.meta.url), 'utf8');

test('сброс пароля', async () => {
  const db = new PGlite({ extensions: { pgcrypto } });
  const q = async (s, ...a) => (await db.query(s, a)).rows;
  await db.exec('create role anon; create role authenticated;');
  await db.exec(core);
  const invite = (await q('select invite from nba.settings'))[0].invite;
  const call = async (fn, ...a) => (await q(`select public.${fn}(${a.map((_, i) => `$${i + 1}`)}) r`, ...a))[0].r;
  const old = (await call('nba_register', 'Вася', 'secret1', invite)).token;
  await call('nba_register', 'kors', 'secret1', invite);
  await db.exec(core); // повторный запуск безопасен, заодно kors становится админом

  assert.match((await call('nba_reset', 'Никто')).error, /нет/);
  assert.match((await call('nba_reset', 'KORS')).error, /админа/);
  assert.equal((await q("select temp_hash from nba.users where name_key = 'kors'"))[0].temp_hash, null);

  // сброс снимает блокировку входа, старый пароль и вход пока действуют
  for (let i = 0; i < 10; i++) await call('nba_login', 'вася', 'bad');
  assert.match((await call('nba_login', 'вася', 'secret1')).error, /Слишком/);
  const { temp } = await call('nba_reset', ' ВАСЯ ');
  assert.match(temp, /^[0-9a-f]{8}$/);
  assert.ok((await call('nba_login', 'вася', 'secret1')).token);
  assert.equal((await call('nba_state', old)).me.login, 'Вася');

  // временный не пускает на сайт, а ведёт к новому паролю
  assert.deepEqual(await call('nba_login', 'вася', temp), { change: true });
  assert.match((await call('nba_new_password', 'вася', 'bad', 'secret9')).error, /неверный/);
  assert.match((await call('nba_new_password', 'никто', temp, 'secret9')).error, /неверный/);
  assert.match((await call('nba_new_password', 'вася', temp, '123')).error, /минимум/);
  assert.match((await call('nba_new_password', 'вася', temp, temp)).error, /отличный/);
  const fresh = (await call('nba_new_password', 'вася', temp, 'secret9')).token;
  const me = (await call('nba_state', fresh)).me;
  assert.deepEqual([me.login, me.balance], ['Вася', 10000]);
  await assert.rejects(call('nba_state', old), (e) => e.code === 'PT401');
  assert.ok((await call('nba_login', 'вася', 'secret1')).error);
  assert.ok((await call('nba_login', 'вася', 'secret9')).token);
  assert.match((await call('nba_new_password', 'вася', temp, 'secret8')).error, /неверный/); // одноразовый

  // через час временный не действует
  const late = (await call('nba_reset', 'вася')).temp;
  await q("update nba.users set temp_until = now() - interval '1 second' where name_key = 'вася'");
  assert.ok((await call('nba_login', 'вася', late)).error);
  assert.match((await call('nba_new_password', 'вася', late, 'secret8')).error, /устарел/);

  for (let i = 0; i < 3; i++) await call('nba_reset', 'вася');
  assert.match((await call('nba_reset', 'вася')).error, /Слишком/);

  const can = async (f) => (await q("select has_function_privilege('anon', $1, 'execute') r", f))[0].r;
  assert.ok(await can('public.nba_reset(text)') && await can('public.nba_new_password(text,text,text)'));
});

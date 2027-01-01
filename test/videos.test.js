// Видео к матчам: разбор лент, выбор матча, лимит 20, удаление через двое суток, сбои, доступ
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';

const read = (f) => readFileSync(new URL(`../supabase/${f}`, import.meta.url), 'utf8');
const H = 3600e3, OKC = 'UCpXdQhy6kb5CTD8hKlmOL3w', NBA = 'UCWJ2lWNubArHWmf3FIHbfcQ';
let seq = 0;
const item = (title, ago, { short = false, id = `vid${String(++seq).padStart(8, '0')}` } = {}) => `<entry><yt:videoId>${id}</yt:videoId><title>${title.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;')}</title><link rel="alternate" href="https://www.youtube.com/${short ? 'shorts/' : 'watch?v='}${id}"/><published>${new Date(Date.now() - ago * H).toISOString()}</published></entry>`;
const feed = (name, ...items) => `<?xml version="1.0"?><feed><title>${name}</title><author><name>${name}</name></author>${items.join('')}</feed>`;

async function setup() {
  const db = new PGlite({ extensions: { pgcrypto } });
  const q = async (s, ...a) => (await db.query(s, a)).rows;
  await db.exec('create role anon; create role authenticated;'); await db.exec(read('1_core.sql'));
  await db.exec(`create table public.fake (u text primary key, s int, c text); create table public.asked (u text);
    create function extensions.http_set_curlopt(a text, b text) returns boolean language sql as 'select true';
    create function extensions.http_get(p text) returns table (status int, content text) language sql volatile as 'insert into public.asked values (p); select coalesce(max(s), 404), max(c) from public.fake where u = p';`);
  const sql = read('3_videos.sql').replace(/select cron[^\n]*\n/g, ''); await db.exec(sql); await db.exec(sql); // повторный запуск не падает
  const invite = (await q('select invite from nba.settings'))[0].invite, token = (await q("select public.nba_register('Вася', 'secret1', $1) r", invite))[0].r.token;
  const game = (id, ago, home, away) => q("insert into nba.games values ($1, now() - $2::interval, 'in', $3, now())", id, `${ago} hours`, JSON.stringify({ home: { id: `${id}1`, abbr: home[0], name: home[1] }, away: { id: `${id}2`, abbr: away[0], name: away[1] } }));
  const ingest = async (ch, xml, live = false) => (await q('select nba.ingest_videos($1, $2, $3) n', ch, xml, live))[0].n;
  return { db, q, token, game, ingest, list: async (g, t = token) => (await q('select public.nba_videos($1, $2) r', t, g))[0].r,
    put: (u, s, c) => q('insert into fake values ($1, $2, $3) on conflict (u) do update set s = excluded.s, c = excluded.c', `https://www.youtube.com/feeds/videos.xml?${u}`, s, c), run: async () => (await q('select nba.sync_videos() r'))[0].r };
}
const thunder = ['OKC', 'Thunder'], heat = ['MIA', 'Heat'], suns = ['PHX', 'Suns'], knicks = ['NY', 'Knicks'];

test('видео: вид ролика и матч определяются по каналу и названию', async () => {
  const { q, game, ingest, list } = await setup();
  await game('1', 3, thunder, heat); await game('2', 3, suns, knicks); await game('3', 27, thunder, suns);
  await q("insert into nba.players values ('5', 'Luka Doncic', '21', 'G', now()), ('6', 'Devin Booker', '21', 'G', now())");
  await ingest(OKC, feed('Oklahoma City Thunder', item('Dunk & "flex" <3 #nba', 1, { short: true }), item('OKC Thunder vs Miami Heat | Game Highlights', 0.5), item('Coach Daigneault | Postgame Media', 0.2), item('HAPPY NEW YEAR, THUNDER FANS', 1, { short: true }), item('Buy playoff tickets', 1),
    item('Before tip', 4, { short: true }), item('Old win vs Suns highlights', 15), item('Chilling at home', 15)));
  let l = await list('1');
  assert.deepEqual(l.map((v) => [v.kind, v.title]), [['recap', 'OKC Thunder vs Miami Heat | Game Highlights'], ['moment', 'Dunk & "flex" <3 #nba'], ['talk', 'Coach Daigneault | Postgame Media']]);
  assert.equal(l[1].short, true); assert.equal(l[0].channel, 'Oklahoma City Thunder');
  assert.deepEqual((await list('3')).map((v) => v.title), ['Old win vs Suns highlights']); // матч вчера: берём только то, что явно про игру
  await ingest(NBA, feed('NBA', item('HEAT at THUNDER | FULL GAME HIGHLIGHTS', 0.1), item('Luka Dončić (36 PTS) takes over', 0.1), item('Nightly Recap: Heat, Thunder, Suns, Knicks', 0.1), item('Just a great pass', 0.1), item("Devin Booker's 37 PTS", 0.1)));
  l = await list('1'); assert.deepEqual(l.slice(0, 2).map((v) => v.channel), ['Oklahoma City Thunder', 'NBA']); assert.equal(l.length, 4); // канал команды впереди
  assert.deepEqual((await list('2')).map((v) => v.title).sort(), ["Devin Booker's 37 PTS", 'Luka Dončić (36 PTS) takes over']);
});

test('видео: не больше 20, без повторов, эфиры первыми, удаление через двое суток', async () => {
  const { q, token, game, ingest, list, run } = await setup();
  await game('1', 3, thunder, heat);
  const xml = feed('OKC', ...Array.from({ length: 30 }, (_, i) => item(`Play ${i}`, 2 - i / 30, { short: true })));
  await ingest(OKC, xml); await ingest(OKC, xml);
  assert.equal((await q('select count(*)::int n from nba.videos'))[0].n, 30);
  let l = await list('1'); assert.equal(l.length, 20); assert.equal(l[0].title, 'Play 29');
  await ingest(OKC, feed('OKC', item('LIVE: postgame', 0.5)), true); l = await list('1'); assert.equal(l[0].kind, 'live'); assert.equal(l.length, 20);
  await q("update nba.games set start = now() - interval '49 hours'"); await run(); assert.equal((await list('1')).length, 20);
  await q("update nba.games set start = now() - interval '51 hours'"); assert.deepEqual(await list('1'), []);
  await run(); assert.equal((await q('select count(*)::int n from nba.videos'))[0].n, 0);
  assert.equal((await q('select public.nba_state($1) r', token))[0].r.me.balance, 10000);
});

test('видео: расписание запросов, сбой YouTube ничего не стирает, снаружи закрыто', async () => {
  const { db, q, game, put, run, list } = await setup();
  await run(); assert.equal((await q('select count(*)::int n from asked'))[0].n, 0); // матчей нет, YouTube не трогаем
  await game('1', 2, thunder, heat);
  for (const c of await q('select id from nba.channels')) await put(`channel_id=${c.id}`, 200, feed('пусто'));
  await put(`channel_id=${OKC}`, 200, feed('OKC', item('Dunk', 1, { short: true }))); await put(`playlist_id=UULV${OKC.slice(2)}`, 200, feed('OKC', item('LIVE now', 2)));
  for (let i = 0; i < 5; i++) await run();
  const asked = await q('select u, count(*)::int n from asked group by u'); assert.ok(asked.every((x) => x.n === 1)); assert.equal(asked.length, 14); // 2 команды и 5 общих каналов, по две ленты
  assert.equal((await list('1')).length, 2);
  await put(`channel_id=${OKC}`, 500, null); await q("update nba.channels set tried = tried - interval '10 minutes'"); await run(); await run();
  assert.match((await q('select note from nba.channels where id = $1', OKC))[0].note, /500/); assert.equal((await list('1')).length, 2);
  await put(`channel_id=${OKC}`, 200, '<html>consent</html>'); await q("update nba.channels set tried = tried - interval '10 minutes'"); await run(); await run(); assert.equal((await list('1')).length, 2);
  await assert.rejects(list('1', 'x'), (e) => e.code === 'PT401');
  await db.exec('set role anon'); for (const s of ['select * from nba.videos', 'select * from nba.channels', 'select nba.sync_videos()']) await assert.rejects(db.query(s), /permission denied/, s);
  await assert.rejects(list('1', 'x'), (e) => e.code === 'PT401');
});

-- NBA Coins: видео к матчам из открытых лент YouTube. Запускать после 2_sync.sql, можно повторно.
-- Хранятся только номер ролика и название, само видео играет в плеере YouTube. На ставки и монеты ничего здесь не влияет.

-- team: сокращение ESPN у канала команды, null у общих каналов (NBA, NBA Europe, Sky Sport, Prime Video Sport, House of Highlights)
create table if not exists nba.channels (id text primary key, team text, name text, tried timestamptz, live_tried timestamptz, note text);
create table if not exists nba.videos (
  id text not null, game_id text not null references nba.games on delete cascade, channel text not null references nba.channels on delete cascade,
  title text not null, kind text not null check (kind in ('live', 'recap', 'player', 'moment', 'talk')), short boolean not null, pub timestamptz not null, primary key (game_id, id));
alter table nba.channels enable row level security;
alter table nba.videos enable row level security;
insert into nba.channels (id, team) values
  ('UCpfcwELvR1wtcRJ0UxNXHYw', 'ATL'), ('UCMfT9dr6xC_RIWoA9hI0meQ', 'BOS'), ('UCTenKHt0h3VjdMvRWP6Lbvw', 'BKN'),
  ('UCPhFI5lIFnSggz7HgY9UuuQ', 'CHA'), ('UCvZi1jVVZ2yq0k5kkjzmuGw', 'CHI'), ('UCOdS-I1sYkKWhtTjMUWP_TA', 'CLE'),
  ('UCl8hzdP5wVlhuzNG3WCJa1w', 'DEN'), ('UCeYc_OjHs3QNxIjti2whKzg', 'GS'), ('UCUQDCnAwU-35cOo8WCzg6zA', 'IND'),
  ('UCoK6pw3iIVF9WAWnQd3hj-g', 'LAC'), ('UC8CSt-oVqy8pUAoKSApTxQw', 'LAL'), ('UCCK5EpWKYrAmILfaZThCV-Q', 'MEM'),
  ('UC8bZbiKoPNRi3taABIaFeBw', 'MIA'), ('UCRZDEVva3Z8h_Q0VetTgDUA', 'MIL'), ('UCXWDN5NKVFgnPt25CMh98Cg', 'MIN'),
  ('UCadv6liGz5HXd1Dui10rPYw', 'NO'), ('UC0hb8f0OXHEzDrJDUq-YVVw', 'NY'), ('UCpXdQhy6kb5CTD8hKlmOL3w', 'OKC'),
  ('UCxHFH-yfbhUrsWY4prPx3oQ', 'ORL'), ('UC5qJUyng_ezl0TVjVJFqtfQ', 'PHI'), ('UCLxlWVVHz2a8SdCfxzVXzQw', 'PHX'),
  ('UCXk66yyzXo7-2M1BMqLhltQ', 'POR'), ('UCEZHE-0CoHqeL1LGFa2EmQw', 'SA'), ('UCv9iSdeI9IzWfV8yTDsMYWA', 'UTAH'),
  ('UChvzoBPvORuNGtHTMzjUsIQ', 'WSH'), ('UCZywaCS_y9YOSSAC9z3dIeg', 'DAL'), ('UCtcSBo9EzOtXHxiPhU6RN8A', 'DET'),
  ('UCVD7l69MVGFq_wzQvbk9HbQ', 'HOU'), ('UCSgFigczGdNMilV1K23JgUQ', 'SAC'), ('UCYBFE432C2AmNRDGEXE4uVg', 'TOR'),
  ('UCWJ2lWNubArHWmf3FIHbfcQ', null), ('UCbOixsLe8WLQXiIHTUTMAeQ', null), ('UCuOwl-VgqBHOzR8hWnonBcA', null),
  ('UCK2izXoHvraUFaPMU5B7vMQ', null), ('UCqQo7ewe87aYAe7ub5UqXMw', null)
on conflict (id) do update set team = excluded.team;

create or replace function nba.plain(s text) returns text language sql immutable set search_path = '' as $$
  select lower(translate(s, 'áàâäãåčćçđéèêëěíìîïłñńňóòôöõøřšśşťúùûüůýžźżÁÀÂÄÃÅČĆÇĐÉÈÊËĚÍÌÎÏŁÑŃŇÓÒÔÖÕØŘŠŚŞŤÚÙÛÜŮÝŽŹŻ’', 'aaaaaacccdeeeeeiiiilnnnoooooorsssttuuuuuyzzzaaaaaacccdeeeeeiiiilnnnoooooorssstuuuuuyzzz'''))
$$;
-- Названа ли команда: по имени ESPN или привычному сокращению
create or replace function nba.names_team(t text, name text) returns boolean language sql immutable set search_path = '' as $$
  select t ~ ('\m(' || case nba.plain(name) when 'timberwolves' then 'timberwolves|wolves' when 'cavaliers' then 'cavaliers|cavs' when 'mavericks' then 'mavericks|mavs' when '76ers' then '76ers|sixers'
    when 'trail blazers' then 'blazers' when 'thunder' then 'thunder|okc' else regexp_replace(nba.plain(name), '[^a-z0-9 ]', '', 'g') end || ')\M')
$$;

-- Что это за ролик. null: к игре не относится (подкаст, поздравление, реклама билетов)
create or replace function nba.video_kind(p_title text, p_short boolean) returns text language sql immutable set search_path = '' as $$
  select case
    when t ~ 'podcast|tribute|thank you|legend|giveaway|\mbaby\M|pregame|bobblehead|ticket|trivia|birthday|happy new year|throwback|vault|mic''d|top \d+ plays|nightly recap|plays of the|of 20\d\d|\mfan\M|watchlist|\mtraded?\M|merch|\mpractice|shootaround|weekly|fantasy|outfit|\mpov\M|mascot|dancer|community|anniversar|introduc|season ticket' then null
    when t ~ 'interview|press conf|media avail|postgame media|postgame sound|post-?\s?game|presser|\mtalks (about|on)\M|\mspeaks (about|on)\M' and t !~ 'highlight' then 'talk'
    when p_short then 'moment'
    when t ~ '\d+[ -]?(pts|points)|(season|career)-high|triple-double|double-double|performance|player highlights' then 'player'
    when t ~ 'game highlights|nba[ -]highlight|^highlights|highlight-video|recap|\m(fall|falls) to\M|\m(beat|defeat)s?\M|highlights:' then 'recap'
    when t ~ 'highlights' then 'player' else 'moment' end
  from (select nba.plain(regexp_replace(p_title, '#\S+', '', 'g')) t) q
$$;

-- К какому матчу относится ролик. Канал команды: её матч, который шёл при публикации. Общий канал: в названии обе команды
-- или полное имя игрока. Если ясности нет, ролик не берём
create or replace function nba.video_game(p_team text, p_title text, p_live boolean, p_pub timestamptz) returns text language plpgsql stable set search_path = '' as $$
declare t text := nba.plain(p_title); r text[];
begin
  if p_team is not null then
    return (select g.id from nba.games g where p_team in (g.data #>> '{home,abbr}', g.data #>> '{away,abbr}')
      and case when p_live then g.start between p_pub - interval '4 hours' and p_pub + interval '3 hours'
        else g.start <= p_pub and (g.start > p_pub - interval '5 hours'
          or g.start > p_pub - interval '20 hours' and t ~ 'highlight|recap|post-?\s?game|interview|media avail|press conf|\mvs\M|\d+ ?(pts|points)|\m(win|beat|defeat)\M') end
      order by g.start desc limit 1);
  end if;
  select array_agg(g.id order by g.start desc) into r from nba.games g where nba.names_team(t, g.data #>> '{home,name}') and nba.names_team(t, g.data #>> '{away,name}')
    and case when p_live then g.start between p_pub - interval '4 hours' and p_pub + interval '3 hours' else g.start between p_pub - interval '30 hours' and p_pub end;
  if r is not null or p_live then return r[1]; end if;
  select array_agg(distinct g.id) into r from nba.players p join nba.games g on p.team_id in (g.data #>> '{home,id}', g.data #>> '{away,id}')
    where g.start between p_pub - interval '14 hours' and p_pub and position(' ' in p.name) > 0
      and position(' ' || nba.plain(p.name) || ' ' in ' ' || regexp_replace(regexp_replace(t, '''s\M', '', 'g'), '[^a-z0-9.''-]+', ' ', 'g') || ' ') > 0;
  return case when cardinality(r) = 1 then r[1] end;
end $$;

-- Разбор ленты канала. Возвращает, сколько роликов подошло
create or replace function nba.ingest_videos(p_channel text, p_xml text, p_live boolean) returns int language plpgsql set search_path = '' as $$
declare c nba.channels; e text; v_id text; v_title text; v_pub timestamptz; v_short boolean; v_kind text; v_game text; n int := 0;
begin
  select * into c from nba.channels where id = p_channel;
  if c.id is null or p_xml !~ '<feed' then raise exception 'YouTube вернул неожиданный ответ'; end if;
  update nba.channels set name = coalesce(nba.unxml(substring(p_xml from '<author>\s*<name>([^<]*)<')), name) where id = c.id;
  for e in select x from regexp_split_to_table(p_xml, '<entry>') with ordinality q(x, i) where i > 1 loop
    begin
      v_id := substring(e from '<yt:videoId>([A-Za-z0-9_-]{11})<'); v_title := left(nba.unxml(substring(e from '<title>([^<]*)<')), 200);
      v_pub := substring(e from '<published>([^<]*)<')::timestamptz; v_short := e ~ 'youtube\.com/shorts/';
      if v_id is null or v_title is null or v_pub is null or v_pub < clock_timestamp() - interval '50 hours' then continue; end if;
      v_kind := nba.video_kind(v_title, v_short);
      if v_kind is null then continue; end if;
      v_game := nba.video_game(c.team, v_title, p_live, v_pub);
      if v_game is null or (select start from nba.games where id = v_game) < clock_timestamp() - interval '50 hours' then continue; end if;
      insert into nba.videos values (v_id, v_game, c.id, v_title, case when p_live then 'live' else v_kind end, v_short, v_pub)
        on conflict (game_id, id) do update set title = excluded.title, kind = case when nba.videos.kind = 'live' then 'live' else excluded.kind end;
      n := n + 1;
    exception when others then raise warning 'Пропущен ролик %: %', v_id, sqlerrm;
    end;
  end loop;
  return n;
end $$;
create or replace function nba.unxml(s text) returns text language sql immutable set search_path = '' as $$
  select replace(replace(replace(replace(replace(s, '&lt;', '<'), '&gt;', '>'), '&quot;', '"'), '&#39;', ''''), '&amp;', '&')
$$;

-- Раз в минуту, не больше шести лент за раз. Пока матч идёт, лента канала читается раз в 7 минут, потом раз в полчаса.
-- Прямые эфиры у YouTube в отдельной ленте, её смотрим только вокруг матча. Через двое суток после матча (начало + 50 часов) видео удаляются
create or replace function nba.sync_videos() returns text language plpgsql set search_path = '' as $$
declare x record; r record; n int := 0; bad int := 0; now_ timestamptz := clock_timestamp();
begin
  if not pg_try_advisory_xact_lock(727003) then return 'уже выполняется'; end if;
  delete from nba.videos v using nba.games g where g.id = v.game_id and g.start < now_ - interval '50 hours';
  for x in with c as (select c.*, max(g.start) filter (where g.start <= now_) last, bool_or(g.start between now_ - interval '5 hours' and now_ + interval '45 minutes') hot
             from nba.channels c join nba.games g on g.start between now_ - interval '30 hours' and now_ + interval '45 minutes' and (c.team is null or c.team in (g.data #>> '{home,abbr}', g.data #>> '{away,abbr}')) group by c.id),
           due as (select id, false live, tried t from c where last is not null and (tried is null or tried < now_ - case when hot then interval '7 minutes' else interval '30 minutes' end)
             union all select id, true, live_tried from c where hot and (live_tried is null or live_tried < now_ - interval '15 minutes'))
           select * from due order by t nulls first, live limit 6 loop
    if x.live then update nba.channels set live_tried = now_ where id = x.id; else update nba.channels set tried = now_ where id = x.id; end if;
    begin
      perform extensions.http_set_curlopt('CURLOPT_TIMEOUT_MS', '6000');
      select status, content into r from extensions.http_get('https://www.youtube.com/feeds/videos.xml?' || case when x.live then 'playlist_id=UULV' || substr(x.id, 3) else 'channel_id=' || x.id end);
      if x.live and r.status = 404 then continue; end if; -- эфиров у канала нет
      if r.status is distinct from 200 then raise exception 'YouTube ответил %', r.status; end if;
      n := n + nba.ingest_videos(x.id, r.content, x.live);
      update nba.channels set note = null where id = x.id;
    exception when others then bad := bad + 1; update nba.channels set note = sqlerrm where id = x.id;
    end;
  end loop;
  return format('роликов: %s, ошибок: %s', n, bad);
end $$;

-- До 20 роликов матча: эфиры, обзоры, лучшие игроки, моменты, интервью. Внутри вида сначала каналы команд (обзоры лиги и ТВ часто закрыты по странам), потом свежие
create or replace function public.nba_videos(p_token text, p_game text) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform nba.auth(p_token);
  return (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'title', title, 'kind', kind, 'short', short, 'at', nba.ms(pub), 'channel', name) order by o, common, pub desc, id), '[]') from (
    select v.*, c.name, array_position(array['live', 'recap', 'player', 'moment', 'talk'], v.kind) o, c.team is null common from nba.videos v join nba.channels c on c.id = v.channel join nba.games g on g.id = v.game_id
    where v.game_id = p_game and g.start > clock_timestamp() - interval '50 hours' order by o, common, v.pub desc, v.id limit 20) q);
end $$;

revoke all on nba.channels, nba.videos from public;
revoke all on function nba.plain(text), nba.names_team(text, text), nba.video_kind(text, boolean), nba.video_game(text, text, boolean, timestamptz), nba.ingest_videos(text, text, boolean), nba.unxml(text), nba.sync_videos() from public;
revoke all on function public.nba_videos(text, text) from public;
do $$ declare r text; begin
  foreach r in array array['anon', 'authenticated'] loop
    if exists (select 1 from pg_roles where rolname = r) then execute format('grant execute on function public.nba_videos(text, text) to %I', r); end if;
  end loop;
end $$;

select cron.schedule('nba-videos', '* * * * *', 'select nba.sync_videos()');

select nba.sync_videos() as "Видео";

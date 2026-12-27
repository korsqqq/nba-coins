-- NBA Coins: загрузка матчей из ESPN по расписанию прямо из базы. Запускать после 1_core.sql.
create extension if not exists http with schema extensions;
create extension if not exists pg_cron;

create or replace function nba.fetch_day(d text) returns int language plpgsql set search_path = '' as $$
declare r record;
begin
  perform extensions.http_set_curlopt('CURLOPT_TIMEOUT_MS', '15000');
  select status, content into r from extensions.http_get('https://site.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard?dates=' || d);
  if r.status <> 200 then raise exception 'ESPN ответил %', r.status; end if;
  return nba.ingest(r.content::jsonb);
end $$;

-- Каждые 20 секунд: идущие матчи и проверка лайв-ставок. Раз в 5 минут: все ближайшие дни и дни нерассчитанных ставок.
create or replace function nba.sync() returns text language plpgsql set search_path = '' as $$
declare d text; ok text[] := '{}'; err text; is_full boolean; days text[];
begin
  if not pg_try_advisory_xact_lock(727001) then return 'уже выполняется'; end if;
  select last_full is null or clock_timestamp() - last_full > interval '290 seconds' into is_full from nba.settings;
  select array_agg(distinct x) into days from (
    select to_char(start at time zone 'America/New_York', 'YYYYMMDD') x from nba.games
      where state <> 'post' and start between clock_timestamp() - interval '6 hours' and clock_timestamp()
    union all select to_char((clock_timestamp() at time zone 'America/New_York') + i * interval '1 day', 'YYYYMMDD') from generate_series(-1, 3) i where is_full
    union all select to_char(g.start at time zone 'America/New_York', 'YYYYMMDD') from nba.legs l join nba.games g on g.id = l.game_id where is_full and l.status = 'pending') q;
  foreach d in array coalesce(days, '{}') loop
    begin perform nba.fetch_day(d); ok := ok || d;
    exception when others then err := d || ': ' || sqlerrm;
    end;
  end loop;
  if days is not null then
    update nba.settings set sync_error = err,
      last_sync = case when cardinality(ok) > 0 then clock_timestamp() else last_sync end,
      last_full = case when is_full and err is null then clock_timestamp() else last_full end;
  end if;
  perform nba.confirm();
  perform nba.settle(ok);
  return format('дней загружено: %s, ошибка: %s', cardinality(ok), coalesce(err, 'нет'));
end $$;

-- Адрес, ответ в jsonb. 404 у линии на игроков значит «линии нет», остальное кроме 200 ошибка
create or replace function nba.fetch_json(u text) returns jsonb language plpgsql set search_path = '' as $$
declare r record;
begin
  perform extensions.http_set_curlopt('CURLOPT_TIMEOUT_MS', '15000');
  select status, content into r from extensions.http_get(u);
  if r.status = 404 and u like '%/propBets?%' then return '{"items": []}'; end if;
  if r.status is distinct from 200 then raise exception 'ESPN ответил %', r.status; end if;
  return r.content::jsonb;
end $$;
create or replace function nba.fetch_props(g text) returns int language plpgsql set search_path = '' as $$
declare p jsonb; items jsonb := '[]'; i int := 1; pages int := 1;
begin
  while i <= pages loop
    p := nba.fetch_json(format('https://sports.core.api.espn.com/v2/sports/basketball/leagues/nba/events/%s/competitions/%s/odds/100/propBets?limit=1000&page=%s', g, g, i));
    if jsonb_typeof(p -> 'items') is distinct from 'array' then raise exception 'ESPN вернул неожиданный формат линии'; end if;
    items := items || (p -> 'items'); pages := least(coalesce((p ->> 'pageCount')::int, 1), 6); i := i + 1;
  end loop;
  return nba.ingest_props(g, items);
end $$;

-- Ставки на игроков, раз в минуту и отдельно от матчей, чтобы не задерживать лайв. За раз не больше трёх матчей:
-- линия каждого обновляется раз в 5 минут в последний час и раз в 9 минут до этого. Плюс статистика матчей с нерассчитанными ставками.
create or replace function nba.sync_props() returns text language plpgsql set search_path = '' as $$
declare x record; n int := 0; bad int := 0; err text;
begin
  if not pg_try_advisory_xact_lock(727002) then return 'уже выполняется'; end if;
  for x in select distinct t.id from nba.games g cross join lateral (values (g.data #>> '{home,id}'), (g.data #>> '{away,id}')) t(id) left join nba.rosters r on r.team_id = t.id left join nba.prop_feed f on f.game_id = g.id
           where g.state = 'pre' and g.start between clock_timestamp() and clock_timestamp() + interval '24 hours' and t.id ~ '^[0-9]+$' and (r.tried is null or r.tried < clock_timestamp() - interval '10 minutes')
             and (r.fetched is null or r.fetched < clock_timestamp() - interval '24 hours' or f.unknown > 0 and r.fetched < clock_timestamp() - interval '2 hours') limit 6 loop
    begin perform nba.ingest_roster(x.id, nba.fetch_json('https://site.api.espn.com/apis/site/v2/sports/basketball/nba/teams/' || x.id || '/roster')); n := n + 1;
    exception when others then bad := bad + 1; err := sqlerrm;
      insert into nba.rosters values (x.id, null, clock_timestamp()) on conflict (team_id) do update set tried = excluded.tried;
    end;
  end loop;
  for x in select g.id from nba.games g left join nba.prop_feed f on f.game_id = g.id
           where g.state = 'pre' and g.id ~ '^[0-9]+$' and g.start between clock_timestamp() and clock_timestamp() + interval '24 hours'
             and exists (select 1 from nba.rosters r where r.team_id = g.data #>> '{home,id}' and r.fetched is not null) and exists (select 1 from nba.rosters r where r.team_id = g.data #>> '{away,id}' and r.fetched is not null)
             and (f.tried is null or f.tried < clock_timestamp() - case when g.start < clock_timestamp() + interval '1 hour' then interval '290 seconds' else interval '530 seconds' end)
           order by f.tried nulls first, g.start limit 3 loop
    begin perform nba.fetch_props(x.id); n := n + 1;
    exception when others then bad := bad + 1; err := sqlerrm;
      insert into nba.prop_feed values (x.id, null, clock_timestamp(), 0, err) on conflict (game_id) do update set tried = excluded.tried, note = excluded.note;
    end;
  end loop;
  for x in select g.id from nba.games g left join nba.boxes o on o.game_id = g.id
           where g.state = 'post' and (g.data ->> 'completed')::boolean and g.id ~ '^[0-9]+$' and not coalesce(o.final, false)
             and exists (select 1 from nba.legs l where l.game_id = g.id and l.player_id is not null and l.status = 'pending')
             and (o.tried is null or o.tried < clock_timestamp() - case when g.start < clock_timestamp() - interval '1 day' then interval '1 hour' else interval '5 minutes' end)
           order by o.tried nulls first limit 4 loop
    begin perform nba.ingest_box(x.id, nba.fetch_json('https://site.api.espn.com/apis/site/v2/sports/basketball/nba/summary?event=' || x.id)); n := n + 1;
    exception when others then bad := bad + 1; err := sqlerrm;
      insert into nba.boxes (game_id, tried, note) values (x.id, clock_timestamp(), err) on conflict (game_id) do update set tried = excluded.tried, note = excluded.note;
    end;
  end loop;
  delete from nba.props p using nba.games g where g.id = p.game_id and g.state <> 'pre';
  return format('загружено: %s, ошибок: %s %s', n, bad, coalesce(err, ''));
end $$;
revoke all on function nba.fetch_day(text), nba.sync(), nba.fetch_json(text), nba.fetch_props(text), nba.sync_props() from public;

select cron.schedule('nba-sync', '20 seconds', 'select nba.sync()');
select cron.schedule('nba-props', '* * * * *', 'select nba.sync_props()');
select cron.schedule('nba-clean', '17 4 * * *', $$delete from cron.job_run_details where end_time < now() - interval '2 days'$$);

select nba.sync();

select coalesce((select sync_error from nba.settings), 'работает') as "ESPN",
  (select count(*) from nba.games) as "Матчей в базе",
  (select count(*) from nba.games where data -> 'odds' ->> 'ml' is not null) as "С коэффициентами",
  (select invite from nba.settings) as "Код приглашения";

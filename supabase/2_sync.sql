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
revoke all on function nba.fetch_day(text), nba.sync() from public;

select cron.schedule('nba-sync', '20 seconds', 'select nba.sync()');
select cron.schedule('nba-clean', '17 4 * * *', $$delete from cron.job_run_details where end_time < now() - interval '2 days'$$);

select nba.sync();

select coalesce((select sync_error from nba.settings), 'работает') as "ESPN",
  (select count(*) from nba.games) as "Матчей в базе",
  (select count(*) from nba.games where data -> 'odds' ->> 'ml' is not null) as "С коэффициентами",
  (select invite from nba.settings) as "Код приглашения";

-- NBA Coins: таблицы и правила. Скрипт можно запускать повторно, данные сохраняются.
-- Всё лежит в закрытой схеме nba. Снаружи доступны только функции nba_* из схемы public.
create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;
create schema if not exists nba;
revoke all on schema nba from public;

create table if not exists nba.settings (
  id boolean primary key default true check (id),
  start_bonus int not null default 100,
  topup_code text not null default 'KORS100',
  topup_amount int not null default 100,
  topup_below int not null default 10,
  max_users int not null default 10,
  invite text not null default encode(extensions.gen_random_bytes(5), 'hex'),
  last_sync timestamptz, last_full timestamptz, sync_error text);
insert into nba.settings default values on conflict do nothing;

create table if not exists nba.users (
  id bigint generated always as identity primary key,
  name text not null, name_key text not null unique, hash text not null,
  created timestamptz not null default clock_timestamp());
-- nick: показывается вместо имени, вход остаётся по name. avatar: маленькая картинка прямо в базе (data:image)
alter table nba.users add column if not exists nick text;
alter table nba.users add column if not exists avatar text;
create unique index if not exists users_nick on nba.users (lower(nick));
-- official: официальное имя, его задаёт админ, игрок сам изменить не может. Админ: аккаунт с именем для входа kors
alter table nba.users add column if not exists official text;
alter table nba.users add column if not exists admin boolean not null default false;
-- teams: три любимые команды по порядку, null = ещё не выбирал
alter table nba.users add column if not exists teams text[];
-- limits: личные правила ставок, null = обычные. Задаются только в SQL Editor: {"stake": 10 (ровно столько евро), "single": true (без экспрессов), "day": 3 (ставок за 24 часа)}
alter table nba.users add column if not exists limits jsonb;
-- no_poll: не участвует в результатах голосования за любимые команды. Задаётся только в SQL Editor, цвета сайта у него работают как у всех
alter table nba.users add column if not exists no_poll boolean not null default false;
create unique index if not exists users_official on nba.users (lower(official));
update nba.users set admin = true where name_key = 'kors' and not admin;
-- Сброс пароля: временный пароль живёт час рядом с обычным, обычный действует, пока не задан новый
alter table nba.users add column if not exists temp_hash text;
alter table nba.users add column if not exists temp_until timestamptz;
-- Прогнозы на сезон и голосование за лучших по позициям, без денег. key: вопрос (список в nba.check_pick), pick: список команд ["LAL"] или игрок [{"id", "name", "team"}].
-- user_id null: итог, его вносит админ, по нему считаются очки. round: тур, после его закрытия выбор остаётся навсегда. 0: голосование и итоги, они без туров.
create table if not exists nba.forecasts (key text not null, user_id bigint references nba.users on delete cascade, pick jsonb not null, updated timestamptz not null default now());
alter table nba.forecasts enable row level security;
alter table nba.forecasts add column if not exists round int not null default 0;
update nba.forecasts set round = 1 where round = 0 and user_id is not null and key not like 'as\_%'; -- сделанные до появления туров
alter table nba.forecasts drop constraint if exists forecasts_key_user_id_key;
create unique index if not exists forecasts_one on nba.forecasts (key, user_id, round) nulls not distinct;
alter table nba.settings drop column if exists forecast_until;
-- туры прогнозов на сезон: выбор принимается только с opens до closes
create table if not exists nba.rounds (n int primary key check (n > 0), opens timestamptz not null, closes timestamptz not null check (closes > opens));
alter table nba.rounds enable row level security;
insert into nba.rounds values (1, '2026-12-25 00:00+01', '2027-01-05 23:59+01'), (2, '2027-02-01 00:00+01', '2027-02-10 23:59+01'),
  (3, '2027-03-08 00:00+01', '2027-03-15 23:59+01'), (4, '2027-04-03 00:00+02', '2027-04-10 23:59+02') on conflict do nothing;
create table if not exists nba.sessions (
  token_hash text primary key,
  user_id bigint not null references nba.users on delete cascade,
  expires timestamptz not null);
create table if not exists nba.attempts (key text not null, at timestamptz not null default clock_timestamp());
create index if not exists attempts_key on nba.attempts (key, at);
create table if not exists nba.games (
  id text primary key, start timestamptz not null, state text not null,
  data jsonb not null, updated timestamptz not null);
-- pre: ожидаемый перевес хозяев по последней форе перед матчем, из него считается лайв
alter table nba.games add column if not exists pre numeric;
create index if not exists games_start on nba.games (start);
-- Купон: одна ставка (ординар) или экспресс. odds: общий коэффициент * 100
create table if not exists nba.bets (
  id bigint generated always as identity primary key,
  user_id bigint not null references nba.users,
  odds int not null check (odds > 100), stake int not null check (stake > 0),
  status text not null default 'pending' check (status in ('pending', 'won', 'lost', 'push')),
  payout bigint not null default 0, placed timestamptz not null, settled timestamptz, req_key uuid);
create unique index if not exists bets_req on nba.bets (user_id, req_key);
-- События купона: у ординара одно, у экспресса несколько
create table if not exists nba.legs (
  bet_id bigint not null references nba.bets on delete cascade,
  game_id text not null references nba.games,
  market text not null check (market in ('ml', 'spread', 'total')),
  side text not null check (side in ('home', 'away', 'over', 'under')),
  line numeric, odds int not null check (odds > 100),
  status text not null default 'pending' check (status in ('pending', 'won', 'lost', 'push')),
  primary key (bet_id, game_id));
create index if not exists legs_pending on nba.legs (game_id) where status = 'pending';
-- Переезд со старой схемы, где событие хранилось прямо в bets
do $$ begin
  if exists (select 1 from information_schema.columns where table_schema = 'nba' and table_name = 'bets' and column_name = 'game_id') then
    insert into nba.legs select id, game_id, market, side, line, odds, status from nba.bets on conflict do nothing;
    alter table nba.bets drop column game_id, drop column market, drop column side, drop column line;
  end if;
end $$;
-- Суммы в центах. Баланс = сумма журнала, unique не даёт провести операцию дважды.
create table if not exists nba.ledger (
  id bigint generated always as identity primary key,
  user_id bigint not null references nba.users,
  kind text not null check (kind in ('start', 'topup', 'stake', 'payout')), ref text not null,
  amount bigint not null, at timestamptz not null default clock_timestamp(),
  unique (user_id, kind, ref));

-- Лайв: check = ждёт проверки по новому счёту, void = отменена, деньги вернулись. removed = игрок удалил сам, на сайте не видна
alter table nba.bets add column if not exists live boolean not null default false;
alter table nba.bets drop constraint if exists bets_status_check;
alter table nba.bets add constraint bets_status_check check (status in ('check', 'pending', 'won', 'lost', 'push', 'void', 'removed'));

-- Ставки на игроков. Кто, условия и исходный рынок записываются в событие и больше не меняются. actual: сколько набрал на самом деле
alter table nba.legs add column if not exists player_id text;
alter table nba.legs add column if not exists player text;
alter table nba.legs add column if not exists source text;
alter table nba.legs add column if not exists actual numeric;
alter table nba.legs drop constraint if exists legs_market_check;
alter table nba.legs drop constraint if exists legs_side_check;
alter table nba.legs drop constraint if exists legs_kind_check;
alter table nba.legs add constraint legs_kind_check check (case when player_id is null
  then market in ('ml', 'spread', 'total') and side in ('home', 'away', 'over', 'under')
  else player is not null and market in ('pts', 'reb', 'ast', 'tpm', 'stl', 'blk', 'pra', 'pr', 'pa', 'ra', 'dd', 'td') and side in ('over', 'under', 'atleast', 'yes') and (side = 'yes') = (line is null) end);
create table if not exists nba.players (id text primary key, name text not null, team_id text, pos text, updated timestamptz not null);
create table if not exists nba.rosters (team_id text primary key, fetched timestamptz, tried timestamptz not null);
-- Текущая линия на игроков, одна таблица на все показатели. source: рынок в том виде, как его назвал ESPN. line = 0 у дабл-дабла и трипл-дабла
create table if not exists nba.props (
  game_id text not null references nba.games on delete cascade, player_id text not null references nba.players,
  market text not null, side text not null check (side in ('over', 'under', 'atleast', 'yes')), line numeric not null,
  odds int not null check (odds > 100), main boolean not null, source text not null, updated timestamptz not null,
  primary key (game_id, player_id, market, side, line));
-- Когда линию матча последний раз удалось получить. От fetched зависит приём ставок
create table if not exists nba.prop_feed (game_id text primary key references nba.games on delete cascade, fetched timestamptz, tried timestamptz not null, unknown int not null default 0, note text);
-- Итоговая статистика игроков матча. final: два одинаковых полных ответа с перерывом не меньше 10 минут
create table if not exists nba.boxes (game_id text primary key references nba.games on delete cascade, stats jsonb, seen timestamptz, tried timestamptz not null, final boolean not null default false, note text);

-- Второй рубеж: RLS без единой политики запрещает прямой доступ любым внешним ролям
do $$ declare t text; begin
  foreach t in array array['settings','users','sessions','attempts','games','bets','legs','ledger','players','rosters','props','prop_feed','boxes'] loop
    execute format('alter table nba.%I enable row level security', t);
  end loop;
end $$;

-- ---------- разбор данных ESPN ----------
create or replace function nba.to_odds(a text) returns int language plpgsql immutable set search_path = '' as $$
declare s text := upper(trim(coalesce(a, ''))); n numeric;
begin
  if s in ('EVEN', 'EV') then return 200; end if;
  if s !~ '^[+-]?[0-9]+(\.[0-9]+)?$' then return null; end if;
  n := s::numeric;
  if abs(n) < 100 then return null; end if;
  return round((case when n > 0 then 1 + n / 100 else 1 + 100 / -n end) * 100);
end $$;

create or replace function nba.to_line(a text) returns numeric language plpgsql immutable set search_path = '' as $$
declare s text := regexp_replace(trim(coalesce(a, '')), '^[ouOU]', '');
begin
  if lower(s) in ('pk', 'even') then return 0; end if;
  if s !~ '^[+-]?[0-9]+(\.[0-9]+)?$' then return null; end if;
  return trim_scale(s::numeric);
end $$;

create or replace function nba.parse_odds(o jsonb) returns jsonb language plpgsql immutable set search_path = '' as $$
declare r jsonb := '{}'; a int; b int; la numeric; lb numeric;
begin
  a := nba.to_odds(o #>> '{moneyline,home,close,odds}'); b := nba.to_odds(o #>> '{moneyline,away,close,odds}');
  if a is not null and b is not null then
    r := r || jsonb_build_object('ml', jsonb_build_object('home', jsonb_build_object('odds', a, 'line', null), 'away', jsonb_build_object('odds', b, 'line', null)));
  end if;
  a := nba.to_odds(o #>> '{pointSpread,home,close,odds}'); b := nba.to_odds(o #>> '{pointSpread,away,close,odds}');
  la := nba.to_line(o #>> '{pointSpread,home,close,line}'); lb := nba.to_line(o #>> '{pointSpread,away,close,line}');
  if a is not null and b is not null and la + lb = 0 then
    r := r || jsonb_build_object('spread', jsonb_build_object('home', jsonb_build_object('odds', a, 'line', la), 'away', jsonb_build_object('odds', b, 'line', lb)));
  end if;
  a := nba.to_odds(o #>> '{total,over,close,odds}'); b := nba.to_odds(o #>> '{total,under,close,odds}');
  la := nba.to_line(o #>> '{total,over,close,line}'); lb := nba.to_line(o #>> '{total,under,close,line}');
  if a is not null and b is not null and la > 0 and la = lb then
    r := r || jsonb_build_object('total', jsonb_build_object('over', jsonb_build_object('odds', a, 'line', la), 'under', jsonb_build_object('odds', b, 'line', lb)));
  end if;
  return nullif(r, '{}'::jsonb);
end $$;

-- ---------- лайв: расчётные коэффициенты ----------
create or replace function nba.phi(z float8) returns float8 language sql immutable set search_path = '' as $$
  select case when z < 0 then 1 - q else q end from (
    select 1 - exp(-z * z / 2) / 2 * t * (0.254829592 + t * (-0.284496736 + t * (1.421413741 + t * (-1.453152027 + t * 1.061405429)))) q
    from (select 1 / (1 + 0.3275911 * abs(z) / sqrt(2::float8)) t) a) b
$$;

-- Вероятность, что ставка зайдёт. diff: перевес хозяев сейчас, mins: минут до конца, pre: ожидаемый перевес до матча.
-- Разброс 17 очков на матч подобран на 195 матчах НБА (ноябрь-декабрь 2026).
create or replace function nba.live_p(diff int, mins numeric, pre numeric, side text, line numeric) returns float8 language sql immutable set search_path = '' as $$
  select case when mins > 0 and pre is not null and side in ('home', 'away') then
    nba.phi((case side when 'home' then 1 else -1 end * (diff + pre * mins / 48) + coalesce(line, 0))::float8 / (17 * sqrt(mins::float8 / 48))) end
$$;

-- Линия с маржой 5%. За 5 минут до конца и в овертайме приём закрыт.
create or replace function nba.live_odds(diff int, mins numeric, pre numeric) returns jsonb language plpgsql immutable set search_path = '' as $$
declare r jsonb := '{"live": true}'; l numeric; p float8;
begin
  if mins is null or pre is null or diff is null or mins < 5 then return null; end if;
  p := nba.live_p(diff, mins, pre, 'home', null);
  if p between 0.03 and 0.97 then
    r := r || jsonb_build_object('ml', jsonb_build_object('home', jsonb_build_object('odds', floor(100 / (p * 1.05))::int, 'line', null),
      'away', jsonb_build_object('odds', floor(100 / ((1 - p) * 1.05))::int, 'line', null)));
  end if;
  l := -(floor(diff + pre * mins / 48) + 0.5); -- фора с половинкой, чтобы не было возвратов
  p := nba.live_p(diff, mins, pre, 'home', l);
  return r || jsonb_build_object('spread', jsonb_build_object('home', jsonb_build_object('odds', floor(100 / (p * 1.05))::int, 'line', l),
    'away', jsonb_build_object('odds', floor(100 / ((1 - p) * 1.05))::int, 'line', -l)));
end $$;

create or replace function nba.parse_team(c jsonb, w text) returns jsonb language sql immutable set search_path = '' as $$
  select jsonb_build_object('name', coalesce(x #>> '{team,shortDisplayName}', x #>> '{team,displayName}'),
    'id', x #>> '{team,id}', 'abbr', x #>> '{team,abbreviation}', 'logo', x #>> '{team,logo}',
    'color', case when x #>> '{team,color}' ~ '^[0-9A-Fa-f]{6}$' then x #>> '{team,color}' end,
    'score', case when x ->> 'score' ~ '^[0-9]+$' then (x ->> 'score')::int end)
  from jsonb_array_elements(c -> 'competitors') x where x ->> 'homeAway' = w limit 1
$$;

create or replace function nba.ingest(p jsonb) returns int language plpgsql set search_path = '' as $$
declare e jsonb; c jsonb; t jsonb; g jsonb; n int := 0; v_pre numeric; mins numeric;
begin
  if jsonb_typeof(p -> 'events') is distinct from 'array' then raise exception 'ESPN вернул неожиданный формат'; end if;
  for e in select * from jsonb_array_elements(p -> 'events') loop
    begin
      c := e #> '{competitions,0}'; t := e #> '{status,type}';
      g := jsonb_build_object('id', e ->> 'id', 'state', t ->> 'state', 'status', t ->> 'name',
        'completed', coalesce((t ->> 'completed')::boolean, false), 'detail', coalesce(t ->> 'shortDetail', ''),
        'home', nba.parse_team(c, 'home'), 'away', nba.parse_team(c, 'away'),
        'odds', case when t ->> 'state' = 'pre' then nba.parse_odds(c #> '{odds,0}') end);
      if g #>> '{home,name}' is null or g #>> '{away,name}' is null then continue; end if;
      v_pre := -(g #>> '{odds,spread,home,line}')::numeric;
      if t ->> 'state' = 'in' then
        select pre into v_pre from nba.games where id = e ->> 'id';
        mins := case when (e #>> '{status,period}')::int between 1 and 4 then (4 - (e #>> '{status,period}')::int) * 12 + (e #>> '{status,clock}')::numeric / 60 end;
        g := g || jsonb_build_object('left', mins, 'odds', nba.live_odds((g #>> '{home,score}')::int - (g #>> '{away,score}')::int, mins, v_pre));
      end if;
      insert into nba.games (id, start, state, data, updated, pre) values (e ->> 'id', (e ->> 'date')::timestamptz, t ->> 'state', g, clock_timestamp(), v_pre)
      on conflict (id) do update set start = excluded.start, state = excluded.state, data = excluded.data, updated = excluded.updated,
        pre = coalesce(excluded.pre, nba.games.pre);
      n := n + 1;
    exception when others then raise warning 'Пропущен матч %: %', e ->> 'id', sqlerrm;
    end;
  end loop;
  return n;
end $$;

-- ---------- ставки на игроков: линия и статистика ----------
-- Какие рынки ESPN берём. ou: пара больше/меньше, min: «N или больше», yes: только «да». Номер и название должны совпасть оба
create or replace function nba.prop_types() returns table (id text, name text, market text, kind text) language sql immutable set search_path = '' as $$
  values ('1', 'Total Points', 'pts', 'ou'), ('2', 'Total Assists', 'ast', 'ou'), ('3', 'Total Rebounds', 'reb', 'ou'), ('4', 'Total 3-Point Field Goals', 'tpm', 'ou'),
    ('5', 'Total Steals', 'stl', 'ou'), ('6', 'Total Blocks', 'blk', 'ou'), ('87', 'Total Points and Assists', 'pa', 'ou'), ('88', 'Total Points and Rebounds', 'pr', 'ou'),
    ('89', 'Total Assists and Rebounds', 'ra', 'ou'), ('90', 'Total Points, Rebounds, and Assists', 'pra', 'ou'),
    ('218', 'Points Milestones', 'pts', 'min'), ('219', 'Assists Milestones', 'ast', 'min'), ('220', 'Rebounds Milestones', 'reb', 'min'), ('221', '3-Point Field Goals Milestones', 'tpm', 'min'),
    ('222', 'Steals Milestones', 'stl', 'min'), ('223', 'Blocks Milestones', 'blk', 'min'), ('225', 'Points + Assists + Rebounds Milestones', 'pra', 'min'),
    ('226', 'Points + Assists Milestones', 'pa', 'min'), ('227', 'Points + Rebounds Milestones', 'pr', 'min'), ('327', 'Rebounds + Assists Milestones', 'ra', 'min'),
    ('92', 'To Record a Double Double', 'dd', 'yes'), ('93', 'To Record a Triple Double', 'td', 'yes')
$$;

-- Линия одного матча из ответа ESPN. Больше и меньше в нём не подписаны: первым идёт «больше». Это проверяется по ставкам «N или больше»,
-- где направление ясно: «больше 21.5» должно стоить примерно как «22+». Пара, которая этому противоречит, не публикуется.
-- Пара, которую так не проверить, берётся, только если порядок в этом матче подтвердили хотя бы 10 других пар и ни одна не опровергла.
create or replace function nba.read_props(p_items jsonb) returns table (player_id text, market text, side text, line numeric, odds int, main boolean, source text)
language sql stable set search_path = '' as $$
  with raw as (
    select i.n, t.market, t.kind, t.id || ' ' || t.name source, substring(x #>> '{athlete,$ref}' from '/athletes/([0-9]+)') player,
      x #>> '{odds,total,value}' v, case when x #>> '{odds,decimal,value}' ~ '^[0-9]{1,4}(\.[0-9]+)?$' then round((x #>> '{odds,decimal,value}')::numeric * 100)::int end odds
    from jsonb_array_elements(p_items) with ordinality i(x, n) join nba.prop_types() t on t.id = x #>> '{type,id}' and t.name = x #>> '{type,name}'
    where x #>> '{provider,$ref}' ~ '/100(\?|$)'
  ), ok as (select * from raw where player is not null and odds > 100
  ), mins as ( -- одинаковые строки сливаются, одна и та же ставка с разными кэфами отбрасывается
    select market, player, rtrim(v, '+')::numeric line, min(odds) odds, min(source) source from ok where kind = 'min' and v ~ '^[1-9][0-9]{0,2}\+$' group by 1, 2, 3 having count(distinct odds) = 1
  ), yes as (select market, player, min(odds) odds, min(source) source from ok where kind = 'yes' group by 1, 2 having count(distinct odds) = 1
  ), pairs as (
    select market, player, v::numeric line, (array_agg(odds order by n))[1] a, (array_agg(odds order by n))[2] b, min(source) source
    from ok where kind = 'ou' and v ~ '^[0-9]{1,3}(\.[05])?$' group by 1, 2, 3 having count(*) = 2
  ), judged as (
    select p.*, case when m.odds is null or abs(p.a - p.b) < 6 or abs(p.a - m.odds) = abs(p.b - m.odds) then null else abs(p.a - m.odds) < abs(p.b - m.odds) end sure
    from pairs p left join mins m on m.market = p.market and m.player = p.player and m.line = p.line + 0.5
    where 100.0 / p.a + 100.0 / p.b between 1 and 1.25 -- маржа букмекера, иначе это не пара
  ), good as (
    select *, row_number() over (partition by market, player order by abs(a - b), line) = 1 main from judged
    where sure or sure is null and (select count(*) filter (where sure) >= 10 and count(*) filter (where not sure) = 0 from judged)
  ), rest as (
    select m.*, not exists (select 1 from good g where g.market = m.market and g.player = m.player) and row_number() over (partition by market, player order by abs(ln(odds / 200.0)), line) = 1 main
    from mins m where not exists (select 1 from good g where g.market = m.market and g.player = m.player and g.line = m.line - 0.5) -- «22+» то же самое, что «больше 21.5»
  )
  select player, market, 'over', trim_scale(line), a, main, source from good union all select player, market, 'under', trim_scale(line), b, main, source from good
  union all select player, market, 'atleast', line, odds, main, source from rest union all select player, market, 'yes', 0, odds, true, source from yes
$$;

create or replace function nba.ingest_props(p_game text, p_items jsonb) returns int language plpgsql set search_path = '' as $$
declare teams text[]; n int; miss int;
begin
  if jsonb_typeof(p_items) is distinct from 'array' then raise exception 'ESPN вернул неожиданный формат линии'; end if;
  select array[data #>> '{home,id}', data #>> '{away,id}'] into teams from nba.games where id = p_game;
  create temp table if not exists new_props (player_id text, market text, side text, line numeric, odds int, main boolean, source text) on commit drop;
  delete from pg_temp.new_props;
  insert into pg_temp.new_props select * from nba.read_props(p_items);
  -- игрока нет в составах этих команд: имени нет, ставку не показываем, состав скоро загрузится заново
  select count(distinct player_id) into miss from pg_temp.new_props r where not exists (select 1 from nba.players p where p.id = r.player_id and p.team_id = any (teams));
  delete from pg_temp.new_props r where not exists (select 1 from nba.players p where p.id = r.player_id and p.team_id = any (teams));
  delete from nba.props o where o.game_id = p_game and not exists (select 1 from pg_temp.new_props r
    where r.player_id = o.player_id and r.market = o.market and r.side = o.side and r.line = o.line);
  insert into nba.props select p_game, player_id, market, side, line, odds, main, source, clock_timestamp() from pg_temp.new_props
  on conflict (game_id, player_id, market, side, line) do update set odds = excluded.odds, main = excluded.main, source = excluded.source, updated = excluded.updated
    where (nba.props.odds, nba.props.main, nba.props.source) is distinct from (excluded.odds, excluded.main, excluded.source);
  select count(*) into n from pg_temp.new_props;
  insert into nba.prop_feed values (p_game, clock_timestamp(), clock_timestamp(), miss, null)
  on conflict (game_id) do update set fetched = excluded.fetched, tried = excluded.tried, unknown = excluded.unknown, note = null;
  return n;
end $$;

create or replace function nba.ingest_roster(p_team text, p jsonb) returns int language plpgsql set search_path = '' as $$
declare n int;
begin
  if p #>> '{team,id}' is distinct from p_team or jsonb_typeof(p -> 'athletes') is distinct from 'array' or jsonb_array_length(p -> 'athletes') < 5 then raise exception 'ESPN вернул неожиданный состав'; end if;
  update nba.players set team_id = null where team_id = p_team and id not in (select x ->> 'id' from jsonb_array_elements(p -> 'athletes') x where x ->> 'id' is not null);
  insert into nba.players select distinct on (x ->> 'id') x ->> 'id', x ->> 'displayName', p_team, x #>> '{position,abbreviation}', clock_timestamp()
    from jsonb_array_elements(p -> 'athletes') x where x ->> 'id' ~ '^[0-9]+$' and x ->> 'displayName' <> ''
  on conflict (id) do update set name = excluded.name, team_id = excluded.team_id, pos = excluded.pos, updated = excluded.updated;
  get diagnostics n = row_count;
  insert into nba.rosters values (p_team, clock_timestamp(), clock_timestamp()) on conflict (team_id) do update set fetched = excluded.fetched, tried = excluded.tried;
  return n;
end $$;

-- Статистика завершённого матча: {игрок: {pts, reb, ast, tpm, stl, blk}} для тех, кто выходил. null, если ответ неполный:
-- матч не закончен, нет одной из команд или сумма очков игроков не равна счёту.
create or replace function nba.read_box(p jsonb, h int, a int) returns jsonb language plpgsql immutable set search_path = '' as $$
declare c jsonb := p #> '{header,competitions,0}'; w text; t jsonb; ks jsonb; x jsonb; r jsonb := '{}'; v int[]; total int; i int; k text; idx int[]; d text; score int;
begin
  if (c #>> '{status,type,completed}')::boolean is not true or c #>> '{status,type,state}' is distinct from 'post' then return null; end if;
  foreach w in array array['home', 'away'] loop
    score := case w when 'home' then h else a end; total := 0; idx := '{}';
    select y #> '{statistics,0}' into t from jsonb_array_elements(p #> '{boxscore,players}') y
      where y #>> '{team,id}' = (select z #>> '{team,id}' from jsonb_array_elements(c -> 'competitors') z where z ->> 'homeAway' = w);
    if t is null or score is null or not exists (select 1 from jsonb_array_elements(c -> 'competitors') z where z ->> 'homeAway' = w and z ->> 'score' = score::text) then return null; end if;
    foreach k in array array['points', 'rebounds', 'assists', 'threePointFieldGoalsMade-threePointFieldGoalsAttempted', 'steals', 'blocks'] loop
      select o - 1 into i from jsonb_array_elements_text(t -> 'keys') with ordinality q(n, o) where n = k;
      if i is null then return null; end if;
      idx := idx || i;
    end loop;
    for x in select * from jsonb_array_elements(t -> 'athletes') loop
      if (x ->> 'didNotPlay')::boolean or coalesce(jsonb_array_length(x -> 'stats'), 0) = 0 then continue; end if;
      v := '{}';
      foreach i in array idx loop
        d := split_part(x -> 'stats' ->> i, '-', 1);
        if d is null or d !~ '^[0-9]{1,3}$' then return null; end if;
        v := v || d::int;
      end loop;
      if x #>> '{athlete,id}' is null then return null; end if;
      total := total + v[1];
      r := r || jsonb_build_object(x #>> '{athlete,id}', jsonb_build_object('pts', v[1], 'reb', v[2], 'ast', v[3], 'tpm', v[4], 'stl', v[5], 'blk', v[6]));
    end loop;
    if total <> score then return null; end if;
  end loop;
  return r;
end $$;

create or replace function nba.ingest_box(p_game text, p jsonb) returns boolean language plpgsql set search_path = '' as $$
declare r jsonb; g nba.games; o nba.boxes;
begin
  select * into g from nba.games where id = p_game;
  if p #>> '{header,id}' is distinct from p_game then raise exception 'ESPN вернул не тот матч'; end if;
  r := nba.read_box(p, (g.data #>> '{home,score}')::int, (g.data #>> '{away,score}')::int);
  insert into nba.boxes (game_id, tried) values (p_game, clock_timestamp()) on conflict (game_id) do update set tried = excluded.tried;
  select * into o from nba.boxes where game_id = p_game for update;
  if o.final then return true; end if;
  if r is null then update nba.boxes set stats = null, seen = null, note = 'статистика пока неполная' where game_id = p_game; return false; end if;
  if o.stats is distinct from r then update nba.boxes set stats = r, seen = clock_timestamp(), note = null where game_id = p_game; return false; end if;
  if o.seen > clock_timestamp() - interval '10 minutes' then return false; end if;
  update nba.boxes set final = true, note = null where game_id = p_game;
  return true;
end $$;

-- сколько набрал игрок. v: его строка статистики
create or replace function nba.prop_value(v jsonb, market text) returns int language sql immutable set search_path = '' as $$
  select case market when 'pra' then p + r + a when 'pr' then p + r when 'pa' then p + a when 'ra' then r + a
    when 'dd' then d when 'td' then d else (v ->> market)::int end
  from (select (v ->> 'pts')::int p, (v ->> 'reb')::int r, (v ->> 'ast')::int a,
    (select count(*)::int from unnest(array['pts', 'reb', 'ast', 'stl', 'blk']) k where (v ->> k)::int >= 10) d) q
$$;
-- v is null: игрок не выходил на площадку, возврат
create or replace function nba.prop_outcome(v jsonb, market text, side text, line numeric) returns text language sql immutable set search_path = '' as $$
  select case when v is null then 'push'
    when side = 'yes' then case when x >= case market when 'dd' then 2 when 'td' then 3 end then 'won' else 'lost' end
    when side = 'atleast' then case when x >= line then 'won' else 'lost' end
    when x = line then 'push' when (x > line) = (side = 'over') then 'won' else 'lost' end
  from (select nba.prop_value(v, market) x) q
$$;

-- ---------- деньги и расчёт ----------
create or replace function nba.balance(u bigint) returns bigint language sql stable set search_path = '' as
$$ select coalesce(sum(amount), 0)::bigint from nba.ledger where user_id = u $$;

create or replace function nba.outcome(market text, side text, line numeric, h int, a int) returns text language sql immutable set search_path = '' as $$
  select case sign(case
    when market = 'total' and side = 'over' then h + a - line
    when market = 'total' then line - h - a
    else (case side when 'home' then h - a else a - h end) + case market when 'spread' then line else 0 end end)
  when 1 then 'won' when -1 then 'lost' when 0 then 'push' end
$$;

-- Лайв-ставка принимается, только если по счёту, полученному не раньше чем через 15 секунд после неё,
-- вероятность сдвинулась не больше чем на 8 пунктов. Иначе отмена и возврат денег.
create or replace function nba.confirm() returns void language plpgsql set search_path = '' as $$
declare b record; p float8; ok boolean;
begin
  for b in select x.id, x.user_id, x.stake, x.odds, x.placed, l.side, l.line, g.state, g.updated, g.pre, g.data
           from nba.bets x join nba.legs l on l.bet_id = x.id join nba.games g on g.id = l.game_id
           where x.status = 'check' order by x.id for update of x loop
    if b.updated < b.placed + interval '15 seconds' and b.placed > clock_timestamp() - interval '10 minutes' then continue; end if;
    p := case when b.state = 'in' and b.updated >= b.placed + interval '15 seconds' then
      nba.live_p((b.data #>> '{home,score}')::int - (b.data #>> '{away,score}')::int, (b.data ->> 'left')::numeric, b.pre, b.side, b.line) end;
    ok := coalesce(abs(p - 100 / (b.odds * 1.05)) <= 0.08, false);
    update nba.bets set status = case when ok then 'pending' else 'void' end, payout = case when ok then 0 else b.stake::bigint * 100 end,
      settled = case when ok then null else clock_timestamp() end where id = b.id;
    if not ok then
      update nba.legs set status = 'push' where bet_id = b.id;
      insert into nba.ledger (user_id, kind, ref, amount) values (b.user_id, 'payout', b.id::text, b.stake::bigint * 100);
    end if;
  end loop;
end $$;

-- Коэффициенты * 100 перемножаются без промежуточного округления
create or replace function nba.total_odds(o int[]) returns bigint language plpgsql immutable set search_path = '' as $$
declare p numeric := 1; x int;
begin
  foreach x in array coalesce(o, '{}') loop p := p * x / 100; end loop;
  return round(p * 100);
end $$;

-- p_days: дни (по восточному времени США), за которые ESPN только что успешно ответил
create or replace function nba.settle(p_days text[] default '{}') returns int language plpgsql set search_path = '' as $$
declare l record; b record; r text; paid bigint; n int := 0; v numeric;
begin
  -- 1. исход каждого события
  for l in select x.*, g.data, g.start, g.state, coalesce(o.final, false) boxed, o.stats -> x.player_id box from nba.legs x join nba.games g on g.id = x.game_id left join nba.boxes o on o.game_id = x.game_id
           join nba.bets c on c.id = x.bet_id and c.status <> 'check' where x.status = 'pending' order by x.bet_id, x.game_id for update of x loop
    r := null; v := null;
    if l.data ->> 'status' in ('STATUS_POSTPONED', 'STATUS_CANCELED', 'STATUS_CANCELLED', 'STATUS_FORFEIT') then r := 'push';
    elsif l.state = 'post' and (l.data ->> 'completed')::boolean and (l.data #>> '{home,score}')::int > 0 and (l.data #>> '{away,score}')::int > 0 then
      if l.player_id is not null then -- игроки: только по окончательной статистике, без неё ждём
        if not l.boxed then continue; end if;
        r := nba.prop_outcome(l.box, l.market, l.side, l.line); v := nba.prop_value(l.box, l.market);
      else r := nba.outcome(l.market, l.side, l.line, (l.data #>> '{home,score}')::int, (l.data #>> '{away,score}')::int); end if;
    elsif clock_timestamp() - l.start > interval '4 days' and to_char(l.start at time zone 'America/New_York', 'YYYYMMDD') = any (p_days) then r := 'push';
    end if;
    if r is not null then update nba.legs set status = r, actual = v where bet_id = l.bet_id and game_id = l.game_id; end if;
  end loop;
  -- 2. купоны: один проигрыш закрывает сразу, возврат события считается с коэффициентом 1
  for b in select x.id, x.user_id, x.stake, q.* from nba.bets x cross join lateral (
             select bool_or(status = 'lost') lost, bool_or(status = 'pending') pending, bool_or(status = 'won') won,
                    nba.total_odds(array_agg(odds) filter (where status = 'won')) odds from nba.legs where bet_id = x.id) q
           where x.status = 'pending' order by x.id for update of x loop
    r := case when b.lost then 'lost' when b.pending then null when b.won then 'won' else 'push' end;
    if r is null then continue; end if;
    paid := case r when 'won' then b.stake::bigint * b.odds when 'push' then b.stake::bigint * 100 else 0 end;
    update nba.bets set status = r, payout = paid, settled = clock_timestamp() where id = b.id;
    if paid > 0 then insert into nba.ledger (user_id, kind, ref, amount) values (b.user_id, 'payout', b.id::text, paid); end if;
    n := n + 1;
  end loop;
  return n;
end $$;

-- ---------- доступ ----------
create or replace function nba.fail(msg text, code text default 'PT400') returns void language plpgsql set search_path = '' as
$$ begin raise exception using errcode = code, message = msg; end $$;

create or replace function nba.auth(p_token text) returns bigint language plpgsql stable set search_path = '' as $$
declare u bigint;
begin
  select user_id into u from nba.sessions
  where token_hash = encode(extensions.digest(coalesce(p_token, ''), 'sha256'), 'hex') and expires > clock_timestamp();
  if u is null then perform nba.fail('Нужно войти', 'PT401'); end if;
  return u;
end $$;

create or replace function nba.new_session(u bigint) returns text language plpgsql set search_path = '' as $$
declare t text := encode(extensions.gen_random_bytes(32), 'hex');
begin
  delete from nba.sessions where expires < clock_timestamp();
  insert into nba.sessions values (encode(extensions.digest(t, 'sha256'), 'hex'), u, clock_timestamp() + interval '60 days');
  return t;
end $$;

create or replace function nba.blocked(k text, lim int) returns boolean language sql stable set search_path = '' as
$$ select count(*) >= lim from nba.attempts where key = k and at > clock_timestamp() - interval '10 minutes' $$;

-- Ошибки входа возвращаются как {error}, а не исключением: иначе откатилась бы запись о попытке
create or replace function public.nba_register(p_name text, p_password text, p_invite text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_name text := trim(coalesce(p_name, '')); s nba.settings; u bigint;
begin
  select * into s from nba.settings for update; -- регистрации идут строго по одной
  if nba.blocked('#invite', 30) then return jsonb_build_object('error', 'Слишком много попыток, подожди 10 минут'); end if;
  if lower(trim(coalesce(p_invite, ''))) <> s.invite then
    insert into nba.attempts (key) values ('#invite');
    return jsonb_build_object('error', 'Неверный код приглашения');
  end if;
  if v_name !~ '^[A-Za-zА-Яа-яЁёІіЇїЄєҐґ0-9_-]{2,20}$' then return jsonb_build_object('error', 'Имя: 2–20 букв, цифр, _ или -'); end if;
  if length(coalesce(p_password, '')) < 6 then return jsonb_build_object('error', 'Пароль: минимум 6 символов'); end if;
  if octet_length(p_password) > 72 then return jsonb_build_object('error', 'Пароль слишком длинный'); end if;
  if (select count(*) from nba.users) >= s.max_users then return jsonb_build_object('error', 'Свободных мест больше нет'); end if;
  if exists (select 1 from nba.users where lower(v_name) in (name_key, lower(nick), lower(official))) then return jsonb_build_object('error', 'Такое имя уже занято'); end if;
  insert into nba.users (name, name_key, hash)
  values (v_name, lower(v_name), extensions.crypt(p_password, extensions.gen_salt('bf', 10))) returning id into u;
  insert into nba.ledger (user_id, kind, ref, amount) values (u, 'start', '1', s.start_bonus * 100);
  return jsonb_build_object('token', nba.new_session(u));
end $$;

create or replace function nba.temp_ok(w nba.users, p text) returns boolean language sql volatile set search_path = '' as $$
  select coalesce(w.temp_until > clock_timestamp() and extensions.crypt(left(coalesce(p, ''), 200), w.temp_hash) = w.temp_hash, false)
$$;

create or replace function public.nba_login(p_name text, p_password text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare k text := left(lower(trim(coalesce(p_name, ''))), 40); u nba.users;
begin
  delete from nba.attempts where at < clock_timestamp() - interval '1 day';
  if nba.blocked(k, 10) then return jsonb_build_object('error', 'Слишком много попыток, подожди 10 минут'); end if;
  select * into u from nba.users where name_key = k;
  if nba.temp_ok(u, p_password) then return jsonb_build_object('change', true); end if; -- по временному не входят, только задают новый
  if u.id is null or extensions.crypt(left(coalesce(p_password, ''), 200), u.hash) <> u.hash then
    insert into nba.attempts (key) values (k);
    return jsonb_build_object('error', 'Неверное имя или пароль');
  end if;
  return jsonb_build_object('token', nba.new_session(u.id));
end $$;

-- Сброс без проверки личности: временный пароль получает любой, кто знает имя для входа. Так решил владелец сайта.
-- Аккаунт админа так не сбрасывается, для него пароль меняется в SQL Editor.
create or replace function public.nba_reset(p_name text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare k text := left(lower(trim(coalesce(p_name, ''))), 40); u nba.users; t text := encode(extensions.gen_random_bytes(4), 'hex');
begin
  if nba.blocked('#reset', 30) or nba.blocked('#reset:' || k, 5) then return jsonb_build_object('error', 'Слишком много попыток, подожди 10 минут'); end if;
  insert into nba.attempts (key) values ('#reset'), ('#reset:' || k);
  select * into u from nba.users where name_key = k for update;
  if u.id is null then return jsonb_build_object('error', 'Такого имени нет. Нужно имя для входа, а не ник'); end if;
  if u.admin then return jsonb_build_object('error', 'Пароль админа здесь не сбрасывается'); end if;
  update nba.users set temp_hash = extensions.crypt(t, extensions.gen_salt('bf', 10)), temp_until = clock_timestamp() + interval '1 hour' where id = u.id;
  delete from nba.attempts where key = k; -- забывший пароль мог уже исчерпать попытки входа
  return jsonb_build_object('temp', t);
end $$;

-- Новый пароль по временному: все прежние входы закрываются
create or replace function public.nba_new_password(p_name text, p_temp text, p_password text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare k text := left(lower(trim(coalesce(p_name, ''))), 40); u nba.users;
begin
  if nba.blocked(k, 10) then return jsonb_build_object('error', 'Слишком много попыток, подожди 10 минут'); end if;
  if length(coalesce(p_password, '')) < 6 then return jsonb_build_object('error', 'Пароль: минимум 6 символов'); end if;
  if octet_length(p_password) > 72 then return jsonb_build_object('error', 'Пароль слишком длинный'); end if;
  select * into u from nba.users where name_key = k for update;
  if not nba.temp_ok(u, p_temp) then
    insert into nba.attempts (key) values (k);
    return jsonb_build_object('error', 'Временный пароль неверный или устарел, сбрось ещё раз');
  end if;
  if p_password = p_temp then return jsonb_build_object('error', 'Придумай пароль, отличный от временного'); end if;
  update nba.users set hash = extensions.crypt(p_password, extensions.gen_salt('bf', 10)), temp_hash = null, temp_until = null where id = u.id;
  delete from nba.sessions where user_id = u.id;
  return jsonb_build_object('token', nba.new_session(u.id));
end $$;

create or replace function public.nba_logout(p_token text) returns void language sql security definer set search_path = '' as
$$ delete from nba.sessions where token_hash = encode(extensions.digest(coalesce(p_token, ''), 'sha256'), 'hex') $$;

create or replace function nba.ms(t timestamptz) returns bigint language sql immutable set search_path = '' as
$$ select (extract(epoch from t) * 1000)::bigint $$;

-- Имя на сайте: официальное, если админ его задал, иначе ник, без ника имя для входа
create or replace function nba.shown(w nba.users) returns text language sql immutable set search_path = '' as $$
  select coalesce(w.official, w.nick, w.name)
$$;
-- Игрок, правила и балансы: мало весит, отдаётся всегда
create or replace function nba.head_json(u bigint) returns jsonb language plpgsql set search_path = '' as $$
declare s nba.settings;
begin
  select * into s from nba.settings;
  return jsonb_build_object(
    'me', (select jsonb_build_object('id', m.id, 'name', nba.shown(m), 'nick', coalesce(m.nick, m.name), 'login', m.name, 'admin', m.admin, 'teams', m.teams, 'limits', m.limits, 'balance', nba.balance(m.id)) from nba.users m where m.id = u),
    'rules', jsonb_build_object('start', s.start_bonus, 'topup', s.topup_amount, 'below', s.topup_below), 'now', nba.ms(clock_timestamp()),
    'sync', jsonb_build_object('last', nba.ms(s.last_sync), 'error', s.sync_error),
    'users', (select jsonb_agg(jsonb_build_object('id', x.id, 'name', nba.shown(x), 'nick', coalesce(x.nick, x.name), 'nicked', x.nick is not null, 'official', x.official, 'teams', x.teams, 'no_poll', x.no_poll, 'balance', nba.balance(x.id),
      'topups', (select count(*) from nba.ledger l where l.user_id = x.id and l.kind = 'topup'),
      'deposited', (select coalesce(sum(amount), 0) from nba.ledger l where l.user_id = x.id and l.kind in ('start', 'topup'))) order by x.id) from nba.users x));
end $$;
-- p_live: только идущие (true), только остальные (false), все (null)
create or replace function nba.games_json(p_live boolean default null) returns jsonb language sql set search_path = '' as $$
  select coalesce(jsonb_agg(g.data || jsonb_build_object('start', nba.ms(g.start), 'props', g.state = 'pre' and exists (select 1 from nba.props p where p.game_id = g.id)) order by g.start, g.id), '[]')
  from nba.games g where g.start between now() - interval '36 hours' and now() + interval '4 days' and (p_live is null or (g.state = 'in') = p_live)
$$;
-- После ставки было пополнение: удалить или изменить её уже нельзя. Иначе можно поставить всё,
-- пополниться по коду, вернуть ставку и повторять без конца.
create or replace function nba.topped_after(u bigint, b bigint) returns boolean language sql stable set search_path = '' as $$
  select exists (select 1 from nba.ledger t join nba.ledger k on k.user_id = t.user_id and k.kind = 'stake' and k.ref = b::text
    where t.user_id = u and t.kind = 'topup' and t.id > k.id)
$$;
-- p_done: рассчитанные, все матчи которых закончились (true), остальные (false), все (null)
create or replace function nba.bets_json(p_done boolean default null) returns jsonb language sql set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'user_id', b.user_id, 'user', nba.shown(w),
    'live', b.live, 'odds', b.odds, 'stake', b.stake, 'status', b.status, 'payout', b.payout, 'placed', nba.ms(b.placed), 'settled', nba.ms(b.settled),
    'topped', b.status = 'pending' and nba.topped_after(b.user_id, b.id),
    'legs', (select jsonb_agg(jsonb_build_object('game_id', l.game_id, 'market', l.market, 'side', l.side, 'line', l.line, 'odds', l.odds, 'status', l.status, 'player_id', l.player_id, 'player', l.player, 'actual', l.actual,
      'game', jsonb_build_object('start', nba.ms(g.start), 'state', g.state, 'home', g.data -> 'home', 'away', g.data -> 'away')) order by g.start, g.id)
      from nba.legs l join nba.games g on g.id = l.game_id where l.bet_id = b.id))
    order by b.placed desc, b.id desc), '[]')
  from nba.bets b join nba.users w on w.id = b.user_id
  where b.status <> 'removed' and (p_done is null or p_done = (b.status not in ('check', 'pending')
    and not exists (select 1 from nba.legs l join nba.games g on g.id = l.game_id where l.bet_id = b.id and g.state <> 'post')))
$$;
-- Фото игроков: {номер: картинка}
create or replace function nba.faces_json() returns jsonb language sql set search_path = '' as
$$ select coalesce(jsonb_object_agg(id::text, avatar), '{}') from nba.users where avatar is not null $$;
-- Прогнозы: rounds: туры, until: когда закроется открытый сейчас тур (0: все закрыты), picks: последний выбор {вопрос: {игрок: выбор}}, log: по турам {вопрос: {игрок: {тур: выбор}}}, results: итоги
create or replace function nba.votes_json() returns jsonb language sql set search_path = '' as $$
  select jsonb_build_object('until', coalesce((select nba.ms(closes) from nba.rounds where now() >= opens and now() < closes), 0),
    'rounds', (select coalesce(jsonb_agg(jsonb_build_object('n', n, 'opens', nba.ms(opens), 'closes', nba.ms(closes)) order by n), '[]') from nba.rounds),
    'picks', (select coalesce(jsonb_object_agg(k.key, k.v), '{}') from (select key, jsonb_object_agg(user_id::text, pick) v
      from (select distinct on (key, user_id) key, user_id, pick from nba.forecasts where user_id is not null order by key, user_id, round desc) f group by key) k),
    'log', (select coalesce(jsonb_object_agg(k.key, k.v), '{}') from (select key, jsonb_object_agg(user_id::text, r) v
      from (select key, user_id, jsonb_object_agg(round::text, pick) r from nba.forecasts where user_id is not null and round > 0 group by key, user_id) f group by key) k),
    'results', (select coalesce(jsonb_object_agg(key, pick), '{}') from nba.forecasts where user_id is null))
$$;
create or replace function public.nba_state(p_token text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare u bigint := nba.auth(p_token);
begin
  return nba.head_json(u) || jsonb_build_object('games', nba.games_json(), 'bets', nba.bets_json(), 'faces', nba.faces_json(), 'votes', nba.votes_json());
end $$;
-- Линия на игроков одного матча: отдельным запросом, только когда её открыли. open: принимаются ли ставки сейчас
create or replace function nba.props_open(p_game text) returns boolean language sql stable set search_path = '' as $$
  select exists (select 1 from nba.games g join nba.prop_feed f on f.game_id = g.id where g.id = p_game and g.state = 'pre' and g.start > clock_timestamp()
    and g.data ->> 'status' = 'STATUS_SCHEDULED' and f.fetched > clock_timestamp() - interval '20 minutes')
$$;
create or replace function public.nba_props(p_token text, p_game text) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform nba.auth(p_token);
  return jsonb_build_object('open', nba.props_open(p_game), 'fetched', (select nba.ms(fetched) from nba.prop_feed where game_id = p_game),
    'players', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'team', p.team_id, 'pos', p.pos) order by p.name), '[]') from nba.players p where p.id in (select player_id from nba.props where game_id = p_game)),
    'lines', (select coalesce(jsonb_agg(jsonb_build_array(player_id, market, side, nullif(line, 0), odds, main) order by player_id, market, side, line), '[]') from nba.props where game_id = p_game));
end $$;
-- Регулярное обновление экрана. p_seen: отпечатки частей, которые у браузера уже есть, {live, games, open, done, faces}.
-- В parts возвращаются только изменившиеся части вместе с новым отпечатком.
create or replace function public.nba_poll(p_token text, p_seen jsonb default '{}') returns jsonb
language plpgsql security definer set search_path = '' as $$
declare u bigint := nba.auth(p_token); k text; v jsonb; h text; parts jsonb := '{}';
begin
  foreach k in array array['live', 'games', 'open', 'done', 'faces', 'votes'] loop
    v := case k when 'live' then nba.games_json(true) when 'games' then nba.games_json(false) when 'open' then nba.bets_json(false) when 'done' then nba.bets_json(true) when 'votes' then nba.votes_json() else nba.faces_json() end;
    h := md5(v::text);
    if p_seen ->> k is distinct from h then parts := parts || jsonb_build_object(k, jsonb_build_object('h', h, 'v', v)); end if;
  end loop;
  return nba.head_json(u) || jsonb_build_object('parts', parts);
end $$;

-- Профиль. p_nick: пусто = снова имя для входа. p_avatar: null = не менять, пусто = убрать.
-- Ник не может совпадать с чужим ником или чужим именем для входа, чтобы никто не выдавал себя за другого.
create or replace function public.nba_profile(p_token text, p_nick text, p_avatar text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare u bigint := nba.auth(p_token); v text := nullif(trim(coalesce(p_nick, '')), '');
begin
  perform 1 from nba.settings for update; -- по одному, как и регистрации: имя не займут одновременно
  if v is not null and (length(v) not between 2 and 20 or v !~ '^[A-Za-zА-Яа-яЁёІіЇїЄєҐґ0-9_-]+( [A-Za-zА-Яа-яЁёІіЇїЄєҐґ0-9_-]+)*$') then
    perform nba.fail('Ник: 2–20 букв, цифр, пробелов, _ или -'); end if;
  if exists (select 1 from nba.users where id <> u and lower(v) in (name_key, lower(nick), lower(official))) then perform nba.fail('Такой ник уже занят'); end if;
  if length(p_avatar) > 30000 then perform nba.fail('Фото слишком большое'); end if;
  if p_avatar <> '' and p_avatar !~ '^data:image/jpeg;base64,/9j/[A-Za-z0-9+/]+={0,2}$' then perform nba.fail('Не получилось прочитать фото'); end if;
  update nba.users set nick = case when v = name then null else v end, avatar = case when p_avatar is null then avatar else nullif(p_avatar, '') end where id = u;
  return public.nba_state(p_token);
end $$;

-- Официальное имя игрока, задаёт только админ. p_name: пусто = убрать.
create or replace function public.nba_official(p_token text, p_user bigint, p_name text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare u bigint := nba.auth(p_token); v text := nullif(trim(coalesce(p_name, '')), '');
begin
  if not (select admin from nba.users where id = u) then perform nba.fail('Официальные имена меняет только админ'); end if;
  perform 1 from nba.settings for update; -- по одному, как и ники
  if v is not null and (length(v) not between 2 and 30 or v !~ '^[A-Za-zА-Яа-яЁёІіЇїЄєҐґ0-9_.-]+( [A-Za-zА-Яа-яЁёІіЇїЄєҐґ0-9_.-]+)*$') then
    perform nba.fail('Имя: 2–30 букв, цифр, пробелов, точек, _ или -'); end if;
  if exists (select 1 from nba.users where id <> p_user and lower(v) in (name_key, lower(nick), lower(official))) then perform nba.fail('Такое имя уже занято другим игроком'); end if;
  update nba.users set official = v where id = p_user;
  if not found then perform nba.fail('Игрок не найден'); end if;
  return public.nba_state(p_token);
end $$;

-- Любимые команды: ровно три разные, сокращения как у ESPN
create or replace function public.nba_teams(p_token text, p_teams jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare u bigint := nba.auth(p_token); t text[];
begin
  if jsonb_typeof(p_teams) is distinct from 'array' then perform nba.fail('Обнови страницу'); end if;
  select array_agg(v order by n) into t from jsonb_array_elements_text(p_teams) with ordinality x(v, n);
  if coalesce(cardinality(t), 0) <> 3 or (select count(distinct v) from unnest(t) v) <> 3 then perform nba.fail('Нужно выбрать три разные команды'); end if;
  if (t <@ string_to_array('ATL BOS BKN CHA CHI CLE DAL DEN DET GS HOU IND LAC LAL MEM MIA MIL MIN NO NY OKC ORL PHI PHX POR SAC SA TOR UTAH WSH', ' ')) is not true then perform nba.fail('Такой команды нет'); end if;
  update nba.users set teams = t where id = u;
  return public.nba_state(p_token);
end $$;

-- Приводит выбор к виду для хранения или отказывает. Команды и конференции проверяются, имя игрока только показывается
create or replace function nba.check_pick(k text, p jsonb) returns jsonb language plpgsql immutable set search_path = '' as $$
declare east text[] := string_to_array('ATL BOS BKN CHA CHI CLE DET IND MIA MIL NY ORL PHI TOR WSH', ' '); west text[] := string_to_array('DAL DEN GS HOU LAC LAL MEM MIN NO OKC PHX POR SAC SA UTAH', ' ');
  side text := substring(k from '^(?:po|fin|as)_([ew])'); ok text[]; t text[]; n int; x jsonb;
begin
  if k is null or k !~ '^(po_[ew]|fin_[ew]|champ|best|mvp|dpoy|roy|mip|smoy|fmvp|pts|reb|ast|as_[ew]_(pg|sg|sf|pf|c))$' or jsonb_typeof(p) is distinct from 'array' then perform nba.fail('Обнови страницу'); end if;
  ok := case side when 'e' then east when 'w' then west else east || west end;
  if k ~ '^(po_|fin_|champ|best)' then
    n := case when k like 'po%' then 8 else 1 end;
    select array_agg(v order by v) into t from jsonb_array_elements_text(p) v;
    if coalesce(cardinality(t), 0) <> n or (select count(distinct v) from unnest(t) v) <> n then perform nba.fail(case n when 8 then 'Нужно выбрать 8 разных команд' else 'Нужно выбрать одну команду' end); end if;
    if (t <@ ok) is not true then perform nba.fail('Такой команды нет в этой конференции'); end if;
    return to_jsonb(t);
  end if;
  x := p -> 0;
  if jsonb_array_length(p) <> 1 or jsonb_typeof(x) <> 'object' or coalesce(x ->> 'id', '') !~ '^[0-9]{1,12}$' or length(trim(coalesce(x ->> 'name', ''))) not between 2 and 40 then perform nba.fail('Нужно выбрать одного игрока'); end if;
  if (x ->> 'team' = any (ok)) is not true then perform nba.fail('Игрок не из этой конференции'); end if;
  return jsonb_build_array(jsonb_build_object('id', x ->> 'id', 'name', trim(x ->> 'name'), 'team', x ->> 'team'));
end $$;
-- p_pick: пустой список снимает выбор. p_result: админ вносит итог вопроса
create or replace function public.nba_forecast(p_token text, p_key text, p_pick jsonb, p_result boolean default false) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare u bigint := nba.auth(p_token); who bigint := case when p_result then null else u end; vote boolean := coalesce(p_key, '') like 'as\_%'; r int := 0; v jsonb;
begin
  perform 1 from nba.users where id = u for update; -- выборы одного игрока по очереди
  if p_result then
    if not (select admin from nba.users where id = u) then perform nba.fail('Итоги вносит только админ'); end if;
    if vote then perform nba.fail('У голосования нет итога'); end if;
  elsif not vote then
    select n into r from nba.rounds where now() >= opens and now() < closes;
    if not found then perform nba.fail('Тур закрыт, прогнозы зафиксированы'); end if;
  end if;
  if p_pick = '[]' then
    delete from nba.forecasts where key = p_key and user_id is not distinct from who and round = r; -- прошлые туры не трогаются
  else
    v := nba.check_pick(p_key, p_pick);
    if vote and exists (select 1 from nba.forecasts where user_id = u and key like 'as\_%' and key <> p_key and pick -> 0 ->> 'id' = v -> 0 ->> 'id') then perform nba.fail('Этот игрок уже стоит у тебя на другой позиции'); end if;
    insert into nba.forecasts (key, user_id, round, pick) values (p_key, who, r, v) on conflict (key, user_id, round) do update set pick = excluded.pick, updated = now();
  end if;
  return public.nba_state(p_token);
end $$;

-- p_legs: [{game, market, side, odds, line}], одно событие или экспресс. odds и line: то, что игрок
-- видел на экране, они только сверяются, записываются значения из базы. player: номер игрока, если ставка на него.
-- p_key: номер попытки от браузера, повтор того же запроса не создаёт вторую ставку.
drop function if exists public.nba_place_bet(text, uuid, text, text, text, int, numeric, int);
create or replace function public.nba_place(p_token text, p_key uuid, p_legs jsonb, p_stake int)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare u bigint := nba.auth(p_token); e jsonb; g nba.games; k jsonb; b bigint; n int; total bigint; who text; seen text[] := '{}'; found int[] := '{}'; rows jsonb := '[]'; is_live boolean := false; o nba.props; pl text; lim jsonb;
begin
  select limits into lim from nba.users where id = u for update; -- ставки одного игрока идут по очереди
  if p_key is null then perform nba.fail('Обнови страницу'); end if;
  if exists (select 1 from nba.bets where user_id = u and req_key = p_key) then return public.nba_state(p_token); end if;
  if p_stake is null or p_stake < 1 then perform nba.fail('Ставка: целое число евро, минимум 1'); end if;
  if jsonb_typeof(p_legs) is distinct from 'array' then perform nba.fail('Обнови страницу'); end if;
  n := jsonb_array_length(p_legs);
  if n < 1 then perform nba.fail('Выбери хотя бы одно событие'); end if;
  if n > 10 then perform nba.fail('В экспрессе может быть не больше 10 событий'); end if;
  if p_stake <> (lim ->> 'stake')::int then perform nba.fail(format('По твоим правилам ставка ровно %s €', lim ->> 'stake')); end if;
  if n > 1 and (lim ->> 'single')::boolean then perform nba.fail('По твоим правилам экспрессы недоступны'); end if;
  -- удалённые и отменённые не считаются, при изменении прежняя ставка к этому моменту уже удалена
  if (select count(*) from nba.bets where user_id = u and status not in ('removed', 'void') and placed > clock_timestamp() - interval '24 hours') >= (lim ->> 'day')::int then
    perform nba.fail(format('По твоим правилам за сутки можно сделать не больше %s ставок', lim ->> 'day')); end if;
  for e in select * from jsonb_array_elements(p_legs) loop
    select * into g from nba.games where id = e ->> 'game';
    if g.id is null then perform nba.fail('Матч не найден'); end if;
    who := case when n > 1 then format('%s – %s: ', g.data #>> '{home,name}', g.data #>> '{away,name}') else '' end;
    if g.id = any (seen) then perform nba.fail(who || 'в экспрессе можно взять только одно событие с матча'); end if;
    pl := e ->> 'player'; o := null;
    is_live := g.state = 'in' and pl is null and coalesce((g.data #>> '{odds,live}')::boolean, false);
    if is_live and n > 1 then perform nba.fail(who || 'матч уже идёт, лайв можно ставить только ординаром'); end if;
    if is_live and clock_timestamp() - g.updated > interval '90 seconds' then perform nba.fail('Счёт запаздывает, попробуй чуть позже'); end if;
    if not is_live and (g.state <> 'pre' or g.start <= clock_timestamp() or g.data ->> 'status' <> 'STATUS_SCHEDULED') then perform nba.fail(who || 'приём ставок закрыт'); end if;
    if clock_timestamp() - g.updated > interval '15 minutes' then perform nba.fail(who || 'коэффициенты устарели, попробуй через пару минут'); end if;
    if pl is null then k := g.data -> 'odds' -> (e ->> 'market') -> (e ->> 'side');
    else
      if not nba.props_open(g.id) then perform nba.fail(who || 'ставки на игроков сейчас не принимаются, линия давно не обновлялась'); end if;
      if coalesce(jsonb_typeof(e -> 'line'), 'null') not in ('number', 'null') then perform nba.fail('Обнови страницу'); end if;
      select * into o from nba.props where game_id = g.id and player_id = pl and market = e ->> 'market' and side = e ->> 'side' and line = coalesce((e ->> 'line')::numeric, 0);
      k := case when o.game_id is not null then jsonb_build_object('odds', o.odds, 'line', nullif(o.line, 0)) end;
    end if;
    if k is null or jsonb_typeof(k) <> 'object' then perform nba.fail(who || 'этой ставки сейчас нет в линии'); end if;
    -- в лайве кэф ползёт с каждой секундой: сдвиг до 5% допустим, записывается текущий из базы
    if (case when is_live then abs((k ->> 'odds')::numeric / nullif((e ->> 'odds')::numeric, 0) - 1) <= 0.05 else k -> 'odds' = e -> 'odds' end) is not true
      or k -> 'line' is distinct from coalesce(e -> 'line', 'null') then
      perform nba.fail(who || 'коэффициент изменился, проверь его и поставь снова'); end if;
    -- победа одной команды, пока эта ставка не рассчитана, закрывает победу второй, в том числе внутри экспресса. Фора, тотал и игроки свободны
    if pl is null and e ->> 'market' = 'ml' and exists (select 1 from nba.legs l join nba.bets x on x.id = l.bet_id where x.user_id = u and x.status in ('check', 'pending')
               and l.status = 'pending' and l.game_id = g.id and l.market = 'ml' and l.side <> e ->> 'side') then
      perform nba.fail(who || 'у тебя уже есть ставка на победу другой команды, на обе ставить нельзя'); end if;
    seen := seen || g.id; found := found || (k ->> 'odds')::int;
    rows := rows || jsonb_build_object('game', g.id, 'market', e ->> 'market', 'side', e ->> 'side', 'line', k -> 'line', 'odds', k -> 'odds',
      'player_id', pl, 'player', (select name from nba.players where id = pl), 'source', o.source);
  end loop;
  total := nba.total_odds(found);
  if total > 100000 then perform nba.fail('Общий коэффициент не может быть больше 1000'); end if;
  if nba.balance(u) < p_stake::bigint * 100 then perform nba.fail('Не хватает денег на балансе'); end if;
  insert into nba.bets (user_id, odds, stake, placed, req_key, live, status)
  values (u, total, p_stake, clock_timestamp(), p_key, is_live, case when is_live then 'check' else 'pending' end) returning id into b;
  insert into nba.legs (bet_id, game_id, market, side, line, odds, player_id, player, source)
  select b, x ->> 'game', x ->> 'market', x ->> 'side', (x ->> 'line')::numeric, (x ->> 'odds')::int, x ->> 'player_id', x ->> 'player', x ->> 'source' from jsonb_array_elements(rows) x;
  insert into nba.ledger (user_id, kind, ref, amount) values (u, 'stake', b::text, -p_stake::bigint * 100);
  return public.nba_state(p_token);
end $$;

-- Удаление своей ставки: только пока не начался ни один её матч. Деньги возвращаются целиком.
create or replace function nba.remove_bet(u bigint, p_bet bigint) returns void language plpgsql set search_path = '' as $$
declare b nba.bets;
begin
  perform 1 from nba.users where id = u for update; -- та же очередь, что у ставок и пополнений
  -- сначала события, потом ставка: в том же порядке их занимает расчёт, иначе они могли бы ждать друг друга
  perform 1 from nba.legs l join nba.bets x on x.id = l.bet_id where x.id = p_bet and x.user_id = u order by l.game_id for update of l;
  select * into b from nba.bets where id = p_bet and user_id = u for update;
  if b.id is null then perform nba.fail('Ставка не найдена'); end if;
  if b.status = 'removed' then return; end if;
  if b.live then perform nba.fail('Лайв-ставку нельзя удалить или изменить'); end if;
  if b.status <> 'pending' then perform nba.fail('Ставка уже рассчитана'); end if;
  if exists (select 1 from nba.legs l join nba.games g on g.id = l.game_id
             where l.bet_id = b.id and (l.status <> 'pending' or g.state <> 'pre' or g.start <= clock_timestamp())) then
    perform nba.fail('Матч уже начался, ставку нельзя удалить или изменить'); end if;
  if nba.topped_after(u, b.id) then perform nba.fail('После этой ставки ты пополнял баланс, её уже нельзя удалить или изменить'); end if;
  update nba.bets set status = 'removed', payout = b.stake::bigint * 100, settled = clock_timestamp() where id = b.id;
  update nba.legs set status = 'push' where bet_id = b.id;
  insert into nba.ledger (user_id, kind, ref, amount) values (u, 'payout', b.id::text, b.stake::bigint * 100);
end $$;
create or replace function public.nba_remove(p_token text, p_bet bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform nba.remove_bet(nba.auth(p_token), p_bet);
  return public.nba_state(p_token);
end $$;
-- Изменение: старая ставка удаляется, новая принимается по текущим коэффициентам. Если новую принять нельзя,
-- ошибка откатывает всё, и старая остаётся как была.
create or replace function public.nba_change(p_token text, p_bet bigint, p_key uuid, p_legs jsonb, p_stake int) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare u bigint := nba.auth(p_token);
begin
  perform 1 from nba.users where id = u for update;
  if exists (select 1 from nba.bets where user_id = u and req_key = p_key) then return public.nba_state(p_token); end if;
  if exists (select 1 from nba.bets where id = p_bet and user_id = u and status = 'removed') then perform nba.fail('Эта ставка уже удалена или изменена'); end if;
  perform nba.remove_bet(u, p_bet);
  return public.nba_place(p_token, p_key, p_legs, p_stake);
end $$;

-- Пополнение по коду, только когда на балансе меньше topup_below
create or replace function public.nba_topup(p_token text, p_code text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare u bigint := nba.auth(p_token); s nba.settings;
begin
  perform 1 from nba.users where id = u for update; -- два запроса сразу не дадут двух пополнений
  select * into s from nba.settings;
  if nba.balance(u) >= s.topup_below * 100 then perform nba.fail(format('Пополнить можно, когда на балансе меньше %s €', s.topup_below)); end if;
  if upper(trim(coalesce(p_code, ''))) <> upper(s.topup_code) then perform nba.fail('Неверный код'); end if;
  insert into nba.ledger (user_id, kind, ref, amount)
  select u, 'topup', (count(*) + 1)::text, s.topup_amount * 100 from nba.ledger where user_id = u and kind = 'topup';
  return public.nba_state(p_token);
end $$;

-- Права: внешним ролям только эти функции, внутренности закрыты
revoke all on all tables in schema nba from public;
revoke all on all functions in schema nba from public;
do $$ declare r text; f text; begin
  foreach f in array array['nba_register(text,text,text)', 'nba_login(text,text)', 'nba_reset(text)', 'nba_new_password(text,text,text)', 'nba_logout(text)', 'nba_state(text)', 'nba_poll(text,jsonb)', 'nba_props(text,text)', 'nba_topup(text,text)',
                           'nba_place(text,uuid,jsonb,int)', 'nba_profile(text,text,text)', 'nba_official(text,bigint,text)', 'nba_teams(text,jsonb)', 'nba_forecast(text,text,jsonb,boolean)', 'nba_remove(text,bigint)', 'nba_change(text,bigint,uuid,jsonb,int)'] loop
    execute 'revoke all on function public.' || f || ' from public';
    foreach r in array array['anon', 'authenticated'] loop
      if exists (select 1 from pg_roles where rolname = r) then
        execute format('revoke all on schema nba from %I', r);
        execute 'grant execute on function public.' || f || ' to ' || quote_ident(r);
      end if;
    end loop;
  end loop;
end $$;

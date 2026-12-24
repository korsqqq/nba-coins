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
create table if not exists nba.sessions (
  token_hash text primary key,
  user_id bigint not null references nba.users on delete cascade,
  expires timestamptz not null);
create table if not exists nba.attempts (key text not null, at timestamptz not null default clock_timestamp());
create index if not exists attempts_key on nba.attempts (key, at);
create table if not exists nba.games (
  id text primary key, start timestamptz not null, state text not null,
  data jsonb not null, updated timestamptz not null);
create index if not exists games_start on nba.games (start);
create table if not exists nba.bets (
  id bigint generated always as identity primary key,
  user_id bigint not null references nba.users, game_id text not null references nba.games,
  market text not null check (market in ('ml', 'spread', 'total')),
  side text not null check (side in ('home', 'away', 'over', 'under')),
  line numeric, odds int not null check (odds > 100), stake int not null check (stake > 0),
  status text not null default 'pending' check (status in ('pending', 'won', 'lost', 'push')),
  payout bigint not null default 0, placed timestamptz not null, settled timestamptz);
create index if not exists bets_pending on nba.bets (game_id) where status = 'pending';
-- Суммы в центах. Баланс = сумма журнала, unique не даёт провести операцию дважды.
create table if not exists nba.ledger (
  id bigint generated always as identity primary key,
  user_id bigint not null references nba.users,
  kind text not null check (kind in ('start', 'topup', 'stake', 'payout')), ref text not null,
  amount bigint not null, at timestamptz not null default clock_timestamp(),
  unique (user_id, kind, ref));

-- Второй рубеж: RLS без единой политики запрещает прямой доступ любым внешним ролям
do $$ declare t text; begin
  foreach t in array array['settings','users','sessions','attempts','games','bets','ledger'] loop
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

create or replace function nba.parse_team(c jsonb, w text) returns jsonb language sql immutable set search_path = '' as $$
  select jsonb_build_object('name', coalesce(x #>> '{team,shortDisplayName}', x #>> '{team,displayName}'),
    'abbr', x #>> '{team,abbreviation}', 'logo', x #>> '{team,logo}',
    'color', case when x #>> '{team,color}' ~ '^[0-9A-Fa-f]{6}$' then x #>> '{team,color}' end,
    'score', case when x ->> 'score' ~ '^[0-9]+$' then (x ->> 'score')::int end)
  from jsonb_array_elements(c -> 'competitors') x where x ->> 'homeAway' = w limit 1
$$;

create or replace function nba.ingest(p jsonb) returns int language plpgsql set search_path = '' as $$
declare e jsonb; c jsonb; t jsonb; g jsonb; n int := 0;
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
      insert into nba.games values (e ->> 'id', (e ->> 'date')::timestamptz, t ->> 'state', g, clock_timestamp())
      on conflict (id) do update set start = excluded.start, state = excluded.state, data = excluded.data, updated = excluded.updated;
      n := n + 1;
    exception when others then raise warning 'Пропущен матч %: %', e ->> 'id', sqlerrm;
    end;
  end loop;
  return n;
end $$;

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

-- p_days: дни (по восточному времени США), за которые ESPN только что успешно ответил
create or replace function nba.settle(p_days text[] default '{}') returns int language plpgsql set search_path = '' as $$
declare b record; r text; paid bigint; n int := 0;
begin
  for b in select x.*, g.data, g.start, g.state from nba.bets x join nba.games g on g.id = x.game_id
           where x.status = 'pending' order by x.id for update of x loop
    r := null;
    if b.data ->> 'status' in ('STATUS_POSTPONED', 'STATUS_CANCELED', 'STATUS_CANCELLED', 'STATUS_FORFEIT') then r := 'push';
    elsif b.state = 'post' and (b.data ->> 'completed')::boolean and (b.data #>> '{home,score}')::int > 0 and (b.data #>> '{away,score}')::int > 0 then
      r := nba.outcome(b.market, b.side, b.line, (b.data #>> '{home,score}')::int, (b.data #>> '{away,score}')::int);
    elsif clock_timestamp() - b.start > interval '4 days' and to_char(b.start at time zone 'America/New_York', 'YYYYMMDD') = any (p_days) then r := 'push';
    end if;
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
  if exists (select 1 from nba.users where name_key = lower(v_name)) then return jsonb_build_object('error', 'Такое имя уже занято'); end if;
  insert into nba.users (name, name_key, hash)
  values (v_name, lower(v_name), extensions.crypt(p_password, extensions.gen_salt('bf', 10))) returning id into u;
  insert into nba.ledger (user_id, kind, ref, amount) values (u, 'start', '1', s.start_bonus * 100);
  return jsonb_build_object('token', nba.new_session(u));
end $$;

create or replace function public.nba_login(p_name text, p_password text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare k text := left(lower(trim(coalesce(p_name, ''))), 40); u nba.users;
begin
  delete from nba.attempts where at < clock_timestamp() - interval '1 day';
  if nba.blocked(k, 10) then return jsonb_build_object('error', 'Слишком много попыток, подожди 10 минут'); end if;
  select * into u from nba.users where name_key = k;
  if u.id is null or extensions.crypt(left(coalesce(p_password, ''), 200), u.hash) <> u.hash then
    insert into nba.attempts (key) values (k);
    return jsonb_build_object('error', 'Неверное имя или пароль');
  end if;
  return jsonb_build_object('token', nba.new_session(u.id));
end $$;

create or replace function public.nba_logout(p_token text) returns void language sql security definer set search_path = '' as
$$ delete from nba.sessions where token_hash = encode(extensions.digest(coalesce(p_token, ''), 'sha256'), 'hex') $$;

create or replace function nba.ms(t timestamptz) returns bigint language sql immutable set search_path = '' as
$$ select (extract(epoch from t) * 1000)::bigint $$;

create or replace function public.nba_state(p_token text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare u bigint := nba.auth(p_token); s nba.settings;
begin
  select * into s from nba.settings;
  return jsonb_build_object(
    'me', (select jsonb_build_object('id', id, 'name', name, 'balance', nba.balance(id)) from nba.users where id = u),
    'rules', jsonb_build_object('start', s.start_bonus, 'topup', s.topup_amount, 'below', s.topup_below), 'now', nba.ms(clock_timestamp()),
    'sync', jsonb_build_object('last', nba.ms(s.last_sync), 'error', s.sync_error),
    'users', (select jsonb_agg(jsonb_build_object('id', x.id, 'name', x.name, 'balance', nba.balance(x.id),
      'topups', (select count(*) from nba.ledger l where l.user_id = x.id and l.kind = 'topup'),
      'deposited', (select coalesce(sum(amount), 0) from nba.ledger l where l.user_id = x.id and l.kind in ('start', 'topup'))) order by x.id) from nba.users x),
    'games', (select coalesce(jsonb_agg(g.data || jsonb_build_object('start', nba.ms(g.start)) order by g.start, g.id), '[]')
      from nba.games g where g.start between now() - interval '36 hours' and now() + interval '4 days'),
    'bets', (select coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'user_id', b.user_id, 'user', w.name, 'game_id', b.game_id,
      'market', b.market, 'side', b.side, 'line', b.line, 'odds', b.odds, 'stake', b.stake, 'status', b.status, 'payout', b.payout,
      'placed', nba.ms(b.placed), 'settled', nba.ms(b.settled),
      'game', jsonb_build_object('start', nba.ms(g.start), 'state', g.state, 'detail', g.data -> 'detail', 'home', g.data -> 'home', 'away', g.data -> 'away'))
      order by b.placed desc, b.id desc), '[]')
      from nba.bets b join nba.users w on w.id = b.user_id join nba.games g on g.id = b.game_id));
end $$;

-- p_odds и p_line — то, что игрок видел на экране. Записываются только значения из базы.
-- p_key — номер попытки от браузера: повтор того же запроса не создаёт вторую ставку.
alter table nba.bets add column if not exists req_key uuid;
create unique index if not exists bets_req on nba.bets (user_id, req_key);

create or replace function public.nba_place_bet(p_token text, p_key uuid, p_game text, p_market text, p_side text, p_odds int, p_line numeric, p_stake int)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare u bigint := nba.auth(p_token); g nba.games; k jsonb; b bigint;
begin
  perform 1 from nba.users where id = u for update; -- ставки одного игрока идут по очереди
  if p_key is null then perform nba.fail('Обнови страницу'); end if;
  if exists (select 1 from nba.bets where user_id = u and req_key = p_key) then return public.nba_state(p_token); end if;
  if p_stake is null or p_stake < 1 then perform nba.fail('Ставка: целое число евро, минимум 1'); end if;
  select * into g from nba.games where id = p_game;
  if g.id is null then perform nba.fail('Матч не найден'); end if;
  if g.state <> 'pre' or g.start <= clock_timestamp() or g.data ->> 'status' <> 'STATUS_SCHEDULED' then perform nba.fail('Приём ставок на этот матч закрыт'); end if;
  if clock_timestamp() - g.updated > interval '15 minutes' then perform nba.fail('Коэффициенты устарели, попробуй через пару минут'); end if;
  k := g.data -> 'odds' -> p_market -> p_side;
  if k is null or jsonb_typeof(k) <> 'object' then perform nba.fail('Этой ставки сейчас нет в линии'); end if;
  if (k ->> 'odds')::int is distinct from p_odds or (k ->> 'line')::numeric is distinct from p_line then
    perform nba.fail('Коэффициент изменился, проверь его и поставь снова'); end if;
  if nba.balance(u) < p_stake::bigint * 100 then perform nba.fail('Не хватает денег на балансе'); end if;
  insert into nba.bets (user_id, game_id, market, side, line, odds, stake, placed, req_key)
  values (u, g.id, p_market, p_side, (k ->> 'line')::numeric, (k ->> 'odds')::int, p_stake, clock_timestamp(), p_key) returning id into b;
  insert into nba.ledger (user_id, kind, ref, amount) values (u, 'stake', b::text, -p_stake::bigint * 100);
  return public.nba_state(p_token);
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
  foreach f in array array['nba_register(text,text,text)', 'nba_login(text,text)', 'nba_logout(text)', 'nba_state(text)', 'nba_topup(text,text)',
                           'nba_place_bet(text,uuid,text,text,text,int,numeric,int)'] loop
    execute 'revoke all on function public.' || f || ' from public';
    foreach r in array array['anon', 'authenticated'] loop
      if exists (select 1 from pg_roles where rolname = r) then
        execute format('revoke all on schema nba from %I', r);
        execute 'grant execute on function public.' || f || ' to ' || quote_ident(r);
      end if;
    end loop;
  end loop;
end $$;

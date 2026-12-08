-- Blocks (a street, a building, a mobile-home park) and the people who look
-- out for each other there. Every table here is reachable through the Data
-- API only through the grants and row level security policies below.

create schema if not exists private;
grant usage on schema private to authenticated, service_role;

------------------------------------------------------------------------------
-- Helpers that hold no data of their own
------------------------------------------------------------------------------

-- Great-circle distance in metres. A block is a few hundred metres across, so
-- this is close enough to walking distance for matching, and it needs no
-- extension (PostGIS is not available on the local stack).
create function private.distance_m(lat1 double precision, lon1 double precision,
                                   lat2 double precision, lon2 double precision)
returns double precision
language sql immutable parallel safe
set search_path = ''
as $$
  select 2 * 6371008.8 * asin(least(1, sqrt(
           power(sin(radians(lat2 - lat1) / 2), 2)
         + cos(radians(lat1)) * cos(radians(lat2)) * power(sin(radians(lon2 - lon1) / 2), 2))))
$$;

-- Mirrors src/lib/risk.ts. It only decides who is knocked on first.
create function private.risk_score(factors text[])
returns integer
language sql immutable parallel safe
set search_path = ''
as $$
  select coalesce(sum(case f
           when 'lives_alone' then 3 when 'no_cooling' then 3
           when 'age_75_plus' then 2 when 'heat_sensitive_meds' then 2
           when 'chronic_illness' then 2 when 'cognitive' then 2
           when 'limited_mobility' then 1 when 'top_floor' then 1
           when 'no_phone' then 1 else 0 end), 0)::integer
  from unnest(factors) as f
$$;

-- Six characters people can read over the phone: no 0/O or 1/I.
create function private.new_invite_code()
returns text
language sql volatile
set search_path = ''
as $$
  select string_agg(substr('ABCDEFGHJKLMNPQRSTUVWXYZ23456789', 1 + floor(random() * 32)::int, 1), '')
  from generate_series(1, 6)
$$;

grant execute on function private.distance_m(double precision, double precision, double precision, double precision)
  to authenticated, service_role;
grant execute on function private.risk_score(text[]) to authenticated, service_role;
grant execute on function private.new_invite_code() to authenticated, service_role;

------------------------------------------------------------------------------
-- blocks
------------------------------------------------------------------------------

create table public.blocks (
  id                      uuid primary key default gen_random_uuid(),
  name                    text not null check (char_length(btrim(name)) between 2 and 80),
  lat                     double precision not null check (lat between -90 and 90),
  lon                     double precision not null check (lon between -180 and 180),
  timezone                text not null default 'UTC' check (char_length(timezone) between 1 and 64),
  units                   text not null default 'C' check (units in ('C', 'F')),
  -- A round opens when the "feels like" high reaches this...
  feels_like_threshold_c  numeric(4,1) not null default 32.0 check (feels_like_threshold_c between 20 and 50),
  -- ...or when the night never cools below this.
  night_threshold_c       numeric(4,1) not null default 24.0 check (night_threshold_c between 15 and 35),
  -- Local hour by which every neighbor should have been reached.
  check_by_hour           smallint not null default 13 check (check_by_hour between 8 and 20),
  emergency_number        text not null default '911' check (emergency_number ~ '^[0-9+ ]{2,15}$'),
  invite_code             text not null unique default private.new_invite_code()
                            check (invite_code ~ '^[A-Z2-9]{6}$'),
  is_demo                 boolean not null default false,
  created_by              text not null default auth.uid() references auth."user"(id) on delete cascade,
  created_at              timestamptz not null default now()
);

create index blocks_created_by_idx on public.blocks (created_by);

------------------------------------------------------------------------------
-- members: captains coordinate, knockers knock. A member with no user_id is a
-- volunteer who does not use the app; the captain logs check-ins for them.
------------------------------------------------------------------------------

create table public.members (
  id            uuid primary key default gen_random_uuid(),
  block_id      uuid not null references public.blocks(id) on delete cascade,
  user_id       text references auth."user"(id) on delete cascade,
  role          text not null default 'knocker' check (role in ('captain', 'knocker')),
  display_name  text not null check (char_length(btrim(display_name)) between 1 and 60),
  phone         text check (char_length(phone) <= 30),
  -- Roughly where they start from, for walking-distance matching. Captains see it, nobody else.
  home_lat      double precision check (home_lat between -90 and 90),
  home_lon      double precision check (home_lon between -180 and 180),
  available     boolean not null default true,
  created_at    timestamptz not null default now(),
  unique (block_id, user_id)
);

create index members_user_idx on public.members (user_id);
create index members_block_idx on public.members (block_id);

-- Who am I, where? Policies on members can't read members themselves (that
-- recurses), so they read through these. They return only the caller's rows.
create function private.my_member_ids()
returns setof uuid
language sql stable security definer
set search_path = ''
as $$ select m.id from public.members m where m.user_id = (select auth.uid()) $$;

create function private.my_block_ids()
returns setof uuid
language sql stable security definer
set search_path = ''
as $$ select m.block_id from public.members m where m.user_id = (select auth.uid()) $$;

create function private.my_captain_block_ids()
returns setof uuid
language sql stable security definer
set search_path = ''
as $$ select m.block_id from public.members m where m.user_id = (select auth.uid()) and m.role = 'captain' $$;

revoke execute on function private.my_member_ids() from public;
revoke execute on function private.my_block_ids() from public;
revoke execute on function private.my_captain_block_ids() from public;
grant execute on function private.my_member_ids() to authenticated;
grant execute on function private.my_block_ids() to authenticated;
grant execute on function private.my_captain_block_ids() to authenticated;

------------------------------------------------------------------------------
-- blocks: policies
------------------------------------------------------------------------------

alter table public.blocks enable row level security;

create policy blocks_select on public.blocks for select to authenticated
  using (id in (select private.my_block_ids()) or created_by = (select auth.uid()));

create policy blocks_insert on public.blocks for insert to authenticated
  with check (created_by = (select auth.uid()));

create policy blocks_update on public.blocks for update to authenticated
  using (id in (select private.my_captain_block_ids()))
  with check (id in (select private.my_captain_block_ids()));

create policy blocks_delete on public.blocks for delete to authenticated
  using (id in (select private.my_captain_block_ids()));

grant select, delete on public.blocks to authenticated;
grant insert (name, lat, lon, timezone, units, feels_like_threshold_c, night_threshold_c,
              check_by_hour, emergency_number, is_demo)
  on public.blocks to authenticated;
grant update (name, lat, lon, timezone, units, feels_like_threshold_c, night_threshold_c,
              check_by_hour, emergency_number, invite_code)
  on public.blocks to authenticated;

------------------------------------------------------------------------------
-- members: policies
------------------------------------------------------------------------------

alter table public.members enable row level security;

-- You see yourself and your blocks' captains (so you know who to call).
-- Captains see everyone on their blocks.
create policy members_select on public.members for select to authenticated using (
  user_id = (select auth.uid())
  or block_id in (select private.my_captain_block_ids())
  or (role = 'captain' and block_id in (select private.my_block_ids()))
);

-- Whoever creates a block becomes its first captain. Captains add volunteers
-- who don't use the app. Everyone else joins with an invite code (join_block).
create policy members_insert on public.members for insert to authenticated with check (
  (user_id = (select auth.uid()) and role = 'captain'
     and block_id in (select b.id from public.blocks b where b.created_by = (select auth.uid())))
  or (user_id is null and role = 'knocker' and block_id in (select private.my_captain_block_ids()))
);

create policy members_update on public.members for update to authenticated
  using (user_id = (select auth.uid()) or block_id in (select private.my_captain_block_ids()))
  with check (user_id = (select auth.uid()) or block_id in (select private.my_captain_block_ids()));

create policy members_delete on public.members for delete to authenticated
  using (user_id = (select auth.uid()) or block_id in (select private.my_captain_block_ids()));

grant select, delete on public.members to authenticated;
grant insert (block_id, user_id, role, display_name, phone, home_lat, home_lon, available)
  on public.members to authenticated;
grant update (role, display_name, phone, home_lat, home_lon, available)
  on public.members to authenticated;

-- A knocker may edit their own row, but only a captain may change a role.
create function private.guard_member_role()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.role is distinct from old.role
     and (select auth.uid()) is not null
     and old.block_id not in (select private.my_captain_block_ids()) then
    raise exception 'Only a captain can change someone''s role.' using errcode = '42501';
  end if;
  return new;
end
$$;
grant execute on function private.guard_member_role() to authenticated, service_role;

create trigger members_guard_role before update on public.members
  for each row execute function private.guard_member_role();

------------------------------------------------------------------------------
-- Joining with an invite code. The caller can't read a block before joining
-- it, so the lookup runs as the function's owner; it returns only the id of
-- the block the code names and adds only the caller, as a knocker.
------------------------------------------------------------------------------

create function public.join_block(p_code text, p_display_name text)
returns uuid
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_uid   text := (select auth.uid());
  v_block uuid;
begin
  if v_uid is null then
    raise exception 'Sign in first.' using errcode = '42501';
  end if;
  select b.id into v_block from public.blocks b where b.invite_code = upper(btrim(p_code));
  if v_block is null then
    raise exception 'That invite code does not match any block.' using errcode = 'P0002';
  end if;
  insert into public.members (block_id, user_id, role, display_name)
  values (v_block, v_uid, 'knocker', coalesce(nullif(btrim(p_display_name), ''), 'Neighbor'))
  on conflict (block_id, user_id) do nothing;
  return v_block;
end
$$;

revoke execute on function public.join_block(text, text) from public, anon;
grant execute on function public.join_block(text, text) to authenticated;

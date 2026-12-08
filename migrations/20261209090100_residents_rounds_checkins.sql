-- The neighbors on the check-in list, heat rounds, who knocks on whose door,
-- and what they found.
--
-- The privacy rule this app is built around lives here, in the database, not
-- in the page: a volunteer can read a neighbor's name and address only while
-- a heat round is open on their block, only if they are assigned to that
-- neighbor, and (for a backup) only once the first knock is overdue or went
-- unanswered. When the round ends, the rows disappear from their view again.

------------------------------------------------------------------------------
-- residents
------------------------------------------------------------------------------

create table public.residents (
  id                 uuid primary key default gen_random_uuid(),
  block_id           uuid not null references public.blocks(id) on delete cascade,
  full_name          text not null check (char_length(btrim(full_name)) between 1 and 80),
  address            text not null check (char_length(btrim(address)) between 1 and 160),
  lat                double precision not null check (lat between -90 and 90),
  lon                double precision not null check (lon between -180 and 180),
  phone              text check (char_length(phone) <= 30),
  contact_pref       text not null default 'knock' check (contact_pref in ('knock', 'call', 'either')),
  risk_factors       text[] not null default '{}' check (risk_factors <@ array[
                       'lives_alone', 'no_cooling', 'age_75_plus', 'heat_sensitive_meds',
                       'chronic_illness', 'cognitive', 'limited_mobility', 'top_floor', 'no_phone']::text[]),
  access_notes       text check (char_length(access_notes) <= 400),
  emergency_contact  text check (char_length(emergency_contact) <= 120),
  -- How and when the neighbor agreed to be on the list. Required.
  consent_note       text not null check (char_length(btrim(consent_note)) between 3 and 200),
  active             boolean not null default true,
  added_by           text default auth.uid() references auth."user"(id) on delete set null,
  created_at         timestamptz not null default now(),
  unique (id, block_id)
);

create index residents_block_idx on public.residents (block_id);

------------------------------------------------------------------------------
-- rounds: one heat event on one block. Opened by the forecast (the scheduled
-- sentinel, as service_role), by a captain by hand, or as a drill on a demo block.
------------------------------------------------------------------------------

create table public.rounds (
  id                uuid primary key default gen_random_uuid(),
  block_id          uuid not null references public.blocks(id) on delete cascade,
  trigger           text not null check (trigger in ('hot_day', 'hot_night', 'both', 'manual', 'drill')),
  reason            text not null check (char_length(reason) between 1 and 300),
  feels_like_max_c  numeric(4,1),
  night_min_c       numeric(4,1),
  opened_at         timestamptz not null default now(),
  check_by          timestamptz not null,   -- every first knock is due by now
  ends_at           timestamptz not null,   -- addresses stop being visible at this time
  closed_at         timestamptz,            -- set when a captain ends it early
  opened_by         text default auth.uid() references auth."user"(id) on delete set null,
  notified_at       timestamptz,            -- set by the sentinel once pushes went out
  escalated_at      timestamptz,            -- set by the sentinel once backups were alerted
  constraint rounds_window check (check_by > opened_at and ends_at > check_by),
  unique (id, block_id)
);

create index rounds_block_idx on public.rounds (block_id, opened_at desc);

------------------------------------------------------------------------------
-- assignments: rank 1 knocks first; rank 2 is the backup.
------------------------------------------------------------------------------

create table public.assignments (
  id            uuid primary key default gen_random_uuid(),
  round_id      uuid not null,
  block_id      uuid not null,
  resident_id   uuid not null,
  member_id     uuid not null references public.members(id) on delete cascade,
  rank          smallint not null check (rank in (1, 2)),
  visible_from  timestamptz not null,
  distance_m    integer,
  foreign key (round_id, block_id) references public.rounds(id, block_id) on delete cascade,
  foreign key (resident_id, block_id) references public.residents(id, block_id) on delete cascade,
  unique (round_id, resident_id, rank)
);

create index assignments_member_idx on public.assignments (member_id);
create index assignments_round_idx on public.assignments (round_id);

------------------------------------------------------------------------------
-- checkins: what a knock (or a call) found.
------------------------------------------------------------------------------

create table public.checkins (
  id              uuid primary key default gen_random_uuid(),
  round_id        uuid not null,
  block_id        uuid not null,
  resident_id     uuid not null,
  member_id       uuid references public.members(id) on delete set null,
  recorded_by     text not null default auth.uid() references auth."user"(id) on delete cascade,
  at              timestamptz not null default now(),
  method          text not null default 'knock' check (method in ('knock', 'call')),
  outcome         text not null check (outcome in ('ok', 'needs_help', 'emergency', 'no_answer')),
  indoor_temp_c   numeric(4,1) check (indoor_temp_c between 5 and 60),
  cooling         text check (cooling in ('ac_working', 'fan_only', 'none')),
  has_water       boolean,
  warning_signs   text[] not null default '{}' check (warning_signs <@ array[
                    'confused', 'hot_dry_skin', 'fainted', 'vomiting', 'rapid_pulse',
                    'heavy_sweating', 'dizzy', 'cramps', 'headache']::text[]),
  note            text check (char_length(note) <= 500),
  foreign key (round_id, block_id) references public.rounds(id, block_id) on delete cascade,
  foreign key (resident_id, block_id) references public.residents(id, block_id) on delete cascade
);

create index checkins_round_idx on public.checkins (round_id, resident_id, at);
create index checkins_recorded_by_idx on public.checkins (recorded_by);

------------------------------------------------------------------------------
-- The gate. Residents the caller may see right now, and why.
------------------------------------------------------------------------------

create function private.my_open_resident_ids()
returns setof uuid
language sql stable security definer
set search_path = ''
as $$
  select a.resident_id
  from public.assignments a
  join public.rounds r  on r.id = a.round_id
  join public.members m on m.id = a.member_id
  where m.user_id = (select auth.uid())
    and r.closed_at is null
    and now() >= r.opened_at
    and now() <  r.ends_at
    and (
      a.rank = 1
      or now() >= a.visible_from
      or exists (
        select 1 from public.checkins c
        where c.round_id = a.round_id and c.resident_id = a.resident_id
          and c.outcome = 'no_answer' and c.at <= now()
      )
    )
$$;

revoke execute on function private.my_open_resident_ids() from public;
grant execute on function private.my_open_resident_ids() to authenticated;

------------------------------------------------------------------------------
-- residents: policies. Captains manage the list; knockers see a neighbor only
-- through the gate above.
------------------------------------------------------------------------------

alter table public.residents enable row level security;

create policy residents_select on public.residents for select to authenticated using (
  block_id in (select private.my_captain_block_ids())
  or id in (select private.my_open_resident_ids())
);
create policy residents_insert on public.residents for insert to authenticated
  with check (block_id in (select private.my_captain_block_ids()));
create policy residents_update on public.residents for update to authenticated
  using (block_id in (select private.my_captain_block_ids()))
  with check (block_id in (select private.my_captain_block_ids()));
create policy residents_delete on public.residents for delete to authenticated
  using (block_id in (select private.my_captain_block_ids()));

grant select, delete on public.residents to authenticated;
grant insert (block_id, full_name, address, lat, lon, phone, contact_pref, risk_factors,
              access_notes, emergency_contact, consent_note, active)
  on public.residents to authenticated;
grant update (full_name, address, lat, lon, phone, contact_pref, risk_factors,
              access_notes, emergency_contact, consent_note, active)
  on public.residents to authenticated;

------------------------------------------------------------------------------
-- rounds: policies. Everyone on a block sees its rounds; captains open
-- (through public.open_round) and close them.
------------------------------------------------------------------------------

alter table public.rounds enable row level security;

create policy rounds_select on public.rounds for select to authenticated
  using (block_id in (select private.my_block_ids()));
create policy rounds_insert on public.rounds for insert to authenticated
  with check (block_id in (select private.my_captain_block_ids()) and opened_by = (select auth.uid()));
create policy rounds_update on public.rounds for update to authenticated
  using (block_id in (select private.my_captain_block_ids()))
  with check (block_id in (select private.my_captain_block_ids()));

grant select on public.rounds to authenticated;
grant insert (block_id, trigger, reason, feels_like_max_c, night_min_c, check_by, ends_at)
  on public.rounds to authenticated;
grant update (closed_at) on public.rounds to authenticated;

------------------------------------------------------------------------------
-- assignments: policies. You see your own; captains see and change them all.
------------------------------------------------------------------------------

alter table public.assignments enable row level security;

create policy assignments_select on public.assignments for select to authenticated using (
  member_id in (select private.my_member_ids())
  or block_id in (select private.my_captain_block_ids())
);
create policy assignments_insert on public.assignments for insert to authenticated
  with check (block_id in (select private.my_captain_block_ids()));
create policy assignments_update on public.assignments for update to authenticated
  using (block_id in (select private.my_captain_block_ids()))
  with check (block_id in (select private.my_captain_block_ids()));
create policy assignments_delete on public.assignments for delete to authenticated
  using (block_id in (select private.my_captain_block_ids()));

grant select, delete on public.assignments to authenticated;
grant insert (round_id, block_id, resident_id, member_id, rank, visible_from, distance_m)
  on public.assignments to authenticated;
grant update (member_id) on public.assignments to authenticated;

------------------------------------------------------------------------------
-- checkins: policies. A knocker records check-ins only for a neighbor the gate
-- shows them, as themselves, timed now. Captains record for anyone on their
-- block (a volunteer who phoned it in). Only demo blocks may hold check-ins
-- timed in the future: the drill replays them as their time comes, because
-- no row is visible before its own timestamp.
------------------------------------------------------------------------------

alter table public.checkins enable row level security;

create policy checkins_select on public.checkins for select to authenticated using (
  at <= now()
  and (
    block_id in (select private.my_captain_block_ids())
    or recorded_by = (select auth.uid())
    or member_id in (select private.my_member_ids())
  )
);

create policy checkins_insert on public.checkins for insert to authenticated with check (
  recorded_by = (select auth.uid())
  and (
    (
      member_id in (select private.my_member_ids())
      and resident_id in (select private.my_open_resident_ids())
      and at <= now() + interval '2 minutes'
    )
    or (
      block_id in (select private.my_captain_block_ids())
      and (at <= now() + interval '2 minutes'
           or block_id in (select b.id from public.blocks b where b.is_demo))
    )
  )
);

grant select on public.checkins to authenticated;
grant insert (round_id, block_id, resident_id, member_id, at, method, outcome, indoor_temp_c,
              cooling, has_water, warning_signs, note)
  on public.checkins to authenticated;

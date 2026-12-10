-- Places to cool off: a cooling center, a library, a store with AC and seats.
-- They are public places, so every member of a block may read its list;
-- captains keep it. The knock page shows the one nearest each neighbor's door,
-- since "help them get somewhere cool" is only useful if you know where.

create table public.cool_places (
  id          uuid primary key default gen_random_uuid(),
  block_id    uuid not null references public.blocks(id) on delete cascade,
  name        text not null check (char_length(btrim(name)) between 2 and 80),
  address     text not null check (char_length(btrim(address)) between 2 and 160),
  lat         double precision not null check (lat between -90 and 90),
  lon         double precision not null check (lon between -180 and 180),
  hours       text check (char_length(hours) <= 80),
  note        text check (char_length(note) <= 200),
  created_at  timestamptz not null default now()
);

create index cool_places_block_idx on public.cool_places (block_id);

alter table public.cool_places enable row level security;

create policy cool_places_select on public.cool_places for select to authenticated
  using (block_id in (select private.my_block_ids()));

create policy cool_places_insert on public.cool_places for insert to authenticated
  with check (block_id in (select private.my_captain_block_ids()));

create policy cool_places_update on public.cool_places for update to authenticated
  using (block_id in (select private.my_captain_block_ids()))
  with check (block_id in (select private.my_captain_block_ids()));

create policy cool_places_delete on public.cool_places for delete to authenticated
  using (block_id in (select private.my_captain_block_ids()));

grant select, delete on public.cool_places to authenticated;
grant insert (block_id, name, address, lat, lon, hours, note) on public.cool_places to authenticated;
grant update (name, address, lat, lon, hours, note) on public.cool_places to authenticated;

------------------------------------------------------------------------------
-- The demo block gets three made-up places, one inside the court and two a
-- short way off, so the knock page has something to point at.
------------------------------------------------------------------------------

create or replace function public.create_demo_block(p_display_name text default null)
returns uuid
language plpgsql volatile security invoker
set search_path = ''
as $$
declare
  v_uid   text := (select auth.uid());
  v_block uuid;
begin
  if v_uid is null then
    raise exception 'Sign in first.' using errcode = '42501';
  end if;

  -- One demo block per person: start over cleanly.
  delete from public.blocks b where b.created_by = v_uid and b.is_demo;

  insert into public.blocks (name, lat, lon, timezone, units, feels_like_threshold_c,
                             night_threshold_c, check_by_hour, emergency_number, is_demo)
  values ('Palo Verde Court (demo)', 33.50195, -112.18120, 'America/Phoenix', 'F',
          35.0, 27.0, 12, '911', true)
  returning id into v_block;

  insert into public.members (block_id, user_id, role, display_name, home_lat, home_lon)
  values (v_block, v_uid, 'captain', coalesce(nullif(btrim(p_display_name), ''), 'You'),
          33.501591, -112.180985);

  insert into public.members (block_id, user_id, role, display_name, phone, home_lat, home_lon) values
    (v_block, null, 'knocker', 'Rosa M.',  '(602) 555-0141', 33.503028, -112.182816),
    (v_block, null, 'knocker', 'Dev P.',   '(602) 555-0142', 33.503118, -112.179584),
    (v_block, null, 'knocker', 'Tasha W.', '(602) 555-0143', 33.500872, -112.182708),
    (v_block, null, 'knocker', 'Luis G.',  '(602) 555-0144', 33.500692, -112.179476);

  insert into public.residents (block_id, full_name, address, lat, lon, phone, contact_pref,
                                risk_factors, access_notes, emergency_contact, consent_note) values
    (v_block, 'Emmanuel Okafor', '14 Palo Verde Ct, Apt 3B', 33.502848, -112.182600, '(602) 555-0188', 'either',
     array['lives_alone', 'age_75_plus', 'no_cooling', 'heat_sensitive_meds'],
     'Hard of hearing. Knock loudly, then call. Takes a water pill in the morning.',
     'Ngozi Okafor (daughter) (602) 555-0170', 'Agreed at the June block meeting; daughter present.'),
    (v_block, 'Margaret Begay', '9 Palo Verde Ct', 33.503297, -112.179907, '(602) 555-0189', 'knock',
     array['lives_alone', 'age_75_plus', 'chronic_illness', 'limited_mobility'],
     'Uses a walker; give her a minute to reach the door.',
     'Clinic nurse line (602) 555-0171', 'Agreed in person, May 30.'),
    (v_block, 'Dolores Ruiz', '22 Palo Verde Ct, upstairs', 33.500603, -112.182385, '(602) 555-0190', 'either',
     array['lives_alone', 'age_75_plus', 'top_floor'],
     'Prefers Spanish. Upstairs unit, stairs at the back.',
     'Marco Ruiz (son) (602) 555-0172', 'Agreed by phone with her son, June 2.'),
    (v_block, 'Harold Jensen', '31 Ocotillo Walk', 33.503477, -112.180769, '(602) 555-0191', 'knock',
     array['age_75_plus', 'cognitive', 'heat_sensitive_meds'],
     'Lives with his wife Ruth, who works days. He may not remember you; say you are from the block.',
     'Ruth Jensen (602) 555-0173', 'Ruth signed him up, June 4.'),
    (v_block, 'Lupe Contreras', '40 Ocotillo Walk', 33.500513, -112.179800, '(602) 555-0192', 'call',
     array['no_cooling', 'chronic_illness'],
     'Swamp cooler only. Diabetic.',
     null, 'Asked to join after the June heat warning.'),
    (v_block, 'Walter Kim', '18 Palo Verde Ct, Apt 4D', 33.501411, -112.181092, '(602) 555-0193', 'call',
     array['lives_alone', 'top_floor'],
     'Fourth floor, elevator is often out.',
     'Grace Kim (niece) (602) 555-0174', 'Agreed in person, June 1.'),
    (v_block, 'Frank Delgado', '5 Ocotillo Walk', 33.502309, -112.181846, null, 'knock',
     array['age_75_plus', 'limited_mobility', 'no_phone'],
     'No phone. Side door by the carport. Veteran; likes to talk.',
     'VA caseworker (602) 555-0175', 'Agreed in person, May 28.'),
    (v_block, 'Agnes Thornton', '27 Palo Verde Ct', 33.501411, -112.182277, '(602) 555-0194', 'either',
     array['age_75_plus', 'heat_sensitive_meds'],
     'Often on the back patio in the morning.',
     null, 'Agreed at the June block meeting.');

  insert into public.cool_places (block_id, name, address, lat, lon, hours, note) values
    (v_block, 'Palo Verde Court clubhouse', '2 Palo Verde Ct', 33.501950, -112.181200,
     'Every day 8 am to 8 pm during a heat warning', 'AC, cold water and chairs. If it is locked, call Rosa.'),
    (v_block, 'Mesquite Hall cooling center', '60 Mesquite Rd', 33.505900, -112.184200,
     'Mon to Sat, 10 am to 6 pm', 'Free water, wheelchair access, pets in carriers allowed.'),
    (v_block, 'Corner market', '1 Ocotillo Walk', 33.499600, -112.178800,
     'Every day, 7 am to 10 pm', 'Benches by the front window. Fine for an hour, not for the night.');

  return v_block;
end
$$;

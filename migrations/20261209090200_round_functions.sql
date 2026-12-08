-- Opening a round and matching knockers to neighbors, the counts every
-- member may see, and the demo block with its drill.

------------------------------------------------------------------------------
-- open_round: runs as the caller. A captain opens 'manual' rounds (and
-- 'drill' rounds on demo blocks); only the scheduled sentinel, as
-- service_role, opens forecast rounds. Each active neighbor, highest heat risk
-- first, gets the nearest available knocker who still has room (everyone takes
-- a fair share), then the next-nearest as backup.
------------------------------------------------------------------------------

create function public.open_round(
  p_block             uuid,
  p_trigger           text,
  p_reason            text,
  p_feels_like_max_c  numeric default null,
  p_night_min_c       numeric default null
)
returns uuid
language plpgsql volatile security invoker
set search_path = ''
as $$
declare
  v_uid       text := (select auth.uid());
  v_block     public.blocks;
  v_now       timestamptz := now();
  v_local_day timestamp;
  v_check_by  timestamptz;
  v_ends      timestamptz;
  v_round     uuid;
  v_knockers  integer;
  v_share     integer;
  v_res       record;
  v_first_id  uuid;
  v_first_d   double precision;
  v_second_id uuid;
  v_second_d  double precision;
begin
  if p_trigger not in ('hot_day', 'hot_night', 'both', 'manual', 'drill') then
    raise exception 'Unknown round trigger %.', p_trigger using errcode = '22023';
  end if;

  select * into v_block from public.blocks b where b.id = p_block;
  if not found then
    raise exception 'Block not found.' using errcode = 'P0002';
  end if;

  if p_trigger in ('hot_day', 'hot_night', 'both') and v_uid is not null then
    raise exception 'Only the forecast opens forecast rounds. Open a manual round and say why.'
      using errcode = '42501';
  end if;
  if p_trigger = 'drill' and not v_block.is_demo then
    raise exception 'Drills run on demo blocks only.' using errcode = '22023';
  end if;

  if exists (select 1 from public.rounds r
             where r.block_id = p_block and r.closed_at is null and r.ends_at > v_now) then
    raise exception 'A round is already open on this block.' using errcode = 'P0001';
  end if;

  if p_trigger = 'drill' then
    -- Minutes instead of hours, so a demo shows the whole day.
    v_check_by := v_now + interval '2 minutes';
    v_ends     := v_now + interval '30 minutes';
  else
    v_local_day := date_trunc('day', v_now at time zone v_block.timezone);
    v_check_by  := (v_local_day + make_interval(hours => v_block.check_by_hour)) at time zone v_block.timezone;
    if v_check_by < v_now + interval '2 hours' then
      v_check_by := v_now + interval '3 hours';
    end if;
    v_ends := greatest((v_local_day + interval '22 hours') at time zone v_block.timezone,
                       v_check_by + interval '4 hours');
  end if;

  insert into public.rounds (block_id, trigger, reason, feels_like_max_c, night_min_c, check_by, ends_at)
  values (p_block, p_trigger, left(btrim(p_reason), 300), p_feels_like_max_c, p_night_min_c, v_check_by, v_ends)
  returning id into v_round;

  select count(*) into v_knockers
  from public.members m where m.block_id = p_block and m.available;
  if v_knockers = 0 then
    return v_round;  -- the captain sees every neighbor as unassigned
  end if;

  select ceil(count(*)::numeric / v_knockers)::integer into v_share
  from public.residents r where r.block_id = p_block and r.active;

  for v_res in
    select r.id, r.lat, r.lon
    from public.residents r
    where r.block_id = p_block and r.active
    order by private.risk_score(r.risk_factors) desc, r.full_name, r.id
  loop
    v_first_id := null;
    v_second_id := null;

    select m.id,
           private.distance_m(coalesce(m.home_lat, v_block.lat), coalesce(m.home_lon, v_block.lon), v_res.lat, v_res.lon)
      into v_first_id, v_first_d
    from public.members m
    where m.block_id = p_block and m.available
      and (select count(*) from public.assignments a
           where a.round_id = v_round and a.member_id = m.id and a.rank = 1) < v_share
    order by 2, m.created_at, m.id
    limit 1;

    continue when v_first_id is null;

    insert into public.assignments (round_id, block_id, resident_id, member_id, rank, visible_from, distance_m)
    values (v_round, p_block, v_res.id, v_first_id, 1, v_now, round(v_first_d));

    select m.id,
           private.distance_m(coalesce(m.home_lat, v_block.lat), coalesce(m.home_lon, v_block.lon), v_res.lat, v_res.lon)
      into v_second_id, v_second_d
    from public.members m
    where m.block_id = p_block and m.available and m.id <> v_first_id
    order by 2, m.created_at, m.id
    limit 1;

    if v_second_id is not null then
      insert into public.assignments (round_id, block_id, resident_id, member_id, rank, visible_from, distance_m)
      values (v_round, p_block, v_res.id, v_second_id, 2, v_check_by, round(v_second_d));
    end if;
  end loop;

  return v_round;
end
$$;

revoke execute on function public.open_round(uuid, text, text, numeric, numeric) from public, anon;
grant execute on function public.open_round(uuid, text, text, numeric, numeric) to authenticated, service_role;

------------------------------------------------------------------------------
-- round_progress: how a round is going, as counts only, for anyone on the
-- block. Knockers can't read other people's neighbors or check-ins, but they
-- should know whether the street is covered.
------------------------------------------------------------------------------

create function public.round_progress(p_round uuid)
returns table (total integer, ok integer, needs_help integer, emergency integer,
               no_answer integer, waiting integer, overdue integer)
language sql stable security definer
set search_path = ''
as $$
  with r as (
    select r.id, r.check_by
    from public.rounds r
    where r.id = p_round
      and r.block_id in (select m.block_id from public.members m where m.user_id = (select auth.uid()))
  ),
  res as (
    select distinct a.resident_id from public.assignments a join r on r.id = a.round_id
  ),
  latest as (
    select distinct on (c.resident_id) c.resident_id, c.outcome
    from public.checkins c join r on r.id = c.round_id
    where c.at <= now()
    order by c.resident_id, c.at desc
  )
  select count(*)::integer,
         (count(*) filter (where l.outcome = 'ok'))::integer,
         (count(*) filter (where l.outcome = 'needs_help'))::integer,
         (count(*) filter (where l.outcome = 'emergency'))::integer,
         (count(*) filter (where l.outcome = 'no_answer'))::integer,
         (count(*) filter (where l.outcome is null and now() <  (select check_by from r)))::integer,
         (count(*) filter (where l.outcome is null and now() >= (select check_by from r)))::integer
  from res left join latest l using (resident_id)
$$;

revoke execute on function public.round_progress(uuid) from public, anon;
grant execute on function public.round_progress(uuid) to authenticated;

------------------------------------------------------------------------------
-- close_round: a captain ends a round early. The gate shuts at once.
------------------------------------------------------------------------------

create function public.close_round(p_round uuid)
returns void
language sql volatile security invoker
set search_path = ''
as $$
  update public.rounds set closed_at = now() where id = p_round and closed_at is null
$$;

revoke execute on function public.close_round(uuid) from public, anon;
grant execute on function public.close_round(uuid) to authenticated;

------------------------------------------------------------------------------
-- The demo: a made-up court in west Phoenix with eight neighbors and four
-- volunteers who don't use the app. The person trying it is the captain and
-- a knocker. Every name, address and phone number here is fictional (555-01xx
-- numbers are reserved for fiction).
------------------------------------------------------------------------------

create function public.create_demo_block(p_display_name text default null)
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

  return v_block;
end
$$;

revoke execute on function public.create_demo_block(text) from public, anon;
grant execute on function public.create_demo_block(text) to authenticated;

------------------------------------------------------------------------------
-- start_drill: opens a compressed heat round on the caller's demo block and
-- queues the four volunteers' check-ins at future times. Check-ins are
-- invisible until their own timestamp, so the board fills in by itself over
-- the next two minutes. Mr. Okafor's first knock finds nobody home, which
-- opens his address to his backup: the person running the drill.
------------------------------------------------------------------------------

create function public.start_drill(p_block uuid)
returns uuid
language plpgsql volatile security invoker
set search_path = ''
as $$
declare
  v_me    uuid;
  v_round uuid;
  v_top   uuid;
  v_now   timestamptz := now();
  v_i     integer := 0;
  v_a     record;
begin
  select m.id into v_me
  from public.members m join public.blocks b on b.id = m.block_id
  where m.block_id = p_block and m.user_id = (select auth.uid()) and m.role = 'captain' and b.is_demo;
  if v_me is null then
    raise exception 'Only the captain of a demo block can run a drill.' using errcode = '42501';
  end if;

  update public.rounds r set closed_at = v_now
  where r.block_id = p_block and r.closed_at is null and r.ends_at > v_now;

  v_round := public.open_round(p_block, 'drill',
    'Drill: a made-up 112°F day after a 91°F night. Deadlines run in minutes, not hours.',
    44.4, 32.8);

  -- The highest-risk neighbor whose first knock is a volunteer's, not yours.
  select a.resident_id into v_top
  from public.assignments a
  join public.residents r on r.id = a.resident_id
  where a.round_id = v_round and a.rank = 1 and a.member_id <> v_me
  order by private.risk_score(r.risk_factors) desc, r.full_name
  limit 1;

  if v_top is not null then
    delete from public.assignments a where a.round_id = v_round and a.resident_id = v_top and a.rank = 2;
    insert into public.assignments (round_id, block_id, resident_id, member_id, rank, visible_from, distance_m)
    select v_round, p_block, v_top, v_me, 2, r.check_by,
           round(private.distance_m(m.home_lat, m.home_lon, res.lat, res.lon))
    from public.rounds r, public.members m, public.residents res
    where r.id = v_round and m.id = v_me and res.id = v_top;
  end if;

  for v_a in
    select a.resident_id, a.member_id
    from public.assignments a
    join public.members m on m.id = a.member_id
    where a.round_id = v_round and a.rank = 1 and m.user_id is null
    order by a.distance_m, a.resident_id
  loop
    v_i := v_i + 1;
    if v_a.resident_id = v_top then
      insert into public.checkins (round_id, block_id, resident_id, member_id, at, method, outcome, note)
      values (v_round, p_block, v_a.resident_id, v_a.member_id, v_now + interval '35 seconds', 'knock',
              'no_answer', 'Knocked three times and called. No answer. TV was on inside.');
    elsif v_i = 3 then
      insert into public.checkins (round_id, block_id, resident_id, member_id, at, method, outcome,
                                   indoor_temp_c, cooling, has_water, warning_signs, note)
      values (v_round, p_block, v_a.resident_id, v_a.member_id, v_now + make_interval(secs => 20 + v_i * 15),
              'knock', 'needs_help', 33.5, 'fan_only', false, array['headache', 'heavy_sweating'],
              'Fan only and 92°F inside. Out of cold water. Brought two jugs; she needs a ride to the library cooling center.');
    else
      insert into public.checkins (round_id, block_id, resident_id, member_id, at, method, outcome,
                                   indoor_temp_c, cooling, has_water, note)
      values (v_round, p_block, v_a.resident_id, v_a.member_id, v_now + make_interval(secs => 20 + v_i * 15),
              'knock', 'ok', 26.5 + (v_i % 3) * 1.5, 'ac_working', true, 'Doing fine, AC on.');
    end if;
  end loop;

  return v_round;
end
$$;

revoke execute on function public.start_drill(uuid) from public, anon;
grant execute on function public.start_drill(uuid) to authenticated;

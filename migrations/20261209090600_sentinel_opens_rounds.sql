-- The sentinel couldn't open forecast rounds: open_round told it apart from a
-- person by auth.uid() being null, but a signed service_role request carries a
-- service identity there. Ask for the database role instead, and record no
-- person as the opener of a forecast round.

create or replace function public.open_round(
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
  -- The scheduled sentinel signs its requests and runs as service_role. Its
  -- auth.uid() is a service identity, not a person, so ask the role instead.
  v_service   boolean := current_user = 'service_role';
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

  if p_trigger in ('hot_day', 'hot_night', 'both') and not v_service then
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

  if v_service then
    -- opened by the forecast, not by a person
    insert into public.rounds (block_id, trigger, reason, feels_like_max_c, night_min_c, check_by, ends_at, opened_by)
    values (p_block, p_trigger, left(btrim(p_reason), 300), p_feels_like_max_c, p_night_min_c, v_check_by, v_ends, null)
    returning id into v_round;
  else
    insert into public.rounds (block_id, trigger, reason, feels_like_max_c, night_min_c, check_by, ends_at)
    values (p_block, p_trigger, left(btrim(p_reason), 300), p_feels_like_max_c, p_night_min_c, v_check_by, v_ends)
    returning id into v_round;
  end if;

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

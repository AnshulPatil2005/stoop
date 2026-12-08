-- A tighter gate for backups, and the handoff between first knock and backup.
--
-- Before: a backup saw their neighbor from the deadline on, even if the first
-- knock had already reached them. Now a backup sees a neighbor only while
-- nobody has reached them: the latest check-in is "no answer", or there is no
-- check-in and the deadline has passed. Once a backup has checked in
-- themselves, they keep seeing that neighbor until the round ends.
--
-- Whoever can see a neighbor in a round can also read that round's check-ins
-- for them, so a backup gets the first knock's note ("TV was on inside")
-- before they walk over.

create function private.my_open_pairs()
returns table (round_id uuid, resident_id uuid)
language sql stable security definer
set search_path = ''
as $$
  select a.round_id, a.resident_id
  from public.assignments a
  join public.rounds r  on r.id = a.round_id
  join public.members m on m.id = a.member_id
  where m.user_id = (select auth.uid())
    and r.closed_at is null
    and now() >= r.opened_at
    and now() <  r.ends_at
    and (
      a.rank = 1
      -- the backup has been there themselves
      or exists (
        select 1 from public.checkins c
        where c.round_id = a.round_id and c.resident_id = a.resident_id
          and c.member_id = a.member_id
      )
      -- nobody has reached them: the latest check-in found nobody home, or
      -- there is none yet and the first knock is overdue
      or coalesce(
        (
          select c.outcome = 'no_answer'
          from public.checkins c
          where c.round_id = a.round_id and c.resident_id = a.resident_id and c.at <= now()
          order by c.at desc, c.id desc
          limit 1
        ),
        now() >= a.visible_from
      )
    )
$$;

revoke execute on function private.my_open_pairs() from public;
grant execute on function private.my_open_pairs() to authenticated;

create or replace function private.my_open_resident_ids()
returns setof uuid
language sql stable security definer
set search_path = ''
as $$
  select p.resident_id from private.my_open_pairs() p
$$;

drop policy checkins_select on public.checkins;
create policy checkins_select on public.checkins for select to authenticated using (
  at <= now()
  and (
    block_id in (select private.my_captain_block_ids())
    or recorded_by = (select auth.uid())
    or member_id in (select private.my_member_ids())
    or (round_id, resident_id) in (select p.round_id, p.resident_id from private.my_open_pairs() p)
  )
);

-- A volunteer's check-in must belong to the round that opened the neighbor to
-- them, not an older one.
drop policy checkins_insert on public.checkins;
create policy checkins_insert on public.checkins for insert to authenticated with check (
  recorded_by = (select auth.uid())
  and (
    (
      member_id in (select private.my_member_ids())
      and (round_id, resident_id) in (select p.round_id, p.resident_id from private.my_open_pairs() p)
      and at <= now() + interval '2 minutes'
    )
    or (
      block_id in (select private.my_captain_block_ids())
      and (at <= now() + interval '2 minutes'
           or block_id in (select b.id from public.blocks b where b.is_demo))
    )
  )
);

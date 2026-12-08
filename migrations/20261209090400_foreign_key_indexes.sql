-- Covering indexes for foreign keys (db lint: unindexed_foreign_keys), so
-- deleting a block, a member or a user doesn't scan whole tables.

create index assignments_round_block_idx on public.assignments (round_id, block_id);
create index assignments_resident_block_idx on public.assignments (resident_id, block_id);
create index checkins_round_block_idx on public.checkins (round_id, block_id);
create index checkins_resident_block_idx on public.checkins (resident_id, block_id);
create index checkins_member_idx on public.checkins (member_id);
create index residents_added_by_idx on public.residents (added_by);
create index rounds_opened_by_idx on public.rounds (opened_by);

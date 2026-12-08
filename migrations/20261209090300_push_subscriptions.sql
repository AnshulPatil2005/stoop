-- Web Push subscriptions, so a phone buzzes when a round opens or a neighbor
-- is handed to you as their backup. Each person sees only their own; the
-- scheduled sentinel reads them as service_role to send the pushes.

create table public.push_subscriptions (
  id          uuid primary key default gen_random_uuid(),
  user_id     text not null default auth.uid() references auth."user"(id) on delete cascade,
  endpoint    text not null check (endpoint ~ '^https://' and char_length(endpoint) <= 1000),
  p256dh      text not null check (char_length(p256dh) <= 200),
  auth_key    text not null check (char_length(auth_key) <= 100),
  created_at  timestamptz not null default now(),
  unique (user_id, endpoint)
);

create index push_subscriptions_user_idx on public.push_subscriptions (user_id);

alter table public.push_subscriptions enable row level security;

create policy push_select_own on public.push_subscriptions for select to authenticated
  using ((select auth.uid()) = user_id);
create policy push_insert_own on public.push_subscriptions for insert to authenticated
  with check ((select auth.uid()) = user_id);
create policy push_delete_own on public.push_subscriptions for delete to authenticated
  using ((select auth.uid()) = user_id);

grant select, delete on public.push_subscriptions to authenticated;
grant insert (endpoint, p256dh, auth_key) on public.push_subscriptions to authenticated;

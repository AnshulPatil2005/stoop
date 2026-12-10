-- A check-in made where there's no signal (a stairwell, an upper floor with
-- the elevator out) waits on the volunteer's phone and is sent when it
-- reconnects, carrying the time it really happened in `at`. received_at is
-- when the server got it, set here and never by the client, so the report can
-- say which check-ins arrived late instead of quietly trusting a phone's clock.

alter table public.checkins add column received_at timestamptz not null default now();

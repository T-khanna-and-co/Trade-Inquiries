-- Run once in Supabase > SQL Editor
create table leads (id uuid primary key default gen_random_uuid(), data jsonb not null);
create table app_pin (id int primary key, hash text, salt text, fails int not null default 0, until timestamptz);
insert into app_pin (id) values (1);

-- No policies: only your Vercel server can reach these tables
alter table leads enable row level security;
alter table app_pin enable row level security;
grant select, insert, update, delete on leads, app_pin to service_role;

-- Counts every PIN try; locks for 15 minutes after 5 wrong ones
create function take_try() returns setof app_pin language sql as $$
  update app_pin set
    fails = case when fails >= 5 then 1 else fails + 1 end,
    until = case when fails = 4 then now() + interval '15 minutes' end
  where id = 1 and (until is null or until < now())
  returning *;
$$;
revoke execute on function take_try() from public, anon, authenticated;
grant execute on function take_try() to service_role;

-- Baited Waters Co. Hunt Log: shared database schema.
-- Run once in the Supabase SQL editor. Anonymous sign-ins must also be enabled
-- (Authentication > Sign In / Providers).
--
-- Access model: the site is public, so nothing is readable without joining the crew.
-- A device signs in anonymously, then calls join_crew() with the crew code. The first
-- person to call it sets the code; everyone after must match it. Only members can
-- read or write hunts, spots and photos.

create table if not exists public.crew (
  id int primary key default 1 check (id = 1),
  code_hash text not null
);
create table if not exists public.members (
  user_id uuid primary key references auth.users on delete cascade,
  name text not null,
  joined_at timestamptz not null default now()
);
create table if not exists public.spots (
  id text primary key,
  name text not null,
  lat double precision not null,
  lng double precision not null,
  deleted boolean not null default false,
  updated_at timestamptz not null default now()
);
create table if not exists public.hunts (
  id text primary key,
  date date not null,
  spot_id text,
  location text not null default '',
  hunters int,
  species jsonb not null default '{}',
  notes text not null default '',
  photos jsonb not null default '[]',
  logged_by text,
  deleted boolean not null default false,
  updated_at timestamptz not null default now()
);

alter table public.crew enable row level security;     -- no policies: never readable through the API
alter table public.members enable row level security;
alter table public.spots enable row level security;
alter table public.hunts enable row level security;

create or replace function public.is_member() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.members where user_id = (select auth.uid()));
$$;

create or replace function public.crew_exists() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.crew);
$$;

create or replace function public.join_crew(code text, member_name text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare h text;
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  if length(trim(coalesce(member_name, ''))) = 0 then raise exception 'Name is required'; end if;
  select code_hash into h from public.crew where id = 1;
  if h is null then
    if length(coalesce(code, '')) < 6 then raise exception 'Crew code must be at least 6 characters'; end if;
    insert into public.crew (id, code_hash) values (1, extensions.crypt(code, extensions.gen_salt('bf')));
  elsif extensions.crypt(coalesce(code, ''), h) <> h then
    perform pg_sleep(1);   -- slow down guessing
    return false;
  end if;
  insert into public.members (user_id, name) values (auth.uid(), left(trim(member_name), 40))
    on conflict (user_id) do update set name = excluded.name;
  return true;
end $$;

revoke execute on function public.is_member() from public, anon;
revoke execute on function public.join_crew(text, text) from public, anon;
grant execute on function public.is_member() to authenticated;
grant execute on function public.join_crew(text, text) to authenticated;
grant execute on function public.crew_exists() to anon, authenticated;

drop policy if exists "members read members" on public.members;
create policy "members read members" on public.members for select to authenticated using (public.is_member());
drop policy if exists "members all spots" on public.spots;
create policy "members all spots" on public.spots for all to authenticated using (public.is_member()) with check (public.is_member());
drop policy if exists "members all hunts" on public.hunts;
create policy "members all hunts" on public.hunts for all to authenticated using (public.is_member()) with check (public.is_member());

-- Photos: private bucket, members only.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('photos', 'photos', false, 5242880, array['image/jpeg'])
on conflict (id) do nothing;

drop policy if exists "members read photos" on storage.objects;
create policy "members read photos" on storage.objects for select to authenticated using (bucket_id = 'photos' and public.is_member());
drop policy if exists "members add photos" on storage.objects;
create policy "members add photos" on storage.objects for insert to authenticated with check (bucket_id = 'photos' and public.is_member());
drop policy if exists "members update photos" on storage.objects;
create policy "members update photos" on storage.objects for update to authenticated using (bucket_id = 'photos' and public.is_member());
drop policy if exists "members delete photos" on storage.objects;
create policy "members delete photos" on storage.objects for delete to authenticated using (bucket_id = 'photos' and public.is_member());

-- Live updates: let open phones hear about changes.
alter publication supabase_realtime add table public.hunts, public.spots;

-- Season recap soundtrack: private MP3 storage, crew members only (run once in the SQL editor).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('music', 'music', false, 15728640, array['audio/mpeg']) on conflict (id) do nothing;
create policy "members read music"   on storage.objects for select to authenticated using (bucket_id = 'music' and public.is_member());
create policy "members add music"    on storage.objects for insert to authenticated with check (bucket_id = 'music' and public.is_member());
create policy "members update music" on storage.objects for update to authenticated using (bucket_id = 'music' and public.is_member());
create policy "members delete music" on storage.objects for delete to authenticated using (bucket_id = 'music' and public.is_member());

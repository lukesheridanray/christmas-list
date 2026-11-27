-- Christmas list database. Paste all of this into Supabase > SQL Editor > Run.

create table if not exists claims (
  item_id int primary key,
  name text not null default '' check (char_length(name) <= 60),
  at timestamptz not null default now()
);
create table if not exists hidden (
  item_id int primary key,
  hidden boolean not null default true,
  at timestamptz not null default now()
);
create table if not exists meta (
  item_id int primary key,
  kids text[] not null default '{}',
  link_label text,
  link_url text check (link_url is null or link_url like 'https://%')
);
create table if not exists owner_secret (id int primary key default 1, pass text not null);

alter table claims enable row level security;
alter table hidden enable row level security;
alter table meta enable row level security;
alter table owner_secret enable row level security;   -- no policies: nobody can read it from the site

-- Anyone with the link can see and mark gifts.
create policy "read claims" on claims for select to anon, authenticated using (true);
create policy "add claim" on claims for insert to anon, authenticated with check (true);
create policy "undo claim" on claims for delete to anon, authenticated using (true);
create policy "read hidden" on hidden for select to anon, authenticated using (true);
create policy "read meta" on meta for select to anon, authenticated using (true);
grant select, insert, delete on claims to anon, authenticated;
grant select on hidden, meta to anon, authenticated;

-- Owner-only changes go through these, which check the passcode.
create or replace function owner_check(p_pass text) returns boolean
language sql security definer set search_path = public as $$
  select exists(select 1 from owner_secret where id = 1 and pass = p_pass);
$$;

create or replace function set_hidden(p_pass text, p_item int, p_hidden boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not owner_check(p_pass) then raise exception 'not allowed'; end if;
  insert into hidden(item_id, hidden, at) values (p_item, p_hidden, now())
  on conflict (item_id) do update set hidden = excluded.hidden, at = now();
end $$;

create or replace function set_meta(p_pass text, p_item int, p_kids text[], p_link_label text, p_link_url text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not owner_check(p_pass) then raise exception 'not allowed'; end if;
  insert into meta(item_id, kids, link_label, link_url) values (p_item, coalesce(p_kids,'{}'), p_link_label, p_link_url)
  on conflict (item_id) do update set kids = excluded.kids, link_label = excluded.link_label, link_url = excluded.link_url;
end $$;

grant execute on function owner_check(text), set_hidden(text,int,boolean), set_meta(text,int,text[],text,text) to anon, authenticated;

-- Your owner passcode. It lives only in the database, never in this repo.
-- To set or change it, run this line in the SQL Editor with your own passcode (don't commit it):
--   insert into owner_secret(id, pass) values (1, 'your-passcode') on conflict (id) do update set pass = excluded.pass;

-- Already bought from Millie's Amazon list.
insert into claims(item_id, name) values (126, 'Amazon list') on conflict do nothing;

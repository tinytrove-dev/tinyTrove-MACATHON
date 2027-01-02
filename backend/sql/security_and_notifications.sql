-- tinyTrove: database security rules + notification tables.
-- Run once in Supabase → SQL Editor (take a backup first). Safe to run again.
--
-- Before this, anyone with the app's public key (it ships inside the app) could
-- edit or delete any post, profile, tag, store or membership, even signed out.
-- After it, everyone can still READ what the app shows, but can only WRITE
-- their own rows. Every rule below matches what a backend route does.
--
-- This replaces community_tags_policies.sql (it's included in section 2).

-- ============================================================================
-- 0. Start clean: turn RLS on and remove every existing rule on these tables,
--    so no old "allow everything" rule survives
-- ============================================================================
do $$
declare
  t text;
  p record;
begin
  foreach t in array array[
    'profiles', 'posts', 'post_tags', 'treasure_tag', 'stores',
    'communities', 'community_treasures', 'community_members',
    'post_checks', 'post_check_events', 'post_comments'
  ] loop
    execute format('alter table public.%I enable row level security', t);
    for p in select policyname from pg_policies where schemaname = 'public' and tablename = t loop
      execute format('drop policy %I on public.%I', p.policyname, t);
    end loop;
  end loop;
end $$;

-- ============================================================================
-- 1. Content people create
-- ============================================================================

-- profiles: public; you create and edit only your own
create policy "Profiles are public" on public.profiles for select using (true);
create policy "Create your own profile" on public.profiles for insert to authenticated
  with check (id::text = auth.uid()::text);
create policy "Edit your own profile" on public.profiles for update to authenticated
  using (id::text = auth.uid()::text) with check (id::text = auth.uid()::text);

-- posts: public; you post, edit and delete as yourself
create policy "Posts are public" on public.posts for select using (true);
create policy "Post as yourself" on public.posts for insert to authenticated
  with check (user_id::text = auth.uid()::text);
create policy "Edit your own posts" on public.posts for update to authenticated
  using (user_id::text = auth.uid()::text) with check (user_id::text = auth.uid()::text);
create policy "Delete your own posts" on public.posts for delete to authenticated
  using (user_id::text = auth.uid()::text);

-- post_tags: public; only the post's author tags it
create policy "Post tags are public" on public.post_tags for select using (true);
create policy "Tag your own posts" on public.post_tags for insert to authenticated
  with check (exists (select 1 from public.posts p
                      where p.id = post_id and p.user_id::text = auth.uid()::text));
create policy "Untag your own posts" on public.post_tags for delete to authenticated
  using (exists (select 1 from public.posts p
                 where p.id = post_id and p.user_id::text = auth.uid()::text));

-- treasure_tag: a shared pool. Anyone signed in can add a tag; nobody can
-- rename or delete one from the app (do that in the Supabase dashboard)
create policy "Tags are public" on public.treasure_tag for select using (true);
create policy "Signed-in users add tags" on public.treasure_tag for insert to authenticated
  with check (true);

-- stores: same as tags
create policy "Stores are public" on public.stores for select using (true);
create policy "Signed-in users add stores" on public.stores for insert to authenticated
  with check (true);

-- post_checks (in stock / sold out votes): public; you manage only your own
create policy "Checks are public" on public.post_checks for select using (true);
create policy "Add your own check" on public.post_checks for insert to authenticated
  with check (user_id::text = auth.uid()::text);
create policy "Change your own check" on public.post_checks for update to authenticated
  using (user_id::text = auth.uid()::text) with check (user_id::text = auth.uid()::text);
create policy "Remove your own check" on public.post_checks for delete to authenticated
  using (user_id::text = auth.uid()::text);

-- post_check_events (the cooldown log): private to you, append-only
create policy "See your own check history" on public.post_check_events for select to authenticated
  using (user_id::text = auth.uid()::text);
create policy "Log your own checks" on public.post_check_events for insert to authenticated
  with check (user_id::text = auth.uid()::text);

-- post_comments: public; you comment as yourself and can delete your own
create policy "Comments are public" on public.post_comments for select using (true);
create policy "Comment as yourself" on public.post_comments for insert to authenticated
  with check (user_id::text = auth.uid()::text);
create policy "Delete your own comments" on public.post_comments for delete to authenticated
  using (user_id::text = auth.uid()::text);

-- ============================================================================
-- 2. Communities (only the creator edits a community or chooses its tags)
-- ============================================================================
create or replace function public.is_community_creator(cid text)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from communities
                 where id::text = cid and creator_id::text = auth.uid()::text);
$$;

create policy "Communities are public" on public.communities for select using (true);
create policy "Users create communities as themselves" on public.communities for insert to authenticated
  with check (creator_id::text = auth.uid()::text);
create policy "Creators edit their community" on public.communities for update to authenticated
  using (creator_id::text = auth.uid()::text) with check (creator_id::text = auth.uid()::text);
create policy "Creators delete their community" on public.communities for delete to authenticated
  using (creator_id::text = auth.uid()::text);

create policy "Community tags are public" on public.community_treasures for select using (true);
create policy "Creators add community tags" on public.community_treasures for insert to authenticated
  with check (public.is_community_creator(community_id::text));
create policy "Creators remove community tags" on public.community_treasures for delete to authenticated
  using (public.is_community_creator(community_id::text));

-- community_members: public list; you join and leave as yourself.
-- No update rule, so nobody can promote themselves to another role.
create policy "Memberships are public" on public.community_members for select using (true);
create policy "Join as yourself" on public.community_members for insert to authenticated
  with check (user_id::text = auth.uid()::text);
create policy "Leave as yourself" on public.community_members for delete to authenticated
  using (user_id::text = auth.uid()::text);

-- Member count: recounted from community_members instead of +1 / -1, so it
-- can't drift and calling it again does nothing harmful. (Members can't edit
-- communities directly, so it runs with its owner's rights.)
create or replace function public.refresh_community_member_count(cid text)
returns void language sql security definer set search_path = public as $$
  update communities
  set number_of_members = (select count(*) from community_members where community_id::text = cid)
  where id::text = cid;
$$;
grant execute on function public.refresh_community_member_count(text) to authenticated;

-- The old +1 function could be called over and over to inflate a count
do $$ begin
  revoke execute on function public.increment_community_members from public, anon, authenticated;
exception when others then raise notice 'increment_community_members: %', sqlerrm;
end $$;

-- Fix counts that drifted (leaving never lowered them)
update public.communities c
set number_of_members = (select count(*) from public.community_members m where m.community_id = c.id);

-- ============================================================================
-- 3. Notifications
--    The backend sends them with the secret key (which skips these rules),
--    so people can only see and manage their own.
-- ============================================================================

-- Phones to send pushes to. One row per phone; signing in on it as someone
-- else moves the phone to them.
create table if not exists public.push_tokens (
  token      text primary key,
  user_id    uuid not null references auth.users (id) on delete cascade,
  platform   text,
  updated_at timestamptz not null default now()
);

-- "Tell me about new <tag> posts within <radius_km> of (lat, lng), under $<max_price>".
-- radius_km null = anywhere. max_price null = any price.
create table if not exists public.tag_alerts (
  id               uuid primary key default gen_random_uuid(),
  user_id          uuid not null references auth.users (id) on delete cascade,
  tag_id           uuid not null references public.treasure_tag (id) on delete cascade,
  lat              double precision,
  lng              double precision,
  radius_km        numeric,
  max_price        numeric,
  last_pushed_at   timestamptz,
  created_at       timestamptz not null default now(),
  unique (user_id, tag_id)
);
create index if not exists tag_alerts_tag_idx on public.tag_alerts (tag_id);

-- "Tell me when this post sells out, comes back, or gets a comment"
create table if not exists public.post_follows (
  user_id    uuid not null references auth.users (id) on delete cascade,
  post_id    uuid not null references public.posts (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, post_id)
);
create index if not exists post_follows_post_idx on public.post_follows (post_id);

-- The in-app list. type: 'tag_nearby' | 'stock_change' | 'comment'
create table if not exists public.notifications (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users (id) on delete cascade,
  type       text not null,
  title      text not null,
  body       text,
  post_id    uuid references public.posts (id) on delete cascade,
  tag_id     uuid references public.treasure_tag (id) on delete set null,
  read_at    timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists notifications_user_idx on public.notifications (user_id, created_at desc);

do $$
declare
  t text;
  p record;
begin
  foreach t in array array['push_tokens', 'tag_alerts', 'post_follows', 'notifications'] loop
    execute format('alter table public.%I enable row level security', t);
    for p in select policyname from pg_policies where schemaname = 'public' and tablename = t loop
      execute format('drop policy %I on public.%I', p.policyname, t);
    end loop;
  end loop;
end $$;

create policy "Your own phones" on public.push_tokens for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "Your own tag alerts" on public.tag_alerts for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "Your own follows" on public.post_follows for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
-- Read and mark read only; only the backend creates them
create policy "Your own notifications" on public.notifications for select to authenticated
  using (user_id = auth.uid());
create policy "Mark your notifications read" on public.notifications for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "Clear your notifications" on public.notifications for delete to authenticated
  using (user_id = auth.uid());

-- Existing posts: their authors follow them, like new posts do
insert into public.post_follows (user_id, post_id)
select user_id::uuid, id::uuid from public.posts where user_id is not null
on conflict do nothing;

-- ============================================================================
-- 4. Checks. The SQL editor only shows the last result, so run each
--    of these three on its own afterwards.
-- ============================================================================

-- Any table the app can reach that still has RLS OFF (should return no rows)
select c.relname as table_without_rls
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity;

-- Image upload rules. Look for any that let anyone update or delete files.
-- Uploads only need: insert for authenticated where
--   (storage.foldername(name))[1] = auth.uid()::text
select policyname, cmd, roles, qual, with_check
from pg_policies where schemaname = 'storage' and tablename = 'objects';

-- Communities nobody can manage. Give them a creator:
--   select id, username from profiles;
--   update communities set creator_id = '<user id>' where creator_id is null;
select id, name from public.communities where creator_id is null;


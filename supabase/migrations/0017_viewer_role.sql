-- ============================================================================
-- MIST Blitz FS Workspace — 0017  A viewer can look, not change
--
-- 0011 added the role 'viewer', but no rule ever used it: a viewer could edit
-- everything a member can. From here on a viewer reads the whole workspace and
-- changes nothing.
--
-- One guard does it, on every table the team writes to. It sits in front of the
-- row-level rules and of edit_param()/edit_param_text(), which skip those rules,
-- so nothing has to be repeated per rule. A NEW TABLE NEEDS THE SAME TRIGGER:
-- add its name to the list in section 2 and run this file again.
--
-- HOW TO RUN: SQL Editor → paste → Run, once, after 0016. Safe to repeat.
-- ============================================================================

-- ---- 1. Who may change things -----------------------------------------------
-- True for leads and members, for somebody without a roster row yet, and for the
-- dashboard and SQL editor (no auth.uid(); signed-out visitors are stopped by
-- row-level security). While no lead exists everybody has lead rights (0011).
create or replace function public.can_edit()
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select auth.uid() is null
      or public.is_lead()
      or not exists (select 1 from public.members m where m.user_id = auth.uid() and m.role = 'viewer');
$$;

revoke execute on function public.can_edit() from public, anon;
grant execute on function public.can_edit() to authenticated;

create or replace function public.guard_viewer()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if not public.can_edit() then
    raise exception 'View only: a viewer account cannot change the team''s data. Ask a team lead for a member account.'
      using errcode = '42501';
  end if;
  return null;
end;
$$;

-- ---- 2. The tables ------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array[
    'vehicle_spec', 'tool_state', 'tool_outputs', 'gates', 'tyre_results',
    'resource_folders', 'resources', 'spec_snapshots',
    'taskmap_buckets', 'taskmap_phases', 'taskmap_loops', 'taskmap_activities', 'taskmap_dependencies']
  loop
    execute format('drop trigger if exists trg_guard_viewer on public.%I', t);
    execute format('create trigger trg_guard_viewer before insert or update or delete on public.%I
                      for each statement execute function public.guard_viewer()', t);
  end loop;
end;
$$;

-- ---- 3. Uploaded files ----------------------------------------------------------
-- "restrictive" = on top of the existing upload and delete rules, not instead of them.
drop policy if exists "viewers cannot upload" on storage.objects;
create policy "viewers cannot upload" on storage.objects
  as restrictive for insert to authenticated with check (public.can_edit());
drop policy if exists "viewers cannot delete files" on storage.objects;
create policy "viewers cannot delete files" on storage.objects
  as restrictive for delete to authenticated using (public.can_edit());

-- ---- Check: every line should say true --------------------------------------
select * from (values
  ('viewers cannot change any team table',
     (select count(*) = 13 from pg_trigger where tgname = 'trg_guard_viewer' and tgenabled <> 'D')),
  ('viewers cannot upload or delete files',
     (select count(*) = 2 from pg_policies where schemaname = 'storage' and tablename = 'objects'
        and permissive = 'RESTRICTIVE' and policyname like 'viewers cannot%')),
  ('signed-out visitors cannot call the check',
     not has_function_privilege('anon', 'public.can_edit()', 'execute'))
) as t (rule, ok);

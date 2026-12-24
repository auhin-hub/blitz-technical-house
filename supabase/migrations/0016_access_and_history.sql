-- ============================================================================
-- MIST Blitz FS Workspace — 0016  Access rules closed, full Vehicle Spec history
--                                  (audit 2026-12-24)
--
-- 1. Gate sign-off was still open to every member. 0011 added a lead-only policy,
--    but the "any member" policy from 0001 was never removed, and Postgres lets a
--    row through if ANY policy allows it.
-- 2. The only lead could step down. With no lead left, everyone has lead rights
--    again (the first-use rule in is_lead()), without anybody noticing.
-- 3. A member could write any row into the change log. Only the database does now.
-- 4. The change log held edits to FROZEN values only. It now holds every value
--    change, so "who changed the mass, and what was it before?" has an answer.
-- 5. A frozen parameter's key and unit could still be changed. Not any more.
-- 6. updated_at on vehicle_spec moves only when the value does, so the site can
--    tell which contributed results are older than the numbers they came from.
-- 7. Deleting a Resources folder (with everything in it) is for its creator or a
--    lead. A file whose entry is gone can be removed from storage.
--
-- HOW TO RUN: SQL Editor → paste → Run (after 0001–0015). It changes no values.
-- Safe to run again, and always the LAST one to run: if an older migration was
-- re-run by accident, running this restores the current rules. It ends with a
-- small table; every line should say true.
-- ============================================================================

-- ---- 1. Gates: only a lead changes one -------------------------------------
drop policy if exists gates_write on public.gates;
drop policy if exists gates_update on public.gates;
create policy gates_update on public.gates
  for update to authenticated using (public.is_lead()) with check (public.is_lead());

-- ---- 2. Never without a lead -----------------------------------------------
-- The dashboard and the SQL editor (no auth.uid()) are not held back, so an
-- account can always be deleted there.
create or replace function public.guard_last_lead()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null
     and OLD.role = 'lead'
     and (TG_OP = 'DELETE' or NEW.role <> 'lead')
     and not exists (select 1 from public.members m where m.role = 'lead' and m.user_id <> OLD.user_id) then
    raise exception 'This is the only team lead. Make someone else a lead first.';
  end if;
  if TG_OP = 'DELETE' then return OLD; end if;
  return NEW;
end;
$$;

drop trigger if exists trg_guard_last_lead on public.members;
create trigger trg_guard_last_lead
  before update or delete on public.members
  for each row execute function public.guard_last_lead();

-- ---- 3 + 4. The change log is written by the database, for every change ----
drop policy if exists change_log_insert on public.change_log;

create or replace function public.log_freeze_toggle()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if NEW.frozen is distinct from OLD.frozen then
    insert into public.change_log (param_key, field, old_value, new_value, reason, changed_by, actor_email)
    values (NEW.key, 'frozen', OLD.frozen::text, NEW.frozen::text,
            case when NEW.frozen then 'Frozen at ' || coalesce(NEW.frozen_gate, '(gate)') else 'Unfrozen' end,
            auth.uid(), auth.jwt() ->> 'email');
  end if;
  return NEW;
end;
$$;

-- One row per change. The site saves while you type, so further edits of the same
-- number by the same person within ten minutes extend that row instead of adding
-- one per keystroke. A change that carries a reason always gets its own row.
create or replace function public.write_change(p_key text, p_field text, p_old text, p_new text)
returns void language plpgsql security definer set search_path = public as $$
declare
  why  text := nullif(btrim(coalesce(current_setting('app.change_reason', true), '')), '');
  prev public.change_log;
begin
  if why is null and auth.uid() is not null then
    select * into prev from public.change_log
     where param_key = p_key and field = p_field order by changed_at desc, id desc limit 1;
    if found and prev.reason is null and prev.changed_by = auth.uid()
       and prev.changed_at > now() - interval '10 minutes' and prev.new_value is not distinct from p_old then
      if prev.old_value is not distinct from p_new then
        delete from public.change_log where id = prev.id;              -- typed and put back
      else
        update public.change_log set new_value = p_new, changed_at = now() where id = prev.id;
      end if;
      return;
    end if;
  end if;
  insert into public.change_log (param_key, field, old_value, new_value, reason, changed_by, actor_email)
  values (p_key, p_field, p_old, p_new,
          coalesce(why, case when auth.uid() is null then 'Changed in the Supabase dashboard' end),
          auth.uid(), auth.jwt() ->> 'email');
end;
$$;
revoke execute on function public.write_change(text, text, text, text) from public, anon, authenticated;

create or replace function public.log_value_change()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  -- Weight, axle loads and average track are computed by a trigger (0015) from
  -- numbers that are logged themselves.
  if pg_trigger_depth() > 1 then return null; end if;
  if NEW.value is distinct from OLD.value then
    perform public.write_change(NEW.key, 'value', OLD.value::text, NEW.value::text);
  end if;
  if NEW.text_value is distinct from OLD.text_value then
    perform public.write_change(NEW.key, 'text_value', OLD.text_value, NEW.text_value);
  end if;
  return null;
end;
$$;

drop trigger if exists trg_log_value_change on public.vehicle_spec;
create trigger trg_log_value_change
  after update on public.vehicle_spec
  for each row execute function public.log_value_change();

-- The two edit functions keep every rule from 0014. The one difference: they hand
-- their reason to the trigger above instead of writing the log row themselves.
create or replace function public.edit_param(p_key text, p_value numeric, p_reason text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare old_row public.vehicle_spec;
begin
  if auth.uid() is null then
    raise exception 'Sign in required to change the Master.';
  end if;

  select * into old_row from public.vehicle_spec where key = p_key for update;
  if not found then raise exception 'unknown parameter %', p_key; end if;

  if old_row.frozen and not public.is_lead() then
    raise exception 'Only a team lead can change the frozen parameter "%". Ask your lead.', p_key;
  end if;

  if old_row.frozen and (p_reason is null or length(btrim(p_reason)) = 0) then
    raise exception 'A change reason is required to edit the frozen parameter "%"', p_key;
  end if;

  if p_value is distinct from old_row.value then
    perform set_config('app.allow_frozen', 'true', true);
    perform set_config('app.change_reason', coalesce(p_reason, ''), true);
    update public.vehicle_spec set value = p_value, updated_by = auth.uid() where key = p_key;
    perform set_config('app.change_reason', '', true);
    perform set_config('app.allow_frozen', 'false', true);
  end if;
end;
$$;

create or replace function public.edit_param_text(p_key text, p_text text, p_reason text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare old_row public.vehicle_spec;
begin
  if auth.uid() is null then
    raise exception 'Sign in required to change the Master.';
  end if;

  select * into old_row from public.vehicle_spec where key = p_key for update;
  if not found then raise exception 'unknown parameter %', p_key; end if;

  if old_row.frozen and not public.is_lead() then
    raise exception 'Only a team lead can change the frozen parameter "%". Ask your lead.', p_key;
  end if;

  if old_row.frozen and (p_reason is null or length(btrim(p_reason)) = 0) then
    raise exception 'A change reason is required to edit the frozen parameter "%"', p_key;
  end if;

  if p_text is distinct from old_row.text_value then
    perform set_config('app.allow_frozen', 'true', true);
    perform set_config('app.change_reason', coalesce(p_reason, ''), true);
    update public.vehicle_spec set text_value = p_text, updated_by = auth.uid() where key = p_key;
    perform set_config('app.change_reason', '', true);
    perform set_config('app.allow_frozen', 'false', true);
  end if;
end;
$$;

revoke execute on function public.edit_param(text, numeric, text)   from public, anon;
revoke execute on function public.edit_param_text(text, text, text) from public, anon;
grant  execute on function public.edit_param(text, numeric, text)   to authenticated;
grant  execute on function public.edit_param_text(text, text, text) to authenticated;

-- ---- 5. A frozen parameter keeps its name and unit --------------------------
create or replace function public.guard_frozen()
returns trigger language plpgsql as $$
begin
  if OLD.frozen
     and (NEW.value is distinct from OLD.value or NEW.text_value is distinct from OLD.text_value)
     and coalesce(current_setting('app.allow_frozen', true), 'false') <> 'true' then
    raise exception 'Parameter "%" is frozen (gate %). Edit it via the change-logged path.',
      OLD.key, coalesce(OLD.frozen_gate, '?');
  end if;
  if auth.uid() is not null and (NEW.key is distinct from OLD.key or (OLD.frozen and NEW.unit is distinct from OLD.unit)) then
    raise exception 'The key and unit of "%" cannot be changed from the site.', OLD.key;
  end if;
  return NEW;
end;
$$;

-- ---- 6. updated_at = when the VALUE last changed ----------------------------
create or replace function public.touch_spec_updated_at()
returns trigger language plpgsql as $$
begin
  if NEW.value is distinct from OLD.value or NEW.text_value is distinct from OLD.text_value
    then NEW.updated_at := now();
    else NEW.updated_at := OLD.updated_at;
  end if;
  return NEW;
end;
$$;

drop trigger if exists trg_vehicle_spec_touch on public.vehicle_spec;
create trigger trg_vehicle_spec_touch
  before update on public.vehicle_spec
  for each row execute function public.touch_spec_updated_at();

-- Same sums as 0015, but a row whose result did not move is left alone (it used to
-- tell everybody "weight changed" when only a track width had).
create or replace function public.recompute_derived()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare m numeric; ff numeric; tf numeric; tr numeric;
begin
  select value into m  from public.vehicle_spec where key = 'mass_total';
  select value into ff from public.vehicle_spec where key = 'mass_frac_front';
  select value into tf from public.vehicle_spec where key = 'track_front';
  select value into tr from public.vehicle_spec where key = 'track_rear';

  perform set_config('app.allow_frozen', 'true', true);
  update public.vehicle_spec s set value = d.v
    from (values ('avg_track',       (tf + tr) / 2),
                 ('weight',          m * 9.81),
                 ('axle_load_front', m * 9.81 * ff),
                 ('axle_load_rear',  m * 9.81 * (1 - ff))) as d (k, v)
   where s.key = d.k and s.value is distinct from d.v;
  perform set_config('app.allow_frozen', 'false', true);
  return null;
end;
$$;

-- ---- 7. Resources -----------------------------------------------------------
drop policy if exists folders_delete on public.resource_folders;
create policy folders_delete on public.resource_folders
  for delete to authenticated using (public.is_lead() or created_by = auth.uid());

drop policy if exists "resources delete orphans (members)" on storage.objects;
create policy "resources delete orphans (members)" on storage.objects
  for delete to authenticated
  using (bucket_id = 'resources'
         and not exists (select 1 from public.resources r where r.path = storage.objects.name));

-- ---- Check: every line should say true --------------------------------------
select * from (values
  ('only leads change gates',
     (select count(*) = 1 from pg_policies where schemaname = 'public' and tablename = 'gates' and cmd in ('UPDATE', 'ALL'))),
  ('the last lead cannot step down',
     exists (select 1 from pg_trigger where tgname = 'trg_guard_last_lead')),
  ('members cannot write the change log',
     not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'change_log' and cmd in ('INSERT', 'ALL'))),
  ('every value change is logged',
     exists (select 1 from pg_trigger where tgname = 'trg_log_value_change')),
  ('signed-out visitors cannot edit',
     not has_function_privilege('anon', 'public.edit_param(text, numeric, text)', 'execute'))
) as t (rule, ok);

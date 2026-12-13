begin;

alter table public.attempts
  add column if not exists question_snapshot jsonb,
  add column if not exists revision integer not null default 0;

-- Keep historical data intact. The trigger prevents new duplicate starts
-- without requiring existing duplicate attempts to be deleted or regraded.
create index if not exists attempts_quiz_user_idx
  on public.attempts (quiz_id, user_id);

create or replace function public.guard_quiz_attempt_insert()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  allow_retakes boolean;
begin
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(new.quiz_id::text || '/' || new.user_id::text, 0)
  );

  select coalesce((q.settings ->> 'allowRetakes') = 'true', false)
    into allow_retakes
    from public.quizzes q
    where q.id = new.quiz_id;

  if exists (
    select 1 from public.attempts a
    where a.quiz_id = new.quiz_id and a.user_id = new.user_id
      and (a.status = 'in_progress' or not coalesce(allow_retakes, false))
  ) then
    raise unique_violation using message = 'An attempt already exists for this assessment.';
  end if;

  return new;
end;
$$;

drop trigger if exists guard_quiz_attempt_insert on public.attempts;
create trigger guard_quiz_attempt_insert
  before insert on public.attempts
  for each row execute function public.guard_quiz_attempt_insert();

-- Existing profile bootstrap triggers can read user metadata after insert.
-- Set its role from server-managed app metadata before they run.
create or replace function public.set_initial_quiz_identity_role()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.raw_user_meta_data := pg_catalog.jsonb_set(
    coalesce(new.raw_user_meta_data, '{}'::jsonb),
    '{role}',
    pg_catalog.to_jsonb(case when new.raw_app_meta_data ->> 'role' = 'teacher' then 'teacher' else 'student' end),
    true
  );
  return new;
end;
$$;

drop trigger if exists set_initial_quiz_identity_role on auth.users;
create trigger set_initial_quiz_identity_role
  before insert on auth.users
  for each row execute function public.set_initial_quiz_identity_role();

-- Browser clients use Supabase Auth. Exam table access goes through
-- authorized server actions, including the invigilator's live refresh.
revoke all on table public.attempts, public.quizzes, public.subjects,
  public.subject_enrollments, public.profiles from public, anon, authenticated;

commit;

-- LSPD Office of Special Operations Bureau Assessment
-- Run this ONCE in Supabase SQL Editor after the original database setup.
-- Adds four selectable scopes and unique question codes.

alter table public.questions
  add column if not exists division_scope text not null default 'ALL',
  add column if not exists question_code text;

-- Preserve old question targeting where possible.
update public.questions
set division_scope = case
  when platoon_scope in ('B-Platoon','D-Platoon') then platoon_scope
  else 'ALL'
end
where division_scope = 'ALL';

-- Existing questions receive stable migration codes; edit these later if desired.
with numbered as (
  select id, row_number() over (order by created_at, id) as rn
  from public.questions
  where question_code is null or btrim(question_code) = ''
)
update public.questions q
set question_code = 'LEGACY-' || lpad(numbered.rn::text, 4, '0')
from numbered
where q.id = numbered.id;

alter table public.questions
  alter column question_code set not null;

create unique index if not exists questions_question_code_unique
  on public.questions (upper(question_code));

alter table public.questions
  drop constraint if exists questions_division_scope_check;

alter table public.questions
  add constraint questions_division_scope_check
  check (division_scope in ('ALL','B-Platoon','D-Platoon','ASD','Detective Bureau'));

-- The attempts table historically limited this field to the two platoons.
-- It now stores the selected division/unit label in the same column.
alter table public.attempts
  drop constraint if exists attempts_platoon_check;

alter table public.attempts
  add constraint attempts_platoon_check
  check (platoon in ('B-Platoon','D-Platoon','ASD','Detective Bureau'));

-- Update the default assessment title.
update public.assessments
set title = 'LSPD Office of Special Operations Bureau Assessment',
    updated_at = now();

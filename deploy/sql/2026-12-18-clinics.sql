-- Separates data by clinic: adds the `clinics` table and a clinic_id on every other table.
-- Run once BEFORE deploying the version that needs it (not in the Supabase SQL editor):
--   uv run python deploy/run_sql.py deploy/sql/2026-12-18-clinics.sql
-- All existing data goes to one clinic. Set its name on the line marked (1); it can be
-- changed later in the app under Clinic Profile.
--
-- Safe while the old version is still live: rows it adds get that same clinic, through the
-- column default. All or nothing, and safe to run twice.

begin;

create table if not exists clinics (
    id varchar(32) primary key,
    name varchar(200) not null,
    timezone varchar(64) not null,
    default_slot_minutes integer not null,
    pharmacy json not null,
    is_active boolean not null,
    created_at timestamp without time zone not null,
    updated_at timestamp without time zone not null
);
alter table clinics enable row level security;

insert into clinics (id, name, timezone, default_slot_minutes, pharmacy, is_active, created_at, updated_at)
values (
    '00000000000000000000000000000001',
    'Dr. Rajeev Dental Clinic',  -- (1) your clinic's name
    'Asia/Kolkata', 30, '{}', true, localtimestamp(0), localtimestamp(0)
)
on conflict (id) do nothing;

do $$
declare
    t text;
begin
    foreach t in array array[
        'departments', 'doctors', 'users', 'patients', 'visits', 'documents',
        'appointments', 'scans', 'pharmacy_requests', 'audit_events'
    ] loop
        execute format(
            'alter table %I add column if not exists clinic_id varchar(32) not null
                 default ''00000000000000000000000000000001'' references clinics (id)', t);
        execute format('create index if not exists %I on %I (clinic_id)', 'ix_' || t || '_clinic_id', t);
    end loop;

    -- Patient IDs and department names only have to be unique within a clinic.
    if not exists (select 1 from pg_constraint where conname = 'uq_patients_clinic_mrn') then
        alter table patients add constraint uq_patients_clinic_mrn unique (clinic_id, mrn);
    end if;
    if not exists (select 1 from pg_constraint where conname = 'uq_departments_clinic_name') then
        alter table departments add constraint uq_departments_clinic_name unique (clinic_id, name);
    end if;
end $$;

drop index if exists ix_patients_mrn;
alter table patients drop constraint if exists patients_mrn_key;
alter table departments drop constraint if exists departments_name_key;

-- Left over from a development version that never went live.
drop table if exists clinic_profile;

commit;

-- What you should see: one clinic, and how many logins and patients it has.
select c.name,
       (select count(*) from users u where u.clinic_id = c.id) as logins,
       (select count(*) from patients p where p.clinic_id = c.id) as patients
from clinics c;

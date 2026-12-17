-- Run once the new version is live and working. Removes the default that kept the old
-- version going, so a row can never land in the first clinic by accident.
--   uv run python deploy/run_sql.py deploy/sql/2026-12-18-clinics-after-deploy.sql
begin;
do $$
declare
    t text;
begin
    foreach t in array array[
        'departments', 'doctors', 'users', 'patients', 'visits', 'documents',
        'appointments', 'scans', 'pharmacy_requests', 'audit_events'
    ] loop
        execute format('alter table %I alter column clinic_id drop default', t);
    end loop;
end $$;
commit;

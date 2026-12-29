-- Two login roles. Neither owns anything or bypasses row level security.
revoke all on schema public from public;
revoke all on all functions in schema app from public;
alter default privileges revoke execute on functions from public;
grant usage on schema app to app_api, app_worker;

alter table app.users         enable row level security;
alter table app.sessions      enable row level security;
alter table app.wallets       enable row level security;
alter table app.templates     enable row level security;
alter table app.uploads       enable row level security;
alter table app.jobs          enable row level security;
alter table app.credit_ledger enable row level security;
alter table app.audit_log     enable row level security;

-- API: own rows only. No policy means no rows, so users, sessions and audit_log stay closed.
grant execute on function app.uid(), app.me(), app.signup(text, text, bytea), app.salt_for(text),
  app.login(text, text, bytea), app.end_session(bytea),
  app.create_job(text, text, text, uuid, text, integer),
  app.is_admin(), app.admin_jobs(integer), app.admin_refund(uuid, text) to app_api;

grant select on app.jobs, app.uploads, app.credit_ledger, app.wallets to app_api;
grant insert (user_id, mime, bytes) on app.uploads to app_api;
grant select (slug, position, title, description, category, cost, is_canary) on app.templates to app_api;  -- no prompt

create policy own_jobs    on app.jobs          for select to app_api using (user_id = (select app.uid()));
create policy own_uploads on app.uploads       for select to app_api using (user_id = (select app.uid()));
create policy add_uploads on app.uploads       for insert to app_api with check (user_id = (select app.uid()));
create policy own_ledger  on app.credit_ledger for select to app_api using (user_id = (select app.uid()));
create policy own_wallet  on app.wallets       for select to app_api using (user_id = (select app.uid()));
create policy templates   on app.templates     for select to app_api using (true);

-- Worker: functions only, no table access.
grant execute on function app.claim_job(uuid, integer), app.renew_lease(uuid, uuid, integer),
  app.finish_job(uuid, uuid), app.fail_attempt(uuid, uuid, text),
  app.reconcile(integer, integer), app.ops_stats() to app_worker;

-- All credit changes happen here, each in one transaction.

-- Looks the user up by session, so injected SQL cannot claim another user id.
create function app.uid() returns uuid
language sql stable security definer set search_path = '' as $$
  select user_id from app.sessions
  where token_hash = decode(nullif(current_setting('app.session', true), ''), 'hex')
    and expires_at > now()
$$;

create function app.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select role = 'admin' from app.users where id = app.uid()), false)
$$;

-- The API gets the salt but never the hash. Sessions are only created here, after a correct password.
create function app.salt_for(p_email text) returns text
language sql stable security definer set search_path = '' as $$
  select split_part(password_hash, '$', 2) from app.users where email = p_email
$$;

create function app.login(p_email text, p_hash text, p_token_hash bytea) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  insert into app.sessions (token_hash, user_id, expires_at)
    select p_token_hash, id, now() + interval '12 hours' from app.users where email = p_email and password_hash = p_hash;
  return found;
end $$;

create function app.signup(p_email text, p_hash text, p_token_hash bytea) returns boolean
language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  insert into app.users (email, password_hash) values (p_email, p_hash)
    on conflict (email) do nothing returning id into v_id;
  if v_id is null then return false; end if;
  insert into app.wallets (user_id, balance) values (v_id, 20);
  insert into app.credit_ledger (user_id, kind, amount, note) values (v_id, 'grant', 20, 'Welcome credits');
  return app.login(p_email, p_hash, p_token_hash);
end $$;

create function app.end_session(p_token_hash bytea) returns void
language sql security definer set search_path = '' as $$
  delete from app.sessions where token_hash = p_token_hash;
$$;

create function app.me() returns table (id uuid, email text, role text, balance integer, reserved integer)
language sql stable security definer set search_path = '' as $$
  select u.id, u.email, u.role, w.balance, w.reserved
  from app.users u join app.wallets w on w.user_id = u.id where u.id = app.uid()
$$;

-- Reserve: job, hold and ledger entry commit together.
create function app.create_job(p_key text, p_template text, p_product text, p_upload uuid, p_request text, p_max_open integer)
returns table (job_id uuid, created boolean)
language plpgsql security definer set search_path = '' as $$
declare v_user uuid := app.uid(); v_cost integer; v_id uuid; v_free integer;
begin
  if v_user is null then raise exception 'unauthenticated'; end if;

  -- Lock the wallet, so parallel clicks run one after the other.
  select balance - reserved into v_free from app.wallets where user_id = v_user for update;

  select id into v_id from app.jobs where user_id = v_user and idempotency_key = p_key;
  if found then return query select v_id, false; return; end if;

  select cost into v_cost from app.templates where slug = p_template and not is_canary;
  if not found then raise exception 'unknown_template'; end if;
  if p_upload is not null and not exists (select 1 from app.uploads where id = p_upload and user_id = v_user) then
    raise exception 'unknown_upload';
  end if;
  if (select count(*) from app.jobs where user_id = v_user and status in ('queued', 'running')) >= p_max_open then
    raise exception 'too_many_open_jobs';
  end if;
  if v_free < v_cost then raise exception 'not_enough_credits'; end if;

  insert into app.jobs (user_id, idempotency_key, template_slug, product_name, upload_id, cost, request_id)
    values (v_user, p_key, p_template, p_product, p_upload, v_cost, p_request) returning id into v_id;
  update app.wallets set reserved = reserved + v_cost where user_id = v_user;
  insert into app.credit_ledger (user_id, job_id, kind, amount) values (v_user, v_id, 'reserve', v_cost);
  return query select v_id, true;
end $$;

-- Release the hold. Internal.
create function app.release_job(p_job uuid, p_error text) returns void
language plpgsql security definer set search_path = '' as $$
declare j app.jobs;
begin
  update app.jobs set status = 'failed', error = p_error, finished_at = now(), lease_token = null, lease_until = null
    where id = p_job and status in ('queued', 'running') returning * into j;
  if not found then return; end if;
  update app.wallets set reserved = reserved - j.cost where user_id = j.user_id;
  insert into app.credit_ledger (user_id, job_id, kind, amount, note) values (j.user_id, j.id, 'release', j.cost, p_error);
end $$;

-- Lease a job. outcome: run, busy or done.
create function app.claim_job(p_job uuid, p_lease_seconds integer)
returns table (outcome text, lease uuid, attempt integer, request_id text, product_name text, prompt text, fault text, waited_seconds double precision)
language plpgsql security definer set search_path = '' as $$
declare j app.jobs; t app.templates; v_lease uuid := gen_random_uuid();
begin
  select * into j from app.jobs where id = p_job for update;
  if not found or j.status in ('succeeded', 'failed') then
    return query select 'done', null::uuid, 0, null::text, null::text, null::text, null::text, 0::double precision; return;
  end if;
  if j.status = 'running' and j.lease_until > now() then
    return query select 'busy', null::uuid, j.attempts, j.request_id, null::text, null::text, null::text, 0::double precision; return;
  end if;
  if j.attempts >= j.max_attempts then
    perform app.release_job(j.id, 'Worker stopped too many times');
    return query select 'done', null::uuid, j.attempts, j.request_id, null::text, null::text, null::text, 0::double precision; return;
  end if;
  update app.jobs set status = 'running', attempts = attempts + 1, lease_token = v_lease,
    lease_until = now() + make_interval(secs => p_lease_seconds), started_at = coalesce(started_at, now())
    where id = j.id;
  select * into t from app.templates where slug = j.template_slug;
  return query select 'run', v_lease, j.attempts + 1, j.request_id, j.product_name, t.prompt, t.demo_fault,
    extract(epoch from now() - j.created_at)::double precision;
end $$;

create function app.renew_lease(p_job uuid, p_lease uuid, p_lease_seconds integer) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  update app.jobs set lease_until = now() + make_interval(secs => p_lease_seconds)
    where id = p_job and lease_token = p_lease and status = 'running';
  return found;
end $$;

-- Charge once, and only for the current lease holder.
create function app.finish_job(p_job uuid, p_lease uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
declare j app.jobs;
begin
  update app.jobs set status = 'succeeded', finished_at = now(), error = null, lease_token = null, lease_until = null
    where id = p_job and lease_token = p_lease and status = 'running' returning * into j;
  if not found then return false; end if;
  update app.wallets set balance = balance - j.cost, reserved = reserved - j.cost where user_id = j.user_id;
  insert into app.credit_ledger (user_id, job_id, kind, amount) values (j.user_id, j.id, 'charge', j.cost);
  return true;
end $$;

create function app.fail_attempt(p_job uuid, p_lease uuid, p_error text) returns text
language plpgsql security definer set search_path = '' as $$
declare j app.jobs;
begin
  select * into j from app.jobs where id = p_job and lease_token = p_lease and status = 'running' for update;
  if not found then return 'lost'; end if;
  if j.attempts >= j.max_attempts then
    perform app.release_job(j.id, p_error);
    return 'failed';
  end if;
  update app.jobs set status = 'queued', error = p_error, lease_token = null, lease_until = null where id = j.id;
  return 'retry';
end $$;

-- Returns abandoned jobs to queue again.
create function app.reconcile(p_queued_seconds integer, p_max_age_seconds integer)
returns table (job_id uuid, action text)
language plpgsql security definer set search_path = '' as $$
declare j record;
begin
  if not pg_try_advisory_xact_lock(727001) then return; end if;  -- one reconciler at a time
  for j in
    select id, status, attempts, max_attempts, created_at from app.jobs
    where (status = 'queued' and created_at < now() - make_interval(secs => p_queued_seconds))
       or (status = 'running' and lease_until < now())
    order by created_at limit 200 for update skip locked
  loop
    job_id := j.id;
    if j.created_at < now() - make_interval(secs => p_max_age_seconds) then
      perform app.release_job(j.id, 'Abandoned: too old'); action := 'released';
    elsif j.status = 'running' and j.attempts >= j.max_attempts then
      perform app.release_job(j.id, 'Worker stopped too many times'); action := 'released';
    else
      if j.status = 'running' then
        update app.jobs set status = 'queued', lease_token = null, lease_until = null where id = j.id;
      end if;
      action := 'requeue';
    end if;
    return next;
  end loop;
end $$;

-- mismatched_wallets must stay 0.
create function app.ops_stats()
returns table (queued bigint, running bigint, oldest_queued_seconds double precision, mismatched_wallets bigint)
language sql stable security definer set search_path = '' as $$
  select
    (select count(*) from app.jobs where status = 'queued'),
    (select count(*) from app.jobs where status = 'running'),
    (select coalesce(extract(epoch from now() - min(created_at)), 0)::double precision from app.jobs where status = 'queued'),
    (select count(*) from app.wallets w left join (
        select user_id,
          coalesce(sum(amount) filter (where kind in ('grant', 'refund')), 0) - coalesce(sum(amount) filter (where kind = 'charge'), 0) as balance,
          coalesce(sum(amount) filter (where kind = 'reserve'), 0) - coalesce(sum(amount) filter (where kind in ('charge', 'release')), 0) as reserved
        from app.credit_ledger group by user_id) l using (user_id)
      where w.balance <> coalesce(l.balance, 0) or w.reserved <> coalesce(l.reserved, 0))
$$;

-- Role check and audit entry happen in the database.
create function app.admin_jobs(p_limit integer)
returns table (id uuid, email text, template_slug text, status text, attempts integer, cost integer, error text, request_id text, created_at timestamptz)
language plpgsql security definer set search_path = '' as $$
begin
  if not app.is_admin() then raise exception 'forbidden'; end if;
  insert into app.audit_log (actor_id, action) values (app.uid(), 'admin.list_jobs');
  return query select j.id, u.email, j.template_slug, j.status, j.attempts, j.cost, j.error, j.request_id, j.created_at
    from app.jobs j join app.users u on u.id = j.user_id order by j.created_at desc limit least(p_limit, 100);
end $$;

create function app.admin_refund(p_job uuid, p_reason text) returns integer
language plpgsql security definer set search_path = '' as $$
declare j app.jobs;
begin
  if not app.is_admin() then raise exception 'forbidden'; end if;
  select * into j from app.jobs where id = p_job for update;
  if not found then raise exception 'unknown_job'; end if;
  if j.status <> 'succeeded' then raise exception 'not_charged'; end if;
  insert into app.credit_ledger (user_id, job_id, kind, amount, note) values (j.user_id, j.id, 'refund', j.cost, p_reason)
    on conflict (job_id, kind) do nothing;
  if not found then return 0; end if;  -- already refunded
  update app.wallets set balance = balance + j.cost where user_id = j.user_id;
  insert into app.audit_log (actor_id, action, target, detail)
    values (app.uid(), 'admin.refund', p_job::text, jsonb_build_object('amount', j.cost, 'reason', p_reason));
  return j.cost;
end $$;

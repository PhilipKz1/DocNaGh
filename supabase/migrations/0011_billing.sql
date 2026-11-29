-- Billing: clinics/hospitals pay a yearly fee, invoiced through Paddle (merchant
-- of record: card or bank transfer, Paddle handles Ghana VAT), with a manual
-- fallback recorded by a platform admin.
-- Patients never pay and are never blocked by billing.
--
-- Access model: a clinic may create new requests while
--   now() < (paid_until + 30 days grace) once paid, else trial_ends_at
-- (the grace period applies only after a paid period, not after a trial).
-- Keep in sync with src/lib/billing.ts.
-- Lapsed clinics keep read/export/erasure access to their data, and patient
-- links already sent keep working - only *new* requests are blocked.

alter table clinics
  add column trial_ends_at timestamptz not null default (now() + interval '30 days'),
  add column paid_until timestamptz,
  add column billing_email text,
  add column paddle_customer_id text unique,
  add column paddle_address_id text,
  add column paddle_subscription_id text unique;

-- Existing clinics get a fresh 30-day trial from today.
update clinics set trial_ends_at = now() + interval '30 days';

create or replace function clinic_access_ends_at(p_clinic_id uuid)
returns timestamptz
language sql
security definer
set search_path = public
stable
as $$
  select case
    when paid_until is null or paid_until < trial_ends_at then trial_ends_at
    else paid_until + interval '30 days'
  end
  from clinics where id = p_clinic_id
$$;

create or replace function clinic_has_access(p_clinic_id uuid)
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select coalesce(clinic_access_ends_at(p_clinic_id) > now(), false)
$$;

-- DB-level enforcement, independent of app code: no new requests for a
-- lapsed clinic, whoever inserts them (provider session or service role).
create or replace function enforce_clinic_billing()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if not clinic_has_access(new.clinic_id) then
    raise exception 'clinic_subscription_inactive'
      using errcode = 'P0001',
            hint = 'The clinic''s subscription has lapsed; renew to create new requests.';
  end if;
  return new;
end
$$;

create trigger requests_enforce_clinic_billing
  before insert on requests
  for each row execute function enforce_clinic_billing();

-- One row per payment, whatever the method. Written only by the server
-- (service role); providers can read their own clinic's history.
create table payments (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references clinics (id) on delete cascade,
  method text not null check (method in ('paddle', 'momo', 'bank_transfer', 'other')),
  amount_minor bigint not null check (amount_minor >= 0),
  currency text not null,
  reference text,
  paddle_transaction_id text unique,
  period_start timestamptz not null,
  period_end timestamptz not null,
  recorded_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);

create index payments_clinic_id_idx on payments (clinic_id, created_at desc);

alter table payments enable row level security;

create policy "providers can view own clinic payments" on payments
  for select using (clinic_id = my_clinic_id());

create policy "platform admins can view all payments" on payments
  for select using (is_platform_admin());

-- Paddle webhook idempotency: event ids already processed. No policies -
-- service role only.
create table paddle_events (
  id text primary key,
  type text not null,
  processed_at timestamptz not null default now()
);

alter table paddle_events enable row level security;

-- Renewal reminders already sent, so the daily cron never double-sends.
create table billing_reminders (
  clinic_id uuid not null references clinics (id) on delete cascade,
  period_ends_at timestamptz not null,
  days_before int not null,
  sent_at timestamptz not null default now(),
  primary key (clinic_id, period_ends_at, days_before)
);

alter table billing_reminders enable row level security;

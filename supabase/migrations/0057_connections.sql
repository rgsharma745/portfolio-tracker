-- Settings > Connections: the Zerodha Kite apps and CAMS investors, entered in the app instead of
-- Cloudflare and GitHub settings (docs/SECURITY.md, docs/ARCHITECTURE.md "Kite" and "CAMS").
-- Secrets live in Supabase Vault, encrypted at rest; the tables hold only their Vault ids.
-- The owner can save and replace a secret but never read one back:
--   * kite_session_checksum returns the signature Kite asks for, not the API secret;
--   * cams_job_settings returns the CAMS passwords to the service role (the CAMS job) only.
create extension if not exists supabase_vault with schema vault;

create table public.kite_accounts (
  id             uuid primary key default gen_random_uuid(),
  owner_id       uuid not null references auth.users(id) on delete cascade,
  -- The short id used by the sync history (settings.stock_sync). It never changes.
  account        text not null check (account ~ '^[A-Za-z0-9_-]{1,32}$'),
  label          text not null check (label = btrim(label) and char_length(label) between 1 and 60),
  api_key        text not null check (api_key ~ '^[A-Za-z0-9]{1,64}$'),
  api_secret_id  uuid not null,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  unique (owner_id, account)
);

create table public.cams_investors (
  id                     uuid primary key default gen_random_uuid(),
  owner_id               uuid not null references auth.users(id) on delete cascade,
  -- As in cams_syncs.investor and settings.mf_sync. It never changes.
  investor               text not null check (investor ~ '^[A-Za-z0-9_-]{1,32}$'),
  label                  text not null check (label = btrim(label) and char_length(label) between 1 and 60),
  email                  text not null check (email ~ '^[A-Za-z0-9._+%-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$'),
  -- Only when the statements reach another mailbox than `email`.
  gmail_email            text check (gmail_email ~ '^[A-Za-z0-9._+%-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$'),
  -- For the terminal import on the owner's server only; the app chooses one per request.
  portfolio_id           uuid references public.portfolios(id) on delete set null,
  confirmation_text      text not null check (char_length(confirmation_text) between 1 and 500),
  pan_secret_id          uuid,
  pdf_password_secret_id uuid not null,
  gmail_app_password_secret_id uuid not null,
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now(),
  unique (owner_id, investor)
);

create index cams_investors_portfolio on public.cams_investors (portfolio_id);

create trigger t_kite_accounts_touch before update on public.kite_accounts
  for each row execute function public.touch_updated_at();
create trigger t_cams_investors_touch before update on public.cams_investors
  for each row execute function public.touch_updated_at();

alter table public.kite_accounts enable row level security;
alter table public.cams_investors enable row level security;
create policy "owner_read" on public.kite_accounts for select to authenticated
  using (owner_id = (select auth.uid()));
create policy "owner_delete" on public.kite_accounts for delete to authenticated
  using (owner_id = (select auth.uid()));
create policy "owner_read" on public.cams_investors for select to authenticated
  using (owner_id = (select auth.uid()));
create policy "owner_delete" on public.cams_investors for delete to authenticated
  using (owner_id = (select auth.uid()));

-- Added and changed only through the functions below, so a row cannot point at another secret.
revoke all on public.kite_accounts, public.cams_investors from public, anon, authenticated;
grant select, delete on public.kite_accounts, public.cams_investors to authenticated;
grant all on public.kite_accounts, public.cams_investors to service_role;

-- A deleted row takes its Vault secrets along, also when its user is deleted.
create function public.delete_connection_secrets()
returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from vault.secrets s
  where s.id in (
    select c.value::uuid from pg_catalog.jsonb_each_text(pg_catalog.to_jsonb(old)) as c
    where c.key like '%\_secret\_id');
  return old;
end $$;

create trigger t_kite_accounts_secrets after delete on public.kite_accounts
  for each row execute function public.delete_connection_secrets();
create trigger t_cams_investors_secrets after delete on public.cams_investors
  for each row execute function public.delete_connection_secrets();

-- Internal: saves a value in Vault and returns its id. No value keeps the saved one.
create function public.store_connection_secret(p_id uuid, p_value text)
returns uuid
language plpgsql set search_path = '' as $$
begin
  if p_value is null or p_value = '' then
    return p_id;
  end if;
  if p_value ~ '[[:cntrl:]]' or char_length(p_value) > 200 then
    raise exception 'A key or password has characters that are not allowed' using errcode = '22023';
  end if;
  if p_id is null then
    return vault.create_secret(p_value, null, 'Portfolio tracker connection');
  end if;
  perform vault.update_secret(p_id, p_value);
  return p_id;
end $$;

-- Adds an account (p_id null) or changes one. An empty secret keeps the saved one.
create function public.save_kite_account(
  p_account text, p_label text, p_api_key text, p_api_secret text default null, p_id uuid default null)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_row public.kite_accounts%rowtype;
begin
  if v_uid is null then
    raise exception 'Sign-in required' using errcode = '42501';
  end if;
  if p_id is not null then
    select * into v_row from public.kite_accounts k where k.id = p_id and k.owner_id = v_uid for update;
    if not found then
      raise exception 'This account was deleted. Refresh the page' using errcode = '22023';
    end if;
  end if;
  if coalesce(p_api_secret, '') = '' and (p_id is null or v_row.api_key <> p_api_key) then
    raise exception 'Enter the API secret for this API key' using errcode = '22023';
  end if;
  v_row.api_secret_id := public.store_connection_secret(v_row.api_secret_id, p_api_secret);

  if p_id is not null then
    update public.kite_accounts k set label = p_label, api_key = p_api_key where k.id = p_id;
    return p_id;
  end if;
  insert into public.kite_accounts (owner_id, account, label, api_key, api_secret_id)
  values (v_uid, p_account, p_label, p_api_key, v_row.api_secret_id)
  returning id into v_row.id;
  return v_row.id;
end $$;

-- What Kite needs to turn a one-time login token into a session: SHA-256 of key, token and secret.
create function public.kite_session_checksum(p_account text, p_request_token text)
returns text
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid      uuid := auth.uid();
  v_checksum text;
begin
  if v_uid is null then
    raise exception 'Sign-in required' using errcode = '42501';
  end if;
  if p_request_token is null or p_request_token !~ '^[A-Za-z0-9]{1,64}$' then
    raise exception 'Invalid request token' using errcode = '22023';
  end if;
  select pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(
           k.api_key || p_request_token || s.decrypted_secret, 'UTF8')), 'hex')
    into v_checksum
  from public.kite_accounts k
  join vault.decrypted_secrets s on s.id = k.api_secret_id
  where k.owner_id = v_uid and k.account = p_account;
  if v_checksum is null then
    raise exception 'Unknown Zerodha account' using errcode = '22023';
  end if;
  return v_checksum;
end $$;

-- Adds an investor (p_id null) or changes one. An empty PAN or password keeps the saved one.
create function public.save_cams_investor(
  p_investor text, p_label text, p_email text, p_confirmation_text text,
  p_gmail_email text default null, p_portfolio uuid default null, p_pan text default null,
  p_pdf_password text default null, p_gmail_app_password text default null, p_id uuid default null)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_row public.cams_investors%rowtype;
begin
  if v_uid is null then
    raise exception 'Sign-in required' using errcode = '42501';
  end if;
  if p_id is not null then
    select * into v_row from public.cams_investors c where c.id = p_id and c.owner_id = v_uid for update;
    if not found then
      raise exception 'This investor was deleted. Refresh the page' using errcode = '22023';
    end if;
  elsif coalesce(p_pdf_password, '') = '' or coalesce(p_gmail_app_password, '') = '' then
    raise exception 'Enter the PDF password and the Gmail app password' using errcode = '22023';
  end if;
  if coalesce(p_pan, '') <> '' and p_pan !~ '^[A-Z]{5}[0-9]{4}[A-Z]$' then
    raise exception 'Enter a valid PAN' using errcode = '22023';
  end if;
  if p_portfolio is not null then
    perform 1 from public.portfolios p where p.id = p_portfolio and p.owner_id = v_uid;
    if not found then
      raise exception 'Choose one of your portfolios' using errcode = '42501';
    end if;
  end if;
  v_row.pan_secret_id := public.store_connection_secret(v_row.pan_secret_id, p_pan);
  v_row.pdf_password_secret_id :=
    public.store_connection_secret(v_row.pdf_password_secret_id, p_pdf_password);
  v_row.gmail_app_password_secret_id :=
    public.store_connection_secret(v_row.gmail_app_password_secret_id, p_gmail_app_password);

  if p_id is not null then
    update public.cams_investors c
      set label = p_label, email = p_email, gmail_email = p_gmail_email, portfolio_id = p_portfolio,
          confirmation_text = p_confirmation_text, pan_secret_id = v_row.pan_secret_id
    where c.id = p_id;
  else
    insert into public.cams_investors
      (owner_id, investor, label, email, gmail_email, portfolio_id, confirmation_text,
       pan_secret_id, pdf_password_secret_id, gmail_app_password_secret_id)
    values
      (v_uid, p_investor, p_label, p_email, p_gmail_email, p_portfolio, p_confirmation_text,
       v_row.pan_secret_id, v_row.pdf_password_secret_id, v_row.gmail_app_password_secret_id)
    returning id into v_row.id;
  end if;

  -- Only the PAN tells apart the statements of investors who share an email.
  perform 1 from public.cams_investors c
  where c.owner_id = v_uid
  group by lower(c.email)
  having count(*) > 1 and count(c.pan_secret_id) < count(*);
  if found then
    raise exception 'Investors who share an email each need a PAN' using errcode = '22023';
  end if;
  return v_row.id;
end $$;

-- Everything the CAMS job needs, passwords included: for the service role only.
create function public.cams_job_settings()
returns table (
  owner_id uuid, investor text, email text, gmail_email text, portfolio_id uuid,
  confirmation_text text, pan text, pdf_password text, gmail_app_password text)
language sql stable security definer set search_path = '' as $$
  select c.owner_id, c.investor, c.email, c.gmail_email, c.portfolio_id, c.confirmation_text,
         pan.decrypted_secret, pdf.decrypted_secret, gmail.decrypted_secret
  from public.cams_investors c
  left join vault.decrypted_secrets pan on pan.id = c.pan_secret_id
  join vault.decrypted_secrets pdf on pdf.id = c.pdf_password_secret_id
  join vault.decrypted_secrets gmail on gmail.id = c.gmail_app_password_secret_id
  order by c.created_at, c.investor
$$;

revoke all on function public.delete_connection_secrets() from public, anon, authenticated, service_role;
revoke all on function public.store_connection_secret(uuid, text) from public, anon, authenticated, service_role;
revoke all on function public.save_kite_account(text, text, text, text, uuid) from public, anon;
revoke all on function public.kite_session_checksum(text, text) from public, anon;
revoke all on function public.save_cams_investor(text, text, text, text, text, uuid, text, text, text, uuid)
  from public, anon;
revoke all on function public.cams_job_settings() from public, anon, authenticated;
grant execute on function public.save_kite_account(text, text, text, text, uuid) to authenticated;
grant execute on function public.kite_session_checksum(text, text) to authenticated;
grant execute on function public.save_cams_investor(text, text, text, text, text, uuid, text, text, text, uuid)
  to authenticated;
grant execute on function public.cams_job_settings() to service_role;

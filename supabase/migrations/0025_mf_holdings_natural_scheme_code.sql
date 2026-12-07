drop index if exists public.mf_holdings_natural;

create unique index mf_holdings_natural
  on public.mf_holdings (
    owner_id,
    portfolio_id,
    scheme_name,
    coalesce(scheme_code, ''),
    coalesce(folio, '')
  );

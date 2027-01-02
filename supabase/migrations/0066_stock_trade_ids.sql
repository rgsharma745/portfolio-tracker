-- The broker's own IDs on an imported Indian stock trade (docs/DATA_MODEL.md, "Stock trades").
-- All optional: trades added by hand and files without these columns have none. Text, because an
-- order ID has more digits than a JavaScript number keeps. The client ID is never saved.

alter table public.stock_trades
  add column instrument_id text check (char_length(instrument_id) between 1 and 64),
  add column trade_id text check (char_length(trade_id) between 1 and 64),
  add column order_id text check (char_length(order_id) between 1 and 64),
  add column external_trade_type text check (char_length(external_trade_type) between 1 and 64);

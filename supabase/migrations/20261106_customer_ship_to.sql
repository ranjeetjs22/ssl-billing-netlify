-- Saved ship-to locations, party wise.
-- Each customer can keep any number of consignees / delivery sites to pick from
-- when creating a bill. Bills keep their own copy of the address in invoices.ship_to,
-- so editing or deleting a saved location never changes an existing bill.
-- Idempotent: safe to re-run.

create table if not exists public.customer_ship_to (
  id           uuid primary key default gen_random_uuid(),
  customer_id  uuid not null references public.customers(id) on delete cascade,
  name         text not null,
  address      text default '',
  city         text default '',
  state        text default '',
  pin          text default '',
  gstin        text default '',
  phone        text default '',
  created_at   timestamptz not null default now(),
  updated_at   timestamptz
);

create index if not exists customer_ship_to_customer_idx on public.customer_ship_to (customer_id);

alter table public.customer_ship_to enable row level security;

notify pgrst, 'reload schema';

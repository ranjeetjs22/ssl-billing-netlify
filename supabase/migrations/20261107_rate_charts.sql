-- Special rate charts: named, shared charts that a customer can be assigned to.
-- Unlike a personal chart (one customer's own copy of the global chart), one special
-- chart serves many customers, so a rate edit reaches all of them on their next bill.
-- Rates depend on the weight slab and the destination zone, each slab can carry a
-- minimum charge per LR, and ODA is the chart's own.
--
-- This migration assigns NOTHING: customers.rate_chart_id stays empty, so every
-- customer keeps billing exactly as before until someone assigns a chart.
-- Idempotent: safe to re-run.

create table if not exists public.rate_charts (
  id            uuid primary key default gen_random_uuid(),
  name          text not null unique,
  origin_zones  jsonb not null default '[]'::jsonb,  -- zones it can be booked from; [] = any
  min_weight    numeric not null default 0,          -- minimum chargeable weight per LR, kg
  slabs         jsonb not null default '[]'::jsonb,  -- [{from_kg, rates: {zone: rs_per_kg}, min_charges: {zone: rs}}]
  oda_per_kg    numeric not null default 0,
  oda_min       numeric not null default 0,          -- ODA = the higher of per kg and this, per LR
  notes         text default '',
  created_at    timestamptz not null default now(),
  updated_at    timestamptz
);

alter table public.rate_charts enable row level security;

alter table public.customers
  add column if not exists rate_chart_id uuid references public.rate_charts(id) on delete set null;

create index if not exists customers_rate_chart_idx on public.customers (rate_chart_id);

-- Customer_Freight_Rate_Card_v2.pdf. Unassigned; edit it under Rate calculator > Special charts.
insert into public.rate_charts (name, origin_zones, min_weight, slabs, oda_per_kg, oda_min, notes)
values (
  'Medical',
  '["W1"]'::jsonb,
  20,
  '[
    {"from_kg": 20,
     "rates": {"W1": 16.5, "W2": 16.5, "Central": 19.25, "N1": 19.25, "N2": 20.75, "S1": 20.75, "S2": 27.5, "E": 27.5, "NE": 34},
     "min_charges": {"W1": 900, "W2": 900, "Central": 1075, "N1": 1075, "N2": 1150, "S1": 1150, "S2": 1500, "E": 1500, "NE": 1500}},
    {"from_kg": 150,
     "rates": {"W1": 12.75, "W2": 12.75, "Central": 15.75, "N1": 15.75, "N2": 17.5, "S1": 17.5, "S2": 23.5, "E": 23.5, "NE": 29},
     "min_charges": {}}
  ]'::jsonb,
  5,
  500,
  'Dead weight only. No surcharge apart from ODA. GST extra as applicable.'
)
on conflict (name) do nothing;

-- The state list spells this "Chattisgarh", so the correct spelling found no zone.
insert into public.rate_states (name, zone_code)
values ('Chhattisgarh', 'Central')
on conflict (name) do nothing;

notify pgrst, 'reload schema';

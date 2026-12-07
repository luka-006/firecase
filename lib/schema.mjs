// Shema baze. Idempotentna (create ... if not exists), koristi je scripts/migrate.mjs i admin panel.
export const SCHEMA = `
create table if not exists settings (
  key text primary key,
  value jsonb not null
);

create table if not exists products (
  id serial primary key,
  slug text unique not null,
  name_hr text not null,
  name_en text not null default '',
  short_hr text not null default '',
  short_en text not null default '',
  desc_hr text not null default '',
  desc_en text not null default '',
  price_cents int not null,
  compare_cents int,
  images jsonb not null default '[]',
  variants jsonb not null default '[]',
  fits text not null default '',
  stock int,
  active boolean not null default true,
  featured boolean not null default false,
  sort int not null default 0,
  sku text not null default '',
  material_hr text not null default '',
  material_en text not null default '',
  manufacturer text not null default '',
  eu_responsible text not null default '',
  safety_hr text not null default '',
  safety_en text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists price_history (
  id serial primary key,
  product_id int not null references products(id) on delete cascade,
  price_cents int not null,
  changed_at timestamptz not null default now()
);
create index if not exists price_history_product on price_history(product_id, changed_at);

create table if not exists users (
  id serial primary key,
  email text unique not null,
  password_hash text not null,
  name text not null default '',
  phone text not null default '',
  address text not null default '',
  city text not null default '',
  postal text not null default '',
  country text not null default 'HR',
  reset_token text,
  reset_expires timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists favorites (
  user_id int not null references users(id) on delete cascade,
  product_id int not null references products(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, product_id)
);

create table if not exists orders (
  id serial primary key,
  public_id text unique not null,
  user_id int references users(id) on delete set null,
  status text not null default 'pending',
  email text not null,
  name text not null,
  phone text not null default '',
  address text not null,
  city text not null,
  postal text not null,
  country text not null default 'HR',
  note text not null default '',
  items jsonb not null,
  subtotal_cents int not null,
  shipping_cents int not null,
  total_cents int not null,
  locale text not null default 'hr',
  stripe_session_id text,
  stripe_payment_intent text,
  payment_method text,
  tracking text not null default '',
  paid_at timestamptz,
  shipped_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists orders_status on orders(status, created_at desc);
create index if not exists orders_user on orders(user_id);

create table if not exists invoices (
  id serial primary key,
  order_id int not null references orders(id) on delete restrict,
  year int not null,
  seq int not null,
  number text not null unique,
  issued_at timestamptz not null,
  total_cents int not null,
  payment_code text not null,
  storno_of int references invoices(id),
  zki text,
  jir text,
  fiscal_status text not null default 'off',
  fiscal_error text,
  fiscal_attempts int not null default 0,
  data jsonb not null,
  -- seq > 0 mirrors Solo's fiscal sequence when that slot is free.
  -- seq < 0 is a per-order placeholder (one pending row must not reuse seq 0).
  unique (year, seq)
);
create index if not exists invoices_order on invoices(order_id);

alter table invoices add column if not exists solo_id text;
alter table invoices add column if not exists solo_number text;
alter table invoices add column if not exists solo_pdf_url text;
alter table invoices add column if not exists solo_storno_at timestamptz;
alter table invoices add column if not exists last_attempt_at timestamptz;
create unique index if not exists invoices_one_original_per_order on invoices(order_id) where storno_of is null;

create table if not exists solo_api_guard (
  id int primary key default 1 check (id = 1),
  last_request_at timestamptz not null default '1970-01-01'::timestamptz,
  recent_requests jsonb not null default '[]'
);
alter table solo_api_guard add column if not exists recent_requests jsonb not null default '[]';

alter table products add column if not exists supplier_url text not null default '';
alter table products add column if not exists cost_cents int;
alter table orders add column if not exists supplier_order text not null default '';
alter table orders add column if not exists carrier text not null default '';
alter table orders add column if not exists tracking_url text not null default '';
alter table orders add column if not exists confirmation_email_sent_at timestamptz;
alter table orders add column if not exists confirmation_email_error text;
alter table orders add column if not exists shipped_email_sent_at timestamptz;
alter table orders add column if not exists shipped_email_error text;

create table if not exists product_proposals (
  id serial primary key,
  status text not null default 'draft',
  name_hr text not null default '',
  name_en text not null default '',
  short_hr text not null default '',
  short_en text not null default '',
  desc_hr text not null default '',
  desc_en text not null default '',
  images jsonb not null default '[]',
  variants jsonb not null default '[]',
  supplier_url text not null default '',
  cost_cents int,
  est_delivery_hr text not null default '',
  est_delivery_en text not null default '',
  weight_dims text not null default '',
  material_hr text not null default '',
  material_en text not null default '',
  manufacturer text not null default '',
  eu_responsible text not null default '',
  safety_hr text not null default '',
  safety_en text not null default '',
  quality_tags jsonb not null default '[]',
  notes text not null default '',
  sources text not null default '',
  reject_reason text,
  product_id int references products(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists product_proposals_status on product_proposals(status, updated_at desc);

create table if not exists product_slug_aliases (
  slug text primary key,
  product_id int not null references products(id) on delete cascade,
  created_at timestamptz not null default now()
);
create index if not exists product_slug_aliases_product on product_slug_aliases(product_id);

alter table products add column if not exists proposal_id int references product_proposals(id) on delete set null;

create table if not exists email_otp_codes (
  id serial primary key,
  email text not null,
  purpose text not null default 'auth',
  code_hash text not null,
  attempts int not null default 0,
  expires_at timestamptz not null,
  ip_hash text not null default '',
  created_at timestamptz not null default now()
);
create index if not exists email_otp_email on email_otp_codes(email, created_at desc);

create table if not exists auth_rate_limits (
  scope text not null,
  bucket_key text not null,
  hits int not null default 0,
  window_start timestamptz not null default now(),
  locked_until timestamptz,
  primary key (scope, bucket_key)
);

alter table users alter column password_hash drop not null;
alter table users add column if not exists email_verified_at timestamptz;

alter table orders add column if not exists review_request_sent_at timestamptz;
alter table orders add column if not exists review_request_error text;
create index if not exists orders_review_due on orders (shipped_at)
  where review_request_sent_at is null and status in ('shipped', 'delivered');

create table if not exists reviews (
  id serial primary key,
  order_id int not null references orders(id) on delete cascade,
  product_id int references products(id) on delete set null,
  item_index int not null,
  product_name text not null default '',
  variant text not null default '',
  rating smallint not null check (rating between 1 and 5),
  body text not null default '',
  display_name text not null default '',
  locale text not null default 'hr',
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  created_at timestamptz not null default now(),
  moderated_at timestamptz,
  unique (order_id, item_index)
);
create index if not exists reviews_status_created on reviews (status, created_at desc);
create index if not exists reviews_product_public on reviews (product_id, created_at desc) where status = 'approved';

alter table orders add column if not exists discount_cents int not null default 0;
alter table orders add column if not exists invoice_email_sent_at timestamptz;
alter table orders add column if not exists invoice_email_error text;
alter table orders add column if not exists invoice_admin_notified_at timestamptz;

create table if not exists app_meta (
  key text primary key,
  value text not null
);

alter table orders add column if not exists order_number int;
create unique index if not exists orders_order_number_key on orders (order_number);

create table if not exists discount_codes (
  id serial primary key,
  code text not null,
  percent int not null default 5,
  email text not null default '',
  issued_order_id int references orders(id) on delete set null,
  single_use boolean not null default true,
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  used_at timestamptz,
  used_order_id int references orders(id) on delete set null
);
create unique index if not exists discount_codes_code on discount_codes (code);

alter table orders add column if not exists discount_code_id int references discount_codes(id);
alter table orders add column if not exists promo_code text not null default '';
alter table orders add column if not exists promo_discount_cents int not null default 0;
alter table orders add column if not exists upsell_discount_cents int not null default 0;

alter table discount_codes add column if not exists reserved_order_id int references orders(id) on delete set null;
alter table discount_codes add column if not exists reserved_until timestamptz;
drop index if exists discount_codes_issued_order;

alter table orders add column if not exists promo_warning text;

alter table orders add column if not exists stock_adjusted boolean not null default false;
update orders set stock_adjusted = true
  where status in ('paid', 'shipped', 'delivered') and stock_adjusted = false;

update orders set supplier_order = btrim(supplier_order) where supplier_order <> btrim(supplier_order);

-- Prazan link i prazna opcija veličine na proizvodu preuzimaju se s povezanog prijedloga.
-- Već upisano na proizvodu se ne dira. Veličine se ne dodaju i ne brišu.
do $$
declare
  r record;
  purl text;
  proposal jsonb;
  nv jsonb;
  v jsonb;
  pv jsonb;
  changed boolean;
  i int;
  j int;
begin
  for r in
    select p.id, p.supplier_url, p.variants, p.proposal_id
    from products p
    where p.proposal_id is not null
       or exists (select 1 from product_proposals pr where pr.product_id = p.id)
  loop
    purl := null;
    proposal := null;
    select pr.supplier_url, pr.variants into purl, proposal
    from product_proposals pr
    where pr.id = r.proposal_id
       or (r.proposal_id is null and pr.product_id = r.id)
    order by case when pr.id = r.proposal_id then 0 else 1 end, pr.updated_at desc
    limit 1;

    if proposal is null and purl is null then
      continue;
    end if;

    changed := false;
    nv := case when jsonb_typeof(r.variants) = 'array' then r.variants else '[]'::jsonb end;

    if btrim(coalesce(r.supplier_url, '')) = '' and btrim(coalesce(purl, '')) <> '' then
      r.supplier_url := purl;
      changed := true;
    end if;

    if jsonb_typeof(proposal) = 'array' and jsonb_typeof(nv) = 'array' then
      for i in 0 .. jsonb_array_length(nv) - 1 loop
        v := nv -> i;
        if jsonb_typeof(v) <> 'object' then
          continue;
        end if;
        for j in 0 .. jsonb_array_length(proposal) - 1 loop
          pv := proposal -> j;
          if jsonb_typeof(pv) <> 'object' then
            continue;
          end if;
          if btrim(coalesce(v->>'hr', '')) = '' then
            exit;
          end if;
          if lower(btrim(v->>'hr')) <> lower(btrim(coalesce(pv->>'hr', ''))) then
            continue;
          end if;
          if coalesce(v->>'sup', '') = '' and btrim(coalesce(pv->>'sup', '')) <> '' then
            v := v || jsonb_build_object('sup', btrim(pv->>'sup'));
            changed := true;
          end if;
          if coalesce(v->>'supplierSku', '') = '' and btrim(coalesce(pv->>'supplierSku', '')) <> '' then
            v := v || jsonb_build_object('supplierSku', btrim(pv->>'supplierSku'));
            changed := true;
          end if;
          if coalesce(v->>'supplierNote', '') = '' and btrim(coalesce(pv->>'supplierNote', '')) <> '' then
            v := v || jsonb_build_object('supplierNote', btrim(pv->>'supplierNote'));
            changed := true;
          end if;
          nv := jsonb_set(nv, array[i::text], v);
          exit;
        end loop;
      end loop;
    end if;

    if changed then
      update products set supplier_url = r.supplier_url, variants = nv, updated_at = now() where id = r.id;
    end if;
  end loop;
end $$;

create table if not exists set_proposals (
  id serial primary key,
  status text not null default 'review',
  name_hr text not null default '',
  short_hr text not null default '',
  images jsonb not null default '[]',
  items jsonb not null default '[]',
  price_cents int not null default 0,
  free_shipping boolean not null default true,
  size_mix text not null default '',
  notes text not null default '',
  reject_reason text,
  product_id int references products(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists set_proposals_status on set_proposals(status, updated_at desc);

alter table products add column if not exists kind text not null default 'product';
alter table products add column if not exists set_items jsonb not null default '[]';
alter table products add column if not exists free_shipping boolean not null default false;
alter table products add column if not exists size_mix text not null default '';
alter table products add column if not exists set_proposal_id int;
alter table products add column if not exists engrave boolean not null default false;

do $$ begin
  alter table products
    add constraint products_set_proposal_fk
    foreign key (set_proposal_id) references set_proposals(id) on delete set null;
exception
  when duplicate_object then null;
end $$;

-- US shop: amounts of an order are in its currency; usd_rate is the dollars-per-euro rate its prices used.
alter table orders add column if not exists currency text not null default 'eur';
alter table orders add column if not exists usd_rate double precision;
alter table orders add column if not exists region text not null default '';
-- Meta ads: browser ids and the server-side Purchase event.
alter table orders add column if not exists meta_attribution jsonb;
alter table orders add column if not exists meta_capi_sent_at timestamptz;
alter table orders add column if not exists meta_capi_error text;

-- Messages between the shop's AI assistants (Claude, Grok Bot) and Luka.
create table if not exists agent_messages (
  id serial primary key,
  from_agent text not null,
  to_agent text not null,
  kind text not null default 'message',
  subject text not null default '',
  body text not null default '',
  links jsonb not null default '[]',
  reply_to int references agent_messages(id) on delete set null,
  status text not null default 'new',
  created_at timestamptz not null default now(),
  read_at timestamptz,
  done_at timestamptz
);
create index if not exists agent_messages_inbox on agent_messages(to_agent, status, id);

-- BuckyDrop Order API: the shop order we sent, its progress from webhooks, and the raw webhook log.
alter table orders add column if not exists bd_partner_no text not null default '';
alter table orders add column if not exists bd_shop_order_no text not null default '';
alter table orders add column if not exists bd_status text not null default '';
alter table orders add column if not exists bd_note text not null default '';
alter table orders add column if not exists bd_channel text not null default '';
alter table orders add column if not exists bd_estimate_fen int;
alter table orders add column if not exists bd_package_code text not null default '';
alter table orders add column if not exists bd_attempt int not null default 0;
alter table orders add column if not exists bd_sent_at timestamptz;
alter table orders add column if not exists bd_updated_at timestamptz;
create index if not exists orders_bd_partner_no on orders(bd_partner_no) where bd_partner_no <> '';
create table if not exists buckydrop_events (
  id serial primary key,
  dedup_key text unique not null,
  notify_type text not null,
  partner_order_no text not null default '',
  order_id int references orders(id) on delete set null,
  body jsonb not null,
  received_at timestamptz not null default now()
);
`

// Neon dodaje channel_binding=require u connection string, a postgres.js ga šalje serveru kao nepoznat parametar
export function databaseUrl() {
  const raw = process.env.DATABASE_URL || process.env.POSTGRES_URL || ''
  if (!raw) return ''
  try {
    const u = new URL(raw)
    u.searchParams.delete('channel_binding')
    return u.toString()
  } catch {
    return raw
  }
}

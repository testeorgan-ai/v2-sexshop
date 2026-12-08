-- ============================================================================
-- SETUP COMPLETO DO BANCO DE DADOS — CHERRY SEX SHOP (SUPABASE)
-- ============================================================================
-- Script 100% idempotente (pode ser executado em projetos novos ou existentes).
-- Inclui:
--   1. Extensoes e funcao automatica de updated_at (com search_path fixo)
--   2. Tabela public.products (catalogo + dimensoes Melhor Envio)
--   3. Tabela public.orders (pedidos + frete + pagamento MP + rastreio)
--   4. Tabela public.store_settings (desconto Pix e parcelamento dinamicos)
--   5. Politicas de Seguranca (RLS) com public.orders 100% fechada para anon
--   6. Bucket de Storage 'product-images' + politicas restritas ao Admin
--
-- CHECKLIST OBRIGATORIO PARA REPLICAR A LOJA:
--   [ ] 1. Rodar este SQL no SQL Editor do Supabase.
--   [ ] 2. Authentication -> Sign In / Providers -> Email:
--          DESATIVAR "Allow new users to sign up" (impede terceiros de criarem conta).
--   [ ] 3. Authentication -> Users -> Add user:
--          Criar o e-mail e senha forte da lojista (com Auto Confirm marcado).
--   [ ] 4. Atualizar js/config.js com SUPABASE_URL, SUPABASE_ANON_KEY e MP_PUBLIC_KEY.
--   [ ] 5. Configurar variaveis de ambiente na Vercel (Production):
--          - SUPABASE_URL
--          - SUPABASE_SERVICE_ROLE_KEY
--          - MP_ACCESS_TOKEN
--          - MP_WEBHOOK_SECRET (recomendado — assinatura secreta do Webhook MP)
--          - MP_STATEMENT_DESCRIPTOR (opcional — nome neutro na fatura do cartao)
--          - MELHOR_ENVIO_TOKEN
--          - MELHOR_ENVIO_ORIGIN_CEP
--          - MELHOR_ENVIO_USER_AGENT (opcional)
--          - MELHOR_ENVIO_SANDBOX (opcional: "true" ou "false")
--          - NTFY_TOPIC (opcional — push de pedidos pagos)
--          - SITE_URL (opcional — URL canonica da loja, ex: https://seudominio.com.br)
--   [ ] 6. Configurar Webhook no painel do Mercado Pago apontando para:
--          https://SEU-DOMINIO/api/webhook-mp
-- ============================================================================

-- 1. EXTENSOES E FUNCAO UTILITARIA DE TIMESTAMP
create extension if not exists pgcrypto;

create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- ============================================================================
-- 2. TABELA DE PRODUTOS (public.products)
-- ============================================================================
create table if not exists public.products (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  category text not null,
  tag text default 'Destaque',
  price numeric(10,2) not null check (price >= 0),
  stock integer not null default 0 check (stock >= 0),
  weight_kg numeric(8,3) not null default 0.250 check (weight_kg > 0),
  length_cm integer not null default 20 check (length_cm > 0),
  width_cm integer not null default 15 check (width_cm > 0),
  height_cm integer not null default 8 check (height_cm > 0),
  short_desc text,
  full_desc text,
  specs jsonb not null default '{}'::jsonb,
  image_url text,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_products_active_created
  on public.products (active, created_at desc);

create index if not exists idx_products_category
  on public.products (category);

drop trigger if exists trg_products_updated_at on public.products;
create trigger trg_products_updated_at
  before update on public.products
  for each row
  execute function public.set_updated_at();

-- ============================================================================
-- 3. TABELA DE PEDIDOS (public.orders)
-- ============================================================================
create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(),
  protocol text not null unique,
  status text not null default 'Aguardando Pagamento'
    check (status in (
      'Aguardando Pagamento',
      'Pago',
      'Em Separação',
      'Enviado',
      'Entregue',
      'Cancelado'
    )),
  customer_name text not null,
  customer_cpf text not null,
  customer_email text,
  customer_whatsapp text not null,
  shipping_cep text,
  shipping_address jsonb not null default '{}'::jsonb,
  shipping_method text,
  shipping_service_id text,
  shipping_cost numeric(10,2) not null default 0 check (shipping_cost >= 0),
  items jsonb not null default '[]'::jsonb,
  subtotal numeric(10,2) not null default 0 check (subtotal >= 0),
  discount numeric(10,2) not null default 0 check (discount >= 0),
  total numeric(10,2) not null check (total >= 0),
  payment_method text not null default 'pix'
    check (payment_method in ('pix', 'card')),
  mp_payment_id text,
  tracking_code text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Garante a coluna em bancos ja existentes antes desta versao
alter table public.orders
  add column if not exists shipping_service_id text;

create index if not exists idx_orders_status_created
  on public.orders (status, created_at desc);

create index if not exists idx_orders_created_at
  on public.orders (created_at desc);

create index if not exists idx_orders_mp_payment_id
  on public.orders (mp_payment_id)
  where mp_payment_id is not null;

drop trigger if exists trg_orders_updated_at on public.orders;
create trigger trg_orders_updated_at
  before update on public.orders
  for each row
  execute function public.set_updated_at();

-- ============================================================================
-- 4. TABELA DE CONFIGURACOES DA LOJA (public.store_settings)
-- ============================================================================
create table if not exists public.store_settings (
  id integer primary key check (id = 1),
  pix_discount_percent numeric(5,2) not null default 5
    check (pix_discount_percent >= 0 and pix_discount_percent <= 50),
  max_installments integer not null default 3
    check (max_installments >= 1 and max_installments <= 12),
  pickup_enabled boolean not null default true,
  pickup_label text not null default 'Retirada no Local / A Combinar',
  updated_at timestamptz not null default now()
);

alter table public.store_settings
  add column if not exists pickup_enabled boolean not null default true;

alter table public.store_settings
  add column if not exists pickup_label text not null default 'Retirada no Local / A Combinar';

insert into public.store_settings (id, pix_discount_percent, max_installments, pickup_enabled, pickup_label)
values (1, 5, 3, true, 'Retirada no Local / A Combinar')
on conflict (id) do nothing;

drop trigger if exists trg_store_settings_updated_at on public.store_settings;
create trigger trg_store_settings_updated_at
  before update on public.store_settings
  for each row
  execute function public.set_updated_at();

-- ============================================================================
-- 5. SEGURANCA — GRANTS E ROW LEVEL SECURITY (RLS)
-- ============================================================================

-- 5.1 RLS: public.products
grant select on public.products to anon, authenticated;
grant insert, update, delete on public.products to authenticated;

alter table public.products enable row level security;

do $$
declare
  pol record;
begin
  for pol in
    select policyname
    from pg_policies
    where schemaname = 'public' and tablename = 'products'
  loop
    execute format('drop policy if exists %I on public.products;', pol.policyname);
  end loop;
end $$;

create policy "Vitrine leitura produtos ativos"
  on public.products
  for select
  to anon
  using (active = true);

create policy "Admin leitura todos produtos"
  on public.products
  for select
  to authenticated
  using (true);

create policy "Admin insercao produtos"
  on public.products
  for insert
  to authenticated
  with check (true);

create policy "Admin atualizacao produtos"
  on public.products
  for update
  to authenticated
  using (true)
  with check (true);

create policy "Admin exclusao produtos"
  on public.products
  for delete
  to authenticated
  using (true);

-- 5.2 RLS: public.orders
-- ZERO acesso para 'anon'. Criacao de pedidos, validacao de precos/frete,
-- baixa de pagamento e baixa de estoque acontecem exclusivamente no backend
-- Vercel (/api/create-order, /api/create-payment, /api/webhook-mp) via service_role.
revoke all on public.orders from anon;
grant select, update, delete on public.orders to authenticated;

alter table public.orders enable row level security;

do $$
declare
  pol record;
begin
  for pol in
    select policyname
    from pg_policies
    where schemaname = 'public' and tablename = 'orders'
  loop
    execute format('drop policy if exists %I on public.orders;', pol.policyname);
  end loop;
end $$;

create policy "Admin leitura pedidos"
  on public.orders
  for select
  to authenticated
  using (true);

create policy "Admin atualizacao pedidos"
  on public.orders
  for update
  to authenticated
  using (true)
  with check (true);

create policy "Admin exclusao pedidos"
  on public.orders
  for delete
  to authenticated
  using (true);

-- 5.3 RLS: public.store_settings
grant select on public.store_settings to anon, authenticated;
grant insert, update on public.store_settings to authenticated;

alter table public.store_settings enable row level security;

do $$
declare
  pol record;
begin
  for pol in
    select policyname
    from pg_policies
    where schemaname = 'public' and tablename = 'store_settings'
  loop
    execute format('drop policy if exists %I on public.store_settings;', pol.policyname);
  end loop;
end $$;

create policy "Leitura publica das configuracoes da loja"
  on public.store_settings
  for select
  to anon, authenticated
  using (true);

create policy "Admin insere configuracoes"
  on public.store_settings
  for insert
  to authenticated
  with check (id = 1);

create policy "Admin atualiza configuracoes"
  on public.store_settings
  for update
  to authenticated
  using (id = 1)
  with check (id = 1);

-- ============================================================================
-- 6. STORAGE — BUCKET DE IMAGENS DOS PRODUTOS (product-images)
-- ============================================================================
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'product-images',
  'product-images',
  true,
  5242880,
  array['image/webp', 'image/jpeg', 'image/png', 'image/avif']
)
on conflict (id) do update
set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Leitura publica imagens produtos" on storage.objects;
drop policy if exists "Admin upload imagens produtos" on storage.objects;
drop policy if exists "Admin atualizacao imagens produtos" on storage.objects;
drop policy if exists "Admin exclusao imagens produtos" on storage.objects;

create policy "Leitura publica imagens produtos"
  on storage.objects
  for select
  using (bucket_id = 'product-images');

create policy "Admin upload imagens produtos"
  on storage.objects
  for insert
  to authenticated
  with check (bucket_id = 'product-images');

create policy "Admin atualizacao imagens produtos"
  on storage.objects
  for update
  to authenticated
  using (bucket_id = 'product-images')
  with check (bucket_id = 'product-images');

create policy "Admin exclusao imagens produtos"
  on storage.objects
  for delete
  to authenticated
  using (bucket_id = 'product-images');


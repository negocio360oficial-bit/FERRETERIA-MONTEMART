var e=`-- =====================================================================
-- FASE 1 · FUNDAMENTOS
-- Empresas, configuración, sucursales, departamentos, cajas, perfiles,
-- roles, permisos, membresías, acceso por sucursal, numeración de
-- documentos y bitácora de auditoría. Todo protegido con RLS.
--
-- Convenciones:
--   * UUID como clave primaria.
--   * Estados como texto con CHECK (valores controlados).
--   * Funciones auxiliares de seguridad en el esquema "app" (NO expuesto
--     por la API REST). Las RPC públicas viven en "public".
--   * Toda función SECURITY DEFINER fija search_path = '' y usa nombres
--     calificados para evitar secuestro de search_path.
-- =====================================================================

create extension if not exists pgcrypto;

create schema if not exists app;
grant usage on schema app to authenticated, service_role;

-- ---------------------------------------------------------------------
-- Utilidades genéricas
-- ---------------------------------------------------------------------
create or replace function app.set_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end $$;

create or replace function app.forbid_company_change() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.company_id is distinct from old.company_id then
    raise exception 'No se permite mover registros entre empresas' using errcode = '42501';
  end if;
  return new;
end $$;

-- ---------------------------------------------------------------------
-- Catálogo global de permisos (no pertenece a una empresa)
-- ---------------------------------------------------------------------
create table public.permissions (
  code        text primary key,
  module      text not null,
  description text not null,
  sort_order  int  not null default 0
);

-- ---------------------------------------------------------------------
-- Empresas
-- ---------------------------------------------------------------------
create table public.companies (
  id            uuid primary key default gen_random_uuid(),
  name          text not null check (length(trim(name)) between 2 and 150),
  legal_name    text,
  tax_id        text,
  address       text,
  phone         text,
  email         text,
  logo_url      text,
  currency_code text not null default 'NIO' check (currency_code ~ '^[A-Z]{3}$'),
  status        text not null default 'activo' check (status in ('activo','inactivo','suspendido')),
  created_by    uuid references auth.users(id),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create trigger trg_companies_updated before update on public.companies
  for each row execute function app.set_updated_at();

create table public.company_settings (
  company_id               uuid primary key references public.companies(id) on delete cascade,
  currency_symbol          text not null default 'C$',
  currency_decimals        smallint not null default 2 check (currency_decimals between 0 and 4),
  rounding_mode            text not null default 'half_up' check (rounding_mode in ('half_up','half_even','down','up')),
  rounding_increment       numeric(10,4) not null default 0.01 check (rounding_increment > 0),
  default_tax_rate         numeric(6,3) not null default 15.000 check (default_tax_rate between 0 and 100),
  prices_include_tax       boolean not null default true,
  allow_negative_stock     boolean not null default false,
  allow_sales_without_shift boolean not null default false,
  require_customer_for_credit boolean not null default true,
  timezone                 text not null default 'America/Managua',
  ticket_header            text,
  ticket_footer            text default 'Gracias por su compra',
  ticket_width_mm          smallint not null default 80 check (ticket_width_mm in (58, 80)),
  fiscal_notes             text,
  updated_at               timestamptz not null default now()
);
create trigger trg_company_settings_updated before update on public.company_settings
  for each row execute function app.set_updated_at();

-- ---------------------------------------------------------------------
-- Sucursales, departamentos, cajas
-- ---------------------------------------------------------------------
create table public.branches (
  id          uuid primary key default gen_random_uuid(),
  company_id  uuid not null references public.companies(id) on delete restrict,
  code        text not null check (code ~ '^[A-Za-z0-9_-]{1,20}$'),
  name        text not null check (length(trim(name)) between 2 and 120),
  address     text,
  phone       text,
  is_main     boolean not null default false,
  status      text not null default 'activo' check (status in ('activo','inactivo')),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (company_id, code)
);
create unique index ux_branches_one_main on public.branches(company_id) where is_main;
create index ix_branches_company on public.branches(company_id);
create trigger trg_branches_updated before update on public.branches
  for each row execute function app.set_updated_at();
create trigger trg_branches_company before update on public.branches
  for each row execute function app.forbid_company_change();

create table public.departments (
  id          uuid primary key default gen_random_uuid(),
  company_id  uuid not null references public.companies(id) on delete restrict,
  branch_id   uuid references public.branches(id) on delete restrict,
  name        text not null check (length(trim(name)) between 2 and 120),
  description text,
  status      text not null default 'activo' check (status in ('activo','inactivo')),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create unique index ux_departments_name on public.departments(company_id, coalesce(branch_id, '00000000-0000-0000-0000-000000000000'::uuid), lower(name));
create trigger trg_departments_updated before update on public.departments
  for each row execute function app.set_updated_at();
create trigger trg_departments_company before update on public.departments
  for each row execute function app.forbid_company_change();

create table public.registers (
  id          uuid primary key default gen_random_uuid(),
  company_id  uuid not null references public.companies(id) on delete restrict,
  branch_id   uuid not null references public.branches(id) on delete restrict,
  code        text not null check (code ~ '^[A-Za-z0-9_-]{1,20}$'),
  name        text not null check (length(trim(name)) between 2 and 80),
  status      text not null default 'activo' check (status in ('activo','inactivo')),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (branch_id, code)
);
create index ix_registers_company on public.registers(company_id);
create trigger trg_registers_updated before update on public.registers
  for each row execute function app.set_updated_at();
create trigger trg_registers_company before update on public.registers
  for each row execute function app.forbid_company_change();

-- Coherencia: la sucursal de un departamento/caja debe ser de la misma empresa.
create or replace function app.check_branch_company() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.branch_id is not null and not exists (
    select 1 from public.branches b where b.id = new.branch_id and b.company_id = new.company_id
  ) then
    raise exception 'La sucursal no pertenece a la empresa' using errcode = '23503';
  end if;
  return new;
end $$;
create trigger trg_departments_branch before insert or update on public.departments
  for each row execute function app.check_branch_company();
create trigger trg_registers_branch before insert or update on public.registers
  for each row execute function app.check_branch_company();

-- ---------------------------------------------------------------------
-- Perfiles de usuario (1:1 con auth.users)
-- ---------------------------------------------------------------------
create table public.profiles (
  id          uuid primary key references auth.users(id) on delete cascade,
  full_name   text not null default '',
  email       text,
  phone       text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index ix_profiles_email on public.profiles(email);
create trigger trg_profiles_updated before update on public.profiles
  for each row execute function app.set_updated_at();

create or replace function app.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles(id, full_name, email)
  values (new.id, coalesce(new.raw_user_meta_data->>'full_name', ''), new.email)
  on conflict (id) do nothing;
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function app.handle_new_user();

-- ---------------------------------------------------------------------
-- Roles, permisos por rol, membresías y acceso a sucursales
-- ---------------------------------------------------------------------
create table public.roles (
  id          uuid primary key default gen_random_uuid(),
  company_id  uuid not null references public.companies(id) on delete cascade,
  code        text not null check (code ~ '^[a-z0-9_]{2,40}$'),
  name        text not null check (length(trim(name)) between 2 and 80),
  description text,
  is_system   boolean not null default false,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (company_id, code)
);
create trigger trg_roles_updated before update on public.roles
  for each row execute function app.set_updated_at();
create trigger trg_roles_company before update on public.roles
  for each row execute function app.forbid_company_change();

create or replace function app.protect_system_roles() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    if old.is_system then
      raise exception 'Los roles del sistema no se pueden eliminar' using errcode = '42501';
    end if;
    if exists (select 1 from public.company_members m where m.role_id = old.id) then
      raise exception 'El rol tiene usuarios asignados' using errcode = '23503';
    end if;
    return old;
  end if;
  if old.is_system and (new.code <> old.code or new.is_system <> old.is_system) then
    raise exception 'No se puede cambiar el código de un rol del sistema' using errcode = '42501';
  end if;
  if not old.is_system and new.is_system then
    raise exception 'No se puede convertir un rol en rol del sistema' using errcode = '42501';
  end if;
  return new;
end $$;

create table public.role_permissions (
  role_id         uuid not null references public.roles(id) on delete cascade,
  permission_code text not null references public.permissions(code) on delete cascade,
  primary key (role_id, permission_code)
);

create table public.company_members (
  id           uuid primary key default gen_random_uuid(),
  company_id   uuid not null references public.companies(id) on delete cascade,
  user_id      uuid not null references auth.users(id) on delete cascade,
  role_id      uuid not null references public.roles(id) on delete restrict,
  status       text not null default 'activo' check (status in ('activo','inactivo')),
  all_branches boolean not null default false,
  default_branch_id uuid references public.branches(id),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  unique (company_id, user_id)
);
create index ix_members_user on public.company_members(user_id);
create trigger trg_members_updated before update on public.company_members
  for each row execute function app.set_updated_at();
create trigger trg_members_company before update on public.company_members
  for each row execute function app.forbid_company_change();

create trigger trg_roles_protect before update or delete on public.roles
  for each row execute function app.protect_system_roles();

create table public.user_branch_access (
  member_id  uuid not null references public.company_members(id) on delete cascade,
  branch_id  uuid not null references public.branches(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (member_id, branch_id)
);
create index ix_uba_branch on public.user_branch_access(branch_id);

-- ---------------------------------------------------------------------
-- Numeración de documentos por sucursal / tipo / serie
-- ---------------------------------------------------------------------
create table public.document_sequences (
  id          uuid primary key default gen_random_uuid(),
  company_id  uuid not null references public.companies(id) on delete cascade,
  branch_id   uuid not null references public.branches(id) on delete restrict,
  doc_type    text not null check (doc_type in ('ticket','factura','cotizacion','devolucion','nota_credito','recibo','compra','orden_compra','traslado','ajuste','inventario_fisico')),
  series      text not null default 'A' check (series ~ '^[A-Z0-9-]{1,10}$'),
  prefix      text not null default '',
  next_number bigint not null default 1 check (next_number > 0),
  padding     smallint not null default 6 check (padding between 1 and 12),
  is_fiscal   boolean not null default false,
  status      text not null default 'activo' check (status in ('activo','inactivo')),
  updated_at  timestamptz not null default now(),
  unique (branch_id, doc_type, series)
);
create trigger trg_docseq_updated before update on public.document_sequences
  for each row execute function app.set_updated_at();
create trigger trg_docseq_branch before insert or update on public.document_sequences
  for each row execute function app.check_branch_company();

-- Candado: la numeración nunca retrocede ni cambia de tipo/serie (evita duplicados).
create or replace function app.protect_sequence() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.next_number < old.next_number then
    raise exception 'La numeración no puede retroceder (actual %)', old.next_number using errcode = '42501';
  end if;
  if new.doc_type <> old.doc_type or new.series <> old.series or new.branch_id <> old.branch_id then
    raise exception 'No se puede cambiar el tipo, serie o sucursal de una numeración' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger trg_docseq_protect before update on public.document_sequences
  for each row execute function app.protect_sequence();

-- ---------------------------------------------------------------------
-- Bitácora de auditoría (solo inserción, inmutable)
-- ---------------------------------------------------------------------
create table public.audit_logs (
  id          bigint generated always as identity primary key,
  company_id  uuid references public.companies(id) on delete set null,
  branch_id   uuid,
  user_id     uuid,
  event_type  text not null check (event_type in ('auth','create','update','delete','status','operation','security','config')),
  module      text not null,
  action      text not null,
  entity      text,
  entity_id   text,
  data        jsonb not null default '{}'::jsonb,
  created_at  timestamptz not null default now()
);
create index ix_audit_company_date on public.audit_logs(company_id, created_at desc);
create index ix_audit_entity on public.audit_logs(entity, entity_id);
create index ix_audit_user on public.audit_logs(user_id, created_at desc);

create or replace function app.audit_immutable() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception 'La bitácora es inmutable' using errcode = '42501';
end $$;
create trigger trg_audit_no_update before update or delete on public.audit_logs
  for each row execute function app.audit_immutable();
create trigger trg_audit_no_truncate before truncate on public.audit_logs
  for each statement execute function app.audit_immutable();

create or replace function app.log(
  p_company uuid, p_event text, p_module text, p_action text,
  p_entity text default null, p_entity_id text default null,
  p_data jsonb default '{}'::jsonb, p_branch uuid default null
) returns void
language sql security definer set search_path = '' as $$
  insert into public.audit_logs(company_id, branch_id, user_id, event_type, module, action, entity, entity_id, data)
  values (p_company, p_branch, auth.uid(), p_event, p_module, p_action, p_entity, p_entity_id, coalesce(p_data, '{}'::jsonb));
$$;

-- Trigger genérico: registra altas, cambios (solo columnas modificadas) y bajas.
create or replace function app.audit_row() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_new jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) end;
  v_old jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) end;
  v_row jsonb := coalesce(v_new, v_old);
  v_company uuid;
  v_diff jsonb := '{}'::jsonb;
  k text;
begin
  v_company := coalesce((v_row->>'company_id')::uuid, case when tg_table_name = 'companies' then (v_row->>'id')::uuid end);
  if tg_op = 'UPDATE' then
    for k in select jsonb_object_keys(v_new) loop
      if k <> 'updated_at' and (v_new->k) is distinct from (v_old->k) then
        v_diff := v_diff || jsonb_build_object(k, jsonb_build_object('antes', v_old->k, 'despues', v_new->k));
      end if;
    end loop;
    if v_diff = '{}'::jsonb then return new; end if;
  end if;
  insert into public.audit_logs(company_id, branch_id, user_id, event_type, module, action, entity, entity_id, data)
  values (
    v_company,
    case when v_row ? 'branch_id' then (v_row->>'branch_id')::uuid when tg_table_name = 'branches' then (v_row->>'id')::uuid end,
    auth.uid(),
    case tg_op when 'INSERT' then 'create' when 'UPDATE' then 'update' else 'delete' end,
    tg_argv[0],
    lower(tg_op),
    tg_table_name,
    coalesce(v_row->>'id', v_row->>'company_id'),
    case tg_op when 'INSERT' then v_new when 'UPDATE' then v_diff else v_old end
  );
  return coalesce(new, old);
end $$;

create trigger trg_audit_companies after insert or update on public.companies for each row execute function app.audit_row('empresa');
create trigger trg_audit_settings after update on public.company_settings for each row execute function app.audit_row('configuracion');
create trigger trg_audit_branches after insert or update on public.branches for each row execute function app.audit_row('sucursales');
create trigger trg_audit_departments after insert or update on public.departments for each row execute function app.audit_row('departamentos');
create trigger trg_audit_registers after insert or update on public.registers for each row execute function app.audit_row('cajas');
create trigger trg_audit_roles after insert or update or delete on public.roles for each row execute function app.audit_row('usuarios');
create trigger trg_audit_members after insert or update on public.company_members for each row execute function app.audit_row('usuarios');
create trigger trg_audit_docseq after insert or update on public.document_sequences for each row execute function app.audit_row('facturacion');

-- ---------------------------------------------------------------------
-- Funciones de seguridad (usadas por RLS y por las RPC)
-- ---------------------------------------------------------------------
create or replace function app.my_member(p_company uuid) returns public.company_members
language sql stable security definer set search_path = '' as $$
  select m.* from public.company_members m
  where m.company_id = p_company and m.user_id = auth.uid() and m.status = 'activo'
$$;

create or replace function app.is_member(p_company uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.company_members m
    join public.companies c on c.id = m.company_id and c.status = 'activo'
    where m.company_id = p_company and m.user_id = auth.uid() and m.status = 'activo'
  )
$$;

create or replace function app.is_superadmin(p_company uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.company_members m
    join public.roles r on r.id = m.role_id
    where m.company_id = p_company and m.user_id = auth.uid() and m.status = 'activo' and r.code = 'superadmin'
  )
$$;

create or replace function app.has_perm(p_company uuid, p_perm text) returns boolean
language sql stable security definer set search_path = '' as $$
  select app.is_member(p_company) and (
    app.is_superadmin(p_company)
    or exists (
      select 1 from public.company_members m
      join public.role_permissions rp on rp.role_id = m.role_id
      where m.company_id = p_company and m.user_id = auth.uid() and m.status = 'activo'
        and rp.permission_code = p_perm
    )
  )
$$;

create or replace function app.can_access_branch(p_branch uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from public.branches b
    join public.company_members m on m.company_id = b.company_id and m.user_id = auth.uid() and m.status = 'activo'
    where b.id = p_branch
      and (
        m.all_branches
        or app.has_perm(b.company_id, 'sucursales.todas')
        or exists (select 1 from public.user_branch_access a where a.member_id = m.id and a.branch_id = b.id)
      )
  )
$$;

-- Exige un permiso lanzando excepción. OJO: una excepción revierte la transacción,
-- incluido cualquier registro de bitácora. Para operaciones donde el intento
-- denegado DEBE quedar registrado, usar app.deny() y devolver el resultado.
create or replace function app.require_perm(p_company uuid, p_perm text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then
    raise exception 'Sesión no válida' using errcode = '28000';
  end if;
  if not app.has_perm(p_company, p_perm) then
    raise exception 'No tiene permiso para esta operación (%)', p_perm using errcode = '42501';
  end if;
end $$;

-- Registra un intento no autorizado y devuelve el error como resultado
-- (sin excepción, para que el registro de bitácora sí se confirme).
create or replace function app.deny(p_company uuid, p_module text, p_reason text, p_message text, p_data jsonb default '{}'::jsonb)
returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform app.log(p_company, 'security', p_module, p_reason, null, null, coalesce(p_data, '{}'::jsonb));
  return jsonb_build_object('ok', false, 'code', 'forbidden', 'message', p_message);
end $$;

-- Siguiente número de documento, con bloqueo de fila (sin huecos por concurrencia).
create or replace function app.next_document_number(p_branch uuid, p_doc_type text, p_series text default 'A')
returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_seq public.document_sequences;
begin
  select * into v_seq from public.document_sequences
   where branch_id = p_branch and doc_type = p_doc_type and series = p_series and status = 'activo'
   for update;
  if not found then
    raise exception 'No hay numeración configurada para % serie % en la sucursal', p_doc_type, p_series using errcode = 'P0002';
  end if;
  update public.document_sequences set next_number = next_number + 1 where id = v_seq.id;
  return v_seq.prefix || v_seq.series || '-' || lpad(v_seq.next_number::text, v_seq.padding, '0');
end $$;

-- Numeración inicial para cada sucursal nueva.
create or replace function app.seed_branch_sequences() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.document_sequences(company_id, branch_id, doc_type, series, prefix)
  select new.company_id, new.id, t.doc_type, 'A', t.prefix
  from (values ('ticket','T'),('factura','F'),('cotizacion','C'),('devolucion','D'),('nota_credito','NC'),
               ('recibo','R'),('compra','CP'),('orden_compra','OC'),('traslado','TR'),('ajuste','AJ'),('inventario_fisico','IF')) t(doc_type, prefix)
  on conflict do nothing;
  return new;
end $$;
create trigger trg_branches_seed after insert on public.branches
  for each row execute function app.seed_branch_sequences();

revoke all on function app.my_member(uuid), app.is_member(uuid), app.is_superadmin(uuid), app.has_perm(uuid, text),
  app.can_access_branch(uuid), app.require_perm(uuid, text), app.deny(uuid, text, text, text, jsonb), app.log(uuid, text, text, text, text, text, jsonb, uuid),
  app.next_document_number(uuid, text, text) from public;
grant execute on function app.is_member(uuid), app.is_superadmin(uuid), app.has_perm(uuid, text),
  app.can_access_branch(uuid) to authenticated;

-- ---------------------------------------------------------------------
-- Catálogo de permisos y plantillas de roles
-- ---------------------------------------------------------------------
insert into public.permissions(code, module, description, sort_order) values
  ('empresa.ver','empresa','Ver datos de la empresa',10),
  ('empresa.editar','empresa','Editar datos de la empresa',11),
  ('configuracion.editar','empresa','Modificar configuración general',12),
  ('sucursales.ver','empresa','Ver sucursales',20),
  ('sucursales.administrar','empresa','Crear y editar sucursales',21),
  ('sucursales.todas','empresa','Acceso a todas las sucursales',22),
  ('departamentos.administrar','empresa','Administrar departamentos',23),
  ('cajas.administrar','empresa','Administrar cajas registradoras',24),
  ('usuarios.ver','usuarios','Ver usuarios',30),
  ('usuarios.administrar','usuarios','Crear y editar usuarios',31),
  ('roles.administrar','usuarios','Administrar roles y permisos',32),
  ('auditoria.ver','auditoria','Consultar la bitácora',40),
  ('productos.ver','productos','Ver productos',100),
  ('productos.crear','productos','Crear productos',101),
  ('productos.editar','productos','Editar productos',102),
  ('productos.desactivar','productos','Desactivar productos',103),
  ('productos.ver_costos','productos','Ver costos de compra',104),
  ('productos.editar_costos','productos','Modificar costos de compra',105),
  ('productos.importar','productos','Importar productos',106),
  ('productos.exportar','productos','Exportar productos',107),
  ('precios.modificar','productos','Modificar precios de venta',108),
  ('inventario.ver','inventario','Ver existencias y movimientos',200),
  ('inventario.entradas','inventario','Registrar entradas',201),
  ('inventario.salidas','inventario','Registrar salidas',202),
  ('inventario.ajustes','inventario','Registrar ajustes',203),
  ('inventario.traslados','inventario','Traslados entre sucursales',204),
  ('inventario.fisico','inventario','Inventarios físicos',205),
  ('inventario.autorizar_ajustes','inventario','Autorizar ajustes de inventario',206),
  ('proveedores.ver','compras','Ver proveedores',300),
  ('proveedores.administrar','compras','Administrar proveedores',301),
  ('compras.ver','compras','Ver compras',302),
  ('compras.crear','compras','Crear órdenes y compras',303),
  ('compras.recibir','compras','Recibir mercancía',304),
  ('compras.anular','compras','Anular compras',305),
  ('cxp.ver','compras','Ver cuentas por pagar',306),
  ('cxp.abonar','compras','Registrar pagos a proveedores',307),
  ('pos.vender','pos','Realizar ventas',400),
  ('pos.cambiar_precio','pos','Cambiar precio en venta',401),
  ('pos.descuento','pos','Aplicar descuentos',402),
  ('pos.descuento_autorizar','pos','Autorizar descuentos mayores al límite',403),
  ('pos.articulo_generico','pos','Vender artículo genérico',404),
  ('pos.venta_credito','pos','Vender a crédito',405),
  ('pos.credito_exceder_limite','pos','Autorizar exceso de límite de crédito',406),
  ('pos.cotizar','pos','Crear cotizaciones',407),
  ('pos.suspender','pos','Suspender y recuperar ventas',408),
  ('caja.abrir','caja','Abrir turno de caja',500),
  ('caja.cerrar','caja','Cerrar su propio turno',501),
  ('caja.cerrar_ajena','caja','Cerrar turnos de otros usuarios',502),
  ('caja.reabrir','caja','Reabrir turnos cerrados',503),
  ('caja.movimientos','caja','Entradas y salidas de efectivo',504),
  ('caja.vender_sin_turno','caja','Vender sin turno abierto',505),
  ('ventas.ver','ventas','Ver ventas propias',600),
  ('ventas.ver_todas','ventas','Ver ventas de todos los vendedores',601),
  ('ventas.anular','ventas','Anular ventas',602),
  ('ventas.reimprimir','ventas','Reimprimir comprobantes',603),
  ('devoluciones.crear','ventas','Registrar devoluciones',604),
  ('devoluciones.autorizar','ventas','Autorizar devoluciones',605),
  ('clientes.ver','clientes','Ver clientes',700),
  ('clientes.administrar','clientes','Crear y editar clientes',701),
  ('clientes.limite_credito','clientes','Modificar límites de crédito',702),
  ('cxc.ver','clientes','Ver cuentas por cobrar',703),
  ('cxc.abonar','clientes','Registrar abonos de clientes',704),
  ('facturacion.ver','facturacion','Ver documentos y series',800),
  ('facturacion.administrar','facturacion','Configurar series y numeración',801),
  ('finanzas.ver','finanzas','Ver información financiera',900),
  ('gastos.registrar','finanzas','Registrar gastos',901),
  ('ingresos.registrar','finanzas','Registrar ingresos',902),
  ('finanzas.anular','finanzas','Anular movimientos financieros',903),
  ('reportes.ventas','reportes','Reportes de ventas',1000),
  ('reportes.inventario','reportes','Reportes de inventario',1001),
  ('reportes.financieros','reportes','Reportes financieros',1002),
  ('reportes.exportar','reportes','Exportar reportes',1003),
  ('respaldo.ejecutar','sistema','Generar respaldos',1100);

-- Plantillas de rol: (código, nombre, descripción, permisos)
create table app.role_templates (
  code        text primary key,
  name        text not null,
  description text not null,
  perms       text[] not null,
  sort_order  int not null
);
insert into app.role_templates values
 ('superadmin','Superadministrador','Acceso total a la empresa', '{}', 1),
 ('admin_empresa','Administrador de empresa','Administra toda la empresa y sus sucursales',
   (select array_agg(code) from public.permissions where code <> 'respaldo.ejecutar'), 2),
 ('admin_sucursal','Administrador de sucursal','Administra las sucursales asignadas',
   (select array_agg(code) from public.permissions where code not in
     ('empresa.editar','configuracion.editar','sucursales.administrar','sucursales.todas','roles.administrar','respaldo.ejecutar','facturacion.administrar')), 3),
 ('supervisor','Supervisor','Supervisa ventas, cajas y autoriza excepciones',
   array['empresa.ver','sucursales.ver','productos.ver','inventario.ver','clientes.ver','clientes.administrar','cxc.ver','cxc.abonar',
     'pos.vender','pos.cambiar_precio','pos.descuento','pos.descuento_autorizar','pos.articulo_generico','pos.venta_credito','pos.credito_exceder_limite','pos.cotizar','pos.suspender',
     'caja.abrir','caja.cerrar','caja.cerrar_ajena','caja.reabrir','caja.movimientos',
     'ventas.ver','ventas.ver_todas','ventas.anular','ventas.reimprimir','devoluciones.crear','devoluciones.autorizar','reportes.ventas','reportes.inventario'], 4),
 ('cajero','Cajero','Cobra ventas y maneja su turno de caja',
   array['productos.ver','clientes.ver','clientes.administrar','cxc.ver','cxc.abonar','pos.vender','pos.venta_credito','pos.cotizar','pos.suspender',
     'caja.abrir','caja.cerrar','caja.movimientos','ventas.ver','ventas.reimprimir'], 5),
 ('vendedor','Vendedor','Atiende clientes y prepara ventas y cotizaciones',
   array['productos.ver','clientes.ver','clientes.administrar','pos.vender','pos.cotizar','pos.suspender','ventas.ver'], 6),
 ('inventario','Encargado de inventario','Controla productos y existencias',
   array['sucursales.ver','productos.ver','productos.crear','productos.editar','productos.desactivar','productos.ver_costos','productos.importar','productos.exportar',
     'inventario.ver','inventario.entradas','inventario.salidas','inventario.ajustes','inventario.traslados','inventario.fisico',
     'proveedores.ver','compras.ver','compras.recibir','reportes.inventario'], 7),
 ('compras','Encargado de compras','Gestiona proveedores, compras y cuentas por pagar',
   array['sucursales.ver','productos.ver','productos.ver_costos','productos.editar_costos','inventario.ver','proveedores.ver','proveedores.administrar',
     'compras.ver','compras.crear','compras.recibir','compras.anular','cxp.ver','reportes.inventario'], 8),
 ('contador','Contador','Consulta y registra información financiera',
   array['empresa.ver','sucursales.ver','productos.ver','productos.ver_costos','ventas.ver','ventas.ver_todas','clientes.ver','cxc.ver','cxp.ver','cxp.abonar',
     'proveedores.ver','compras.ver','facturacion.ver','finanzas.ver','gastos.registrar','ingresos.registrar','finanzas.anular',
     'reportes.ventas','reportes.inventario','reportes.financieros','reportes.exportar'], 9),
 ('auditor','Auditor','Solo lectura y bitácora',
   (select array_agg(code) from public.permissions where code like '%.ver' or code like 'reportes.%') || array['auditoria.ver','sucursales.todas'], 10);

create or replace function app.seed_company_roles(p_company uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.roles(company_id, code, name, description, is_system)
  select p_company, t.code, t.name, t.description, true from app.role_templates t
  on conflict (company_id, code) do nothing;

  insert into public.role_permissions(role_id, permission_code)
  select r.id, p.code
  from app.role_templates t
  join public.roles r on r.company_id = p_company and r.code = t.code
  join public.permissions p on p.code = any(t.perms) or t.code = 'superadmin'
  on conflict do nothing;
end $$;

-- ---------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------
alter table public.permissions        enable row level security;
alter table public.companies          enable row level security;
alter table public.company_settings   enable row level security;
alter table public.branches           enable row level security;
alter table public.departments        enable row level security;
alter table public.registers          enable row level security;
alter table public.profiles           enable row level security;
alter table public.roles              enable row level security;
alter table public.role_permissions   enable row level security;
alter table public.company_members    enable row level security;
alter table public.user_branch_access enable row level security;
alter table public.document_sequences enable row level security;
alter table public.audit_logs         enable row level security;

-- Nadie anónimo accede a nada.
revoke all on all tables in schema public from anon;

create policy permissions_read on public.permissions for select to authenticated using (true);

create policy companies_read on public.companies for select to authenticated
  using (app.is_member(id));
create policy companies_update on public.companies for update to authenticated
  using (app.has_perm(id, 'empresa.editar')) with check (app.has_perm(id, 'empresa.editar'));

create policy settings_read on public.company_settings for select to authenticated
  using (app.is_member(company_id));
create policy settings_update on public.company_settings for update to authenticated
  using (app.has_perm(company_id, 'configuracion.editar')) with check (app.has_perm(company_id, 'configuracion.editar'));

create policy branches_read on public.branches for select to authenticated
  using (app.can_access_branch(id));
create policy branches_insert on public.branches for insert to authenticated
  with check (app.has_perm(company_id, 'sucursales.administrar'));
create policy branches_update on public.branches for update to authenticated
  using (app.has_perm(company_id, 'sucursales.administrar') and app.can_access_branch(id))
  with check (app.has_perm(company_id, 'sucursales.administrar'));

create policy departments_read on public.departments for select to authenticated
  using (app.is_member(company_id) and (branch_id is null or app.can_access_branch(branch_id)));
create policy departments_insert on public.departments for insert to authenticated
  with check (app.has_perm(company_id, 'departamentos.administrar') and (branch_id is null or app.can_access_branch(branch_id)));
create policy departments_update on public.departments for update to authenticated
  using (app.has_perm(company_id, 'departamentos.administrar') and (branch_id is null or app.can_access_branch(branch_id)))
  with check (app.has_perm(company_id, 'departamentos.administrar') and (branch_id is null or app.can_access_branch(branch_id)));

create policy registers_read on public.registers for select to authenticated
  using (app.can_access_branch(branch_id));
create policy registers_insert on public.registers for insert to authenticated
  with check (app.has_perm(company_id, 'cajas.administrar') and app.can_access_branch(branch_id));
create policy registers_update on public.registers for update to authenticated
  using (app.has_perm(company_id, 'cajas.administrar') and app.can_access_branch(branch_id))
  with check (app.has_perm(company_id, 'cajas.administrar') and app.can_access_branch(branch_id));

create or replace function app.shares_company(p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.company_members a
    join public.company_members b on b.company_id = a.company_id
    where a.user_id = auth.uid() and a.status = 'activo' and b.user_id = p_user
  )
$$;
grant execute on function app.shares_company(uuid) to authenticated;

create policy profiles_read on public.profiles for select to authenticated
  using (id = auth.uid() or app.shares_company(id));
create policy profiles_update_self on public.profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());

create policy roles_read on public.roles for select to authenticated
  using (app.is_member(company_id));
create policy roles_insert on public.roles for insert to authenticated
  with check (app.has_perm(company_id, 'roles.administrar') and not is_system);
create policy roles_update on public.roles for update to authenticated
  using (app.has_perm(company_id, 'roles.administrar') and code <> 'superadmin')
  with check (app.has_perm(company_id, 'roles.administrar'));
create policy roles_delete on public.roles for delete to authenticated
  using (app.has_perm(company_id, 'roles.administrar') and not is_system);

create policy role_permissions_read on public.role_permissions for select to authenticated
  using (exists (select 1 from public.roles r where r.id = role_id and app.is_member(r.company_id)));
-- Escritura de role_permissions solo mediante public.set_role_permissions().

create policy members_read on public.company_members for select to authenticated
  using (user_id = auth.uid() or app.has_perm(company_id, 'usuarios.ver'));
-- Escritura de membresías solo mediante RPC / Edge Function (service_role).

create policy uba_read on public.user_branch_access for select to authenticated
  using (exists (select 1 from public.company_members m where m.id = member_id
                 and (m.user_id = auth.uid() or app.has_perm(m.company_id, 'usuarios.ver'))));

create policy docseq_read on public.document_sequences for select to authenticated
  using (app.has_perm(company_id, 'facturacion.ver') and app.can_access_branch(branch_id));
create policy docseq_update on public.document_sequences for update to authenticated
  using (app.has_perm(company_id, 'facturacion.administrar') and app.can_access_branch(branch_id))
  with check (app.has_perm(company_id, 'facturacion.administrar'));
create policy docseq_insert on public.document_sequences for insert to authenticated
  with check (app.has_perm(company_id, 'facturacion.administrar') and app.can_access_branch(branch_id));

create policy audit_read on public.audit_logs for select to authenticated
  using (company_id is not null and app.has_perm(company_id, 'auditoria.ver'));

-- Privilegios explícitos (defensa en profundidad, además de RLS)
revoke insert, update, delete, truncate on public.audit_logs from authenticated, anon;
revoke insert, update, delete, truncate on public.permissions from authenticated, anon;
revoke insert, delete, truncate on public.companies, public.company_settings from authenticated;
revoke insert, update, delete, truncate on public.company_members, public.user_branch_access, public.role_permissions from authenticated;
revoke delete, truncate on public.branches, public.departments, public.registers, public.document_sequences, public.profiles from authenticated;
revoke insert on public.profiles from authenticated;

-- ---------------------------------------------------------------------
-- RPC públicas
-- ---------------------------------------------------------------------

-- Alta de empresa (onboarding). Crea configuración, sucursal matriz,
-- caja principal, departamento general, roles y numeración, y deja al
-- usuario como Superadministrador.
create or replace function public.create_company(
  p_name text,
  p_legal_name text default null,
  p_tax_id text default null,
  p_currency text default 'NIO',
  p_branch_name text default 'Sucursal Matriz'
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_company uuid;
  v_branch uuid;
  v_role uuid;
begin
  if v_uid is null then
    raise exception 'Sesión no válida' using errcode = '28000';
  end if;
  if coalesce(length(trim(p_name)), 0) < 2 then
    raise exception 'El nombre de la empresa es obligatorio' using errcode = '22023';
  end if;
  -- Límite anti-abuso: un usuario no puede crear empresas sin control.
  if (select count(*) from public.companies where created_by = v_uid) >= 3 then
    raise exception 'Límite de empresas por usuario alcanzado' using errcode = '42501';
  end if;

  insert into public.companies(name, legal_name, tax_id, currency_code, created_by)
  values (trim(p_name), nullif(trim(p_legal_name), ''), nullif(trim(p_tax_id), ''), upper(coalesce(p_currency, 'NIO')), v_uid)
  returning id into v_company;

  insert into public.company_settings(company_id, currency_symbol)
  values (v_company, case upper(coalesce(p_currency,'NIO')) when 'NIO' then 'C$' when 'USD' then 'US$' else upper(p_currency) end);

  perform app.seed_company_roles(v_company);
  select id into v_role from public.roles where company_id = v_company and code = 'superadmin';

  insert into public.branches(company_id, code, name, is_main)
  values (v_company, 'MATRIZ', coalesce(nullif(trim(p_branch_name), ''), 'Sucursal Matriz'), true)
  returning id into v_branch;

  insert into public.registers(company_id, branch_id, code, name) values (v_company, v_branch, 'CAJA1', 'Caja principal');
  insert into public.departments(company_id, name) values (v_company, 'Departamento general');

  insert into public.company_members(company_id, user_id, role_id, all_branches, default_branch_id)
  values (v_company, v_uid, v_role, true, v_branch);

  perform app.log(v_company, 'operation', 'empresa', 'empresa_creada', 'companies', v_company::text, jsonb_build_object('nombre', p_name));
  return v_company;
end $$;

-- Permisos efectivos del usuario actual en una empresa (para la interfaz).
create or replace function public.my_permissions(p_company uuid) returns text[]
language sql stable security definer set search_path = '' as $$
  select case
    when not app.is_member(p_company) then array[]::text[]
    when app.is_superadmin(p_company) then (select array_agg(code order by code) from public.permissions)
    else coalesce((
      select array_agg(rp.permission_code order by rp.permission_code)
      from public.company_members m
      join public.role_permissions rp on rp.role_id = m.role_id
      where m.company_id = p_company and m.user_id = auth.uid() and m.status = 'activo'
    ), array[]::text[])
  end
$$;

-- Empresas y sucursales accesibles del usuario actual.
create or replace function public.my_context() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'company_id', c.id,
    'company_name', c.name,
    'member_id', m.id,
    'role_code', r.code,
    'role_name', r.name,
    'default_branch_id', m.default_branch_id,
    'branches', coalesce((
      select jsonb_agg(jsonb_build_object('id', b.id, 'code', b.code, 'name', b.name, 'is_main', b.is_main) order by b.is_main desc, b.name)
      from public.branches b
      where b.company_id = c.id and b.status = 'activo' and app.can_access_branch(b.id)
    ), '[]'::jsonb)
  ) order by c.name), '[]'::jsonb)
  from public.company_members m
  join public.companies c on c.id = m.company_id and c.status = 'activo'
  join public.roles r on r.id = m.role_id
  where m.user_id = auth.uid() and m.status = 'activo'
$$;

-- Actualiza rol, estado y sucursales de un miembro.
create or replace function public.update_member(
  p_member_id uuid,
  p_role_id uuid,
  p_status text,
  p_all_branches boolean,
  p_branch_ids uuid[],
  p_default_branch uuid default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_m public.company_members;
  v_new_role public.roles;
  v_old_role public.roles;
begin
  select * into v_m from public.company_members where id = p_member_id for update;
  if not found then raise exception 'Usuario no encontrado' using errcode = 'P0002'; end if;
  if auth.uid() is null then raise exception 'Sesión no válida' using errcode = '28000'; end if;
  if not app.has_perm(v_m.company_id, 'usuarios.administrar') then
    return app.deny(v_m.company_id, 'usuarios', 'permiso_denegado', 'No tiene permiso para administrar usuarios',
                    jsonb_build_object('permiso', 'usuarios.administrar', 'miembro', p_member_id));
  end if;
  if v_m.user_id = auth.uid() then
    return app.deny(v_m.company_id, 'usuarios', 'intento_modificar_acceso_propio', 'No puede modificar su propio rol o acceso',
                    jsonb_build_object('miembro', p_member_id));
  end if;
  if p_status not in ('activo','inactivo') then
    raise exception 'Estado no válido' using errcode = '22023';
  end if;

  select * into v_new_role from public.roles where id = p_role_id and company_id = v_m.company_id;
  if not found then raise exception 'Rol no válido' using errcode = '22023'; end if;
  select * into v_old_role from public.roles where id = v_m.role_id;

  if (v_new_role.code = 'superadmin' or v_old_role.code = 'superadmin') and not app.is_superadmin(v_m.company_id) then
    return app.deny(v_m.company_id, 'usuarios', 'intento_escalar_privilegios',
      'Solo un Superadministrador puede asignar o modificar a otro Superadministrador', jsonb_build_object('miembro', p_member_id));
  end if;
  if not p_all_branches and coalesce(array_length(p_branch_ids, 1), 0) = 0 then
    raise exception 'Debe asignar al menos una sucursal' using errcode = '22023';
  end if;
  if exists (select 1 from unnest(coalesce(p_branch_ids, '{}')) bid
             where not exists (select 1 from public.branches b where b.id = bid and b.company_id = v_m.company_id)) then
    raise exception 'Sucursal no válida' using errcode = '22023';
  end if;
  -- Un administrador sin acceso global no puede otorgar sucursales que él no tiene.
  if (p_all_branches and not app.has_perm(v_m.company_id, 'sucursales.todas')
      and not coalesce((app.my_member(v_m.company_id)).all_branches, false))
     or exists (select 1 from unnest(coalesce(p_branch_ids, '{}')) bid where not app.can_access_branch(bid)) then
    return app.deny(v_m.company_id, 'usuarios', 'intento_escalar_privilegios',
      'No puede otorgar acceso a sucursales que usted no administra', jsonb_build_object('miembro', p_member_id));
  end if;

  update public.company_members
     set role_id = p_role_id, status = p_status, all_branches = p_all_branches,
         default_branch_id = coalesce(p_default_branch, case when p_all_branches then null else p_branch_ids[1] end)
   where id = p_member_id;

  delete from public.user_branch_access where member_id = p_member_id;
  if not p_all_branches then
    insert into public.user_branch_access(member_id, branch_id)
    select p_member_id, bid from unnest(p_branch_ids) bid on conflict do nothing;
  end if;

  perform app.log(v_m.company_id, 'security', 'usuarios', 'acceso_modificado', 'company_members', p_member_id::text,
    jsonb_build_object('rol', v_new_role.code, 'estado', p_status, 'todas_sucursales', p_all_branches, 'sucursales', p_branch_ids));
  return jsonb_build_object('ok', true);
end $$;

-- Reemplaza los permisos de un rol.
create or replace function public.set_role_permissions(p_role_id uuid, p_codes text[]) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_role public.roles;
  v_before text[];
begin
  select * into v_role from public.roles where id = p_role_id for update;
  if not found then raise exception 'Rol no encontrado' using errcode = 'P0002'; end if;
  if auth.uid() is null then raise exception 'Sesión no válida' using errcode = '28000'; end if;
  if not app.has_perm(v_role.company_id, 'roles.administrar') then
    return app.deny(v_role.company_id, 'usuarios', 'permiso_denegado', 'No tiene permiso para administrar roles',
                    jsonb_build_object('permiso', 'roles.administrar', 'rol', p_role_id));
  end if;
  if v_role.code = 'superadmin' then
    raise exception 'El rol Superadministrador siempre tiene todos los permisos' using errcode = '22023';
  end if;
  -- Nadie puede otorgar permisos que no posee (salvo Superadministrador).
  if not app.is_superadmin(v_role.company_id) and exists (
    select 1 from unnest(coalesce(p_codes, '{}')) c where not app.has_perm(v_role.company_id, c)
  ) then
    return app.deny(v_role.company_id, 'usuarios', 'intento_escalar_privilegios', 'No puede otorgar permisos que usted no tiene',
                    jsonb_build_object('rol', p_role_id, 'permisos', p_codes));
  end if;
  if exists (select 1 from unnest(coalesce(p_codes, '{}')) c where not exists (select 1 from public.permissions p where p.code = c)) then
    raise exception 'Permiso inexistente' using errcode = '22023';
  end if;

  select coalesce(array_agg(permission_code order by permission_code), '{}') into v_before
    from public.role_permissions where role_id = p_role_id;

  delete from public.role_permissions where role_id = p_role_id;
  insert into public.role_permissions(role_id, permission_code)
  select p_role_id, c from unnest(coalesce(p_codes, '{}')) c on conflict do nothing;

  perform app.log(v_role.company_id, 'security', 'usuarios', 'permisos_rol_modificados', 'roles', p_role_id::text,
    jsonb_build_object('rol', v_role.code,
      'agregados', (select coalesce(array_agg(c), '{}') from unnest(coalesce(p_codes, '{}')) c where c <> all(v_before)),
      'quitados',  (select coalesce(array_agg(c), '{}') from unnest(v_before) c where c <> all(coalesce(p_codes, '{}')))));
  return jsonb_build_object('ok', true);
end $$;

-- Lista de usuarios de la empresa con perfil, rol y sucursales.
create or replace function public.list_members(p_company uuid)
returns table (
  member_id uuid, user_id uuid, full_name text, email text, phone text,
  role_id uuid, role_code text, role_name text, status text, all_branches boolean,
  branch_ids uuid[], default_branch_id uuid, created_at timestamptz
)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not app.has_perm(p_company, 'usuarios.ver') then
    raise exception 'No tiene permiso para ver usuarios' using errcode = '42501';
  end if;
  return query
  select m.id, m.user_id, p.full_name, p.email, p.phone, r.id, r.code, r.name, m.status, m.all_branches,
         coalesce((select array_agg(a.branch_id) from public.user_branch_access a where a.member_id = m.id), '{}'),
         m.default_branch_id, m.created_at
  from public.company_members m
  join public.roles r on r.id = m.role_id
  left join public.profiles p on p.id = m.user_id
  where m.company_id = p_company
  order by m.status, p.full_name;
end $$;

-- Agrega un usuario existente de Auth a la empresa. La Edge Function
-- "admin-users" crea la cuenta y luego llama a esta RPC CON EL TOKEN DEL
-- ADMINISTRADOR, de modo que los permisos se validan aquí.
create or replace function public.add_member(
  p_company uuid, p_user uuid, p_role_id uuid, p_all_branches boolean, p_branch_ids uuid[]
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_role public.roles;
  v_member uuid;
begin
  if auth.uid() is null then raise exception 'Sesión no válida' using errcode = '28000'; end if;
  if not app.has_perm(p_company, 'usuarios.administrar') then
    return app.deny(p_company, 'usuarios', 'permiso_denegado', 'No tiene permiso para administrar usuarios',
                    jsonb_build_object('permiso', 'usuarios.administrar'));
  end if;
  if not exists (select 1 from auth.users where id = p_user) then
    raise exception 'Usuario no encontrado' using errcode = 'P0002';
  end if;
  if exists (select 1 from public.company_members where company_id = p_company and user_id = p_user) then
    raise exception 'El usuario ya pertenece a la empresa' using errcode = '23505';
  end if;
  select * into v_role from public.roles where id = p_role_id and company_id = p_company;
  if not found then raise exception 'Rol no válido' using errcode = '22023'; end if;
  if v_role.code = 'superadmin' and not app.is_superadmin(p_company) then
    return app.deny(p_company, 'usuarios', 'intento_escalar_privilegios',
      'Solo un Superadministrador puede crear otro Superadministrador', jsonb_build_object('usuario', p_user));
  end if;
  if not p_all_branches and coalesce(array_length(p_branch_ids, 1), 0) = 0 then
    raise exception 'Debe asignar al menos una sucursal' using errcode = '22023';
  end if;
  if exists (select 1 from unnest(coalesce(p_branch_ids, '{}')) bid
             where not exists (select 1 from public.branches b where b.id = bid and b.company_id = p_company)) then
    raise exception 'Sucursal no válida' using errcode = '22023';
  end if;
  if (p_all_branches and not app.has_perm(p_company, 'sucursales.todas')
      and not coalesce((app.my_member(p_company)).all_branches, false))
     or exists (select 1 from unnest(coalesce(p_branch_ids, '{}')) bid where not app.can_access_branch(bid)) then
    return app.deny(p_company, 'usuarios', 'intento_escalar_privilegios',
      'No puede otorgar acceso a sucursales que usted no administra', jsonb_build_object('usuario', p_user));
  end if;

  insert into public.company_members(company_id, user_id, role_id, all_branches, default_branch_id)
  values (p_company, p_user, p_role_id, p_all_branches, case when p_all_branches then null else p_branch_ids[1] end)
  returning id into v_member;
  if not p_all_branches then
    insert into public.user_branch_access(member_id, branch_id) select v_member, bid from unnest(p_branch_ids) bid on conflict do nothing;
  end if;
  perform app.log(p_company, 'security', 'usuarios', 'usuario_agregado', 'company_members', v_member::text,
    jsonb_build_object('usuario', p_user, 'rol', v_role.code, 'todas_sucursales', p_all_branches, 'sucursales', p_branch_ids));
  return jsonb_build_object('ok', true, 'member_id', v_member);
end $$;

-- Eventos reportados por el cliente (inicio/cierre de sesión).
create or replace function public.log_client_event(p_company uuid, p_action text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then return; end if;
  if p_action not in ('inicio_sesion','cierre_sesion') then
    raise exception 'Evento no permitido' using errcode = '22023';
  end if;
  if p_company is not null and not app.is_member(p_company) then
    raise exception 'No pertenece a la empresa' using errcode = '42501';
  end if;
  perform app.log(p_company, 'auth', 'seguridad', p_action, 'auth.users', auth.uid()::text, '{}'::jsonb);
end $$;

revoke all on function public.list_members(uuid), public.add_member(uuid, uuid, uuid, boolean, uuid[]) from public, anon;
grant execute on function public.list_members(uuid), public.add_member(uuid, uuid, uuid, boolean, uuid[]) to authenticated;
revoke all on function public.create_company(text, text, text, text, text), public.my_permissions(uuid), public.my_context(),
  public.update_member(uuid, uuid, text, boolean, uuid[], uuid), public.set_role_permissions(uuid, text[]),
  public.log_client_event(uuid, text) from public, anon;
grant execute on function public.create_company(text, text, text, text, text), public.my_permissions(uuid), public.my_context(),
  public.update_member(uuid, uuid, text, boolean, uuid[], uuid), public.set_role_permissions(uuid, text[]),
  public.log_client_event(uuid, text) to authenticated;
`;export{e as default};
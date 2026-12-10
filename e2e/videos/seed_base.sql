-- Videos de capacitación: punto de partida igual al de producción recién instalada
-- (empresa creada, sin productos ni clientes). Datos ficticios, solo base local.
\set ON_ERROR_STOP 1
create or replace function auth.uid() returns uuid language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claim.sub', true), ''),
                  nullif(current_setting('request.jwt.claims', true), '')::jsonb->>'sub')::uuid
$$;
insert into auth.users(id, email, raw_user_meta_data) values
 ('d1d00000-0000-0000-0000-000000000001', 'admin@ferreteria.demo', '{"full_name":"Administrador"}');
select set_config('request.jwt.claim.sub', 'd1d00000-0000-0000-0000-000000000001', false);
select public.create_company('Ferretería MonteMart');

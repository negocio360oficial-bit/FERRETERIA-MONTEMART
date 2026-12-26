var e=`-- Usuarios sin correo: el administrador crea cajeros con un nombre de usuario y
-- puede cambiarles la contraseña si la olvidan (no pueden recuperarla por correo).
--
-- La cuenta de Auth usa la dirección interna «usuario@usuarios.montemart.invalid»
-- (dominio reservado .invalid: nunca existe un buzón real). La Edge Function
-- admin-users cambia la contraseña con la clave service_role SOLO después de que
-- esta RPC, llamada con el token del administrador, lo autorice y lo registre.

create or replace function public.authorize_password_change(p_member_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_m    public.company_members;
  v_role public.roles;
begin
  if auth.uid() is null then raise exception 'Sesión no válida' using errcode = '28000'; end if;
  select * into v_m from public.company_members where id = p_member_id;
  if not found then raise exception 'Usuario no encontrado' using errcode = 'P0002'; end if;
  if not app.has_perm(v_m.company_id, 'usuarios.administrar') then
    return app.deny(v_m.company_id, 'usuarios', 'permiso_denegado', 'No tiene permiso para administrar usuarios',
                    jsonb_build_object('permiso', 'usuarios.administrar', 'miembro', p_member_id));
  end if;
  if v_m.user_id = auth.uid() then
    return app.deny(v_m.company_id, 'usuarios', 'intento_cambiar_contrasena_propia',
      'Su propia contraseña se cambia desde «¿Olvidó su contraseña?» o con su sesión, no aquí', jsonb_build_object('miembro', p_member_id));
  end if;
  select * into v_role from public.roles where id = v_m.role_id;
  if v_role.code = 'superadmin' and not app.is_superadmin(v_m.company_id) then
    return app.deny(v_m.company_id, 'usuarios', 'intento_escalar_privilegios',
      'Solo un Superadministrador puede cambiar la contraseña de otro Superadministrador', jsonb_build_object('miembro', p_member_id));
  end if;
  -- Una cuenta que también pertenece a otra empresa no la controla esta empresa.
  if exists (select 1 from public.company_members o where o.user_id = v_m.user_id and o.company_id <> v_m.company_id) then
    return app.deny(v_m.company_id, 'usuarios', 'cuenta_de_otra_empresa',
      'Esta cuenta también pertenece a otra empresa; la persona debe cambiar su contraseña con «¿Olvidó su contraseña?»',
      jsonb_build_object('miembro', p_member_id));
  end if;
  perform app.log(v_m.company_id, 'security', 'usuarios', 'contrasena_cambiada', 'company_members', p_member_id::text,
    jsonb_build_object('usuario', v_m.user_id, 'rol', v_role.code));
  return jsonb_build_object('ok', true, 'user_id', v_m.user_id);
end $$;

revoke all on function public.authorize_password_change(uuid) from public, anon;
grant execute on function public.authorize_password_change(uuid) to authenticated;
`;export{e as default};
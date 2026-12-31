-- Código del primer administrador. Ejecutar una vez, DESPUÉS de v3_seguridad.sql y v3_permisos_roles.sql, en Supabase > SQL Editor.
--
-- 1. Cambia ESCRIBE_AQUI por el código nuevo del administrador: 6 números que no se hayan usado antes.
-- 2. Pulsa Run y lee el resultado abajo.
-- 3. Borra la consulta del editor. No guardes en el proyecto ni envíes a nadie una copia con el código escrito.
--
-- Los códigos de los demás roles quedan anulados (estuvieron a la vista de cualquiera): el administrador
-- entra en la aplicación y le pone uno nuevo a cada rol en Panel > Gestión de roles.
-- Si algún día se pierde el código del administrador, se puede repetir cambiando `true` por `false`:
-- así los demás roles conservan el suyo.
with
  entrada as (select btrim('ESCRIBE_AQUI') as codigo, true as anular_los_demas),
  revision as (
    select codigo, anular_los_demas, case
      when has_column_privilege('anon', 'public.roles', 'pin', 'select') then 'NO SE CAMBIÓ NADA: primero ejecuta v3_seguridad.sql.'
      when codigo !~ '^[0-9]{6}$' then 'NO SE CAMBIÓ NADA: escribe exactamente 6 números entre las comillas.'
      when codigo ~ '^([0-9]{1,3})\1+$' or strpos('01234567890', codigo) > 0 or strpos('09876543210', codigo) > 0
        then 'NO SE CAMBIÓ NADA: ese código es muy fácil de adivinar.'
      when exists (select 1 from public.roles where pin = codigo) then 'NO SE CAMBIÓ NADA: ese código ya existía, elige otro.'
    end as problema
    from entrada),
  administrador as (
    select id from public.roles
     where permissions ->> '/site-customizer' = 'editor'
        or (permissions ->> '/site-customizer' is null and lower(btrim(name)) in ('admin', 'administrateur'))
     order by lower(btrim(name)) in ('admin', 'administrateur') desc, name, id limit 1),
  cambiados as (
    update public.roles r
       set pin = case when r.id = (select id from administrador) then v.codigo else 'anulado-' || gen_random_uuid() end
      from revision v
     where v.problema is null and (v.anular_los_demas or r.id = (select id from administrador))
    returning r.id, r.name),
  creado as (
    insert into public.roles (name, pin, permissions)
    select 'Admin', codigo, '{"/dashboard":"editor","/para-llevar":"editor","/ventes":"editor","/cocina":"editor","/resume-ventes":"editor","/produits":"editor","/ingredients":"editor","/promotions":"editor","/site-customizer":"editor","/pagos":"editor","__home_page":"/dashboard"}'
      from revision where problema is null and not exists (select 1 from administrador)
    returning id, name)
select coalesce(problema, 'LISTO. Entra en la aplicación con el código nuevo. Rol: '
         || coalesce((select name from creado), (select c.name from cambiados c join administrador a using (id)))
         || '. Códigos anulados: ' || (select count(*) from cambiados c where c.id is distinct from (select id from administrador)) || '.') as resultado
  from revision;

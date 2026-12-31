-- Qué ve y qué hace cada rol. Ejecutar DESPUÉS de v3_seguridad.sql y ANTES de v3_primer_administrador.sql.
-- Reconoce los roles por su nombre (sin mirar mayúsculas ni tildes). No crea ni borra roles y no toca ningún código.
-- Se puede repetir: vuelve a poner estos permisos, así que borra lo que se haya cambiado a mano en esos tres roles.
-- « editor » = trabaja ahí ; « readonly » = solo mira ; « none » = no la ve. « /pagos » = ver y confirmar los pagos en línea.
do $$ begin
  if to_regprocedure('privado.ve(text[])') is null then raise exception 'Falta ejecutar antes v3_seguridad.sql'; end if;
end $$;

with
  permisos(nombres, ficha) as (values
    (array['admin', 'administrateur', 'administrador'], '{"/dashboard":"editor","/para-llevar":"editor","/ventes":"editor","/cocina":"editor","/site-customizer":"editor","/produits":"editor","/ingredients":"editor","/promotions":"editor","/resume-ventes":"editor","/pagos":"editor","__home_page":"/dashboard"}'::jsonb),
    (array['mesero'], '{"/dashboard":"none","/para-llevar":"editor","/ventes":"editor","/cocina":"readonly","/site-customizer":"none","/produits":"none","/ingredients":"none","/promotions":"none","/resume-ventes":"none","/pagos":"none","__home_page":"/ventes"}'),
    (array['cocina'], '{"/dashboard":"none","/para-llevar":"none","/ventes":"readonly","/cocina":"editor","/site-customizer":"none","/produits":"none","/ingredients":"none","/promotions":"none","/resume-ventes":"none","/pagos":"none","__home_page":"/cocina"}')),
  cambiados as (
    update public.roles r set permissions = p.ficha from permisos p
     where privado.sin_acentos(r.name) = any (p.nombres) and r.permissions is distinct from p.ficha
    returning r.id)
select r.name as rol,
       case when p.ficha is null then 'SIN TOCAR: nombre no reconocido, revísalo en Panel > Gestión de roles'
            when c.id is null then 'Ya estaba bien' else 'Permisos puestos' end as resultado,
       (select string_agg(e.key, ' ' order by e.key) from jsonb_each_text(coalesce(p.ficha, r.permissions)) e where e.value = 'editor') as trabaja_en,
       (select string_agg(e.key, ' ' order by e.key) from jsonb_each_text(coalesce(p.ficha, r.permissions)) e where e.value = 'readonly') as solo_mira
  from public.roles r left join permisos p on privado.sin_acentos(r.name) = any (p.nombres) left join cambiados c on c.id = r.id
 order by p.ficha is null, r.name;

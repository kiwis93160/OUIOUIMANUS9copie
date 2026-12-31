-- Carta de la versión 3: crea los platos nuevos y pone los precios nuevos.
-- NO EJECUTAR sin revisión y sin el acuerdo del propietario. Se puede volver a ejecutar sin duplicar.
-- No borra nada ni toca platos que no estén en la lista.
-- Los platos nuevos quedan sin receta: completarla en la administración (/produits).
-- Si un plato que debe existir no aparece, o aparece dos veces, se cancela todo.

begin;

create or replace function pg_temp.v3_norm(t text) returns text language sql immutable as $$
  select btrim(regexp_replace(regexp_replace(
    lower(translate(t, 'ÁÀÂÄÉÈÊËÍÌÎÏÓÒÔÖÚÙÛÜÑÇáàâäéèêëíìîïóòôöúùûüñç', 'AAAAEEEEIIIIOOOOUUUUNCaaaaeeeeiiiioooouuuunc')),
    '\mx\s*[0-9]+\M', ' ', 'g'), '[^a-z0-9]+', ' ', 'g'))
$$;

drop table if exists pg_temp.v3_lista;
drop table if exists pg_temp.v3_antes;

create temp table v3_lista (orden int, nom text, alias text[], precio numeric, categoria text, crear boolean, descripcion text);
insert into v3_lista values
  ( 1, 'COSTEÑO',             '{costeno}',                               43000, null, false, null),
  ( 2, 'CRISPY',              '{crispy}',                                37000, null, false, null),
  ( 3, 'BACON CHEESE',        '{bacon cheese,bacon}',                    37000, null, false, null),
  ( 4, 'CHIQUI',              '{chiqui}',                                27000, null, false, null),
  ( 5, 'EUROPEO',             '{europeo}',                               38000, null, false, null),
  ( 6, 'PORKY',               '{porky}',                                 33000, null, false, null),
  ( 7, 'SUGAR',               '{sugar}',                                 32000, null, false, null),
  ( 8, 'VEGGIE',              '{veggie}',                                38000, null, false, null),
  ( 9, 'AROS DE CEBOLLA x8',  '{aros de cebolla,aros}',                  15000, null, false, null),
  (10, 'COCA-COLA',           '{coca cola,coca}',                         6000, null, false, null),
  (11, 'COCA-COLA ZERO',      '{coca cola zero,coca zero,zero}',          6000, null, false, null),
  (12, 'PAPAS PARISINA',      '{papas parisina}',                        14000, 'papas', true, 'Con salsa queso fondu'),
  (13, 'PAPAS QUILLA',        '{papas quilla}',                          21000, 'papas', true, 'Con salsa queso fondu, pollo marinado y maíz dulce'),
  (14, 'PAPAS NEW YORK',      '{papas new york,papas newyork}',          23000, 'papas', true, 'Con salsa queso fondu y tocineta'),
  (15, 'LE SALCHIPAPE',       '{le salchipape,salchipape}',              32000, 'papas', true, 'Papas, salchicha, salsa queso fondu, pollo pesto, pimentón, cebolla grillé, vinagre balsámico y maní'),
  (16, 'NACHOS OUIOUI',       '{nachos ouioui,nachos}',                  15000, 'entradas', true, 'Con salsa napolitana y pesto casero'),
  (17, 'ROLLOS',              '{rollos}',                                18000, 'entradas', true, 'De tocineta y mozzarella');

create temp table v3_antes as select id, prix_vente from public.products;

do $$
declare
  f record;
  v_activos int;
  v_archivados int;
  v_categoria public.categories.id%type;
  v_problemas text[] := '{}';
begin
  for f in select * from v3_lista order by orden loop
    select count(*) filter (where estado::text is distinct from 'archive'),
           count(*) filter (where estado::text = 'archive')
      into v_activos, v_archivados
      from public.products where pg_temp.v3_norm(nom_produit) = any (f.alias);

    if v_activos > 1 then
      v_problemas := v_problemas || format('%s: %s platos con ese nombre', f.nom, v_activos);
    elsif v_activos = 1 then
      update public.products set prix_vente = f.precio
       where pg_temp.v3_norm(nom_produit) = any (f.alias)
         and estado::text is distinct from 'archive'
         and prix_vente is distinct from f.precio;
    elsif v_archivados > 0 then
      v_problemas := v_problemas || format('%s: solo existe archivado', f.nom);
    elsif not f.crear then
      v_problemas := v_problemas || format('%s: no encontrado', f.nom);
    else
      select id into v_categoria from public.categories
       where pg_temp.v3_norm(nom) = f.categoria order by id::text limit 1;
      if v_categoria is null then
        insert into public.categories (nom) values (initcap(f.categoria)) returning id into v_categoria;
      end if;
      insert into public.products (nom_produit, description, prix_vente, categoria_id, estado, image, is_best_seller, best_seller_rank)
      values (f.nom, f.descripcion, f.precio, v_categoria, 'disponible', null, false, null);
    end if;
  end loop;

  if array_length(v_problemas, 1) > 0 then
    raise exception 'Carta no aplicada: %', array_to_string(v_problemas, ' ; ');
  end if;
end $$;

commit;

-- Antes y después (todos los platos, también los que no se tocan).
select p.nom_produit as plato,
       c.nom as categoria,
       a.prix_vente as precio_antes,
       p.prix_vente as precio_despues,
       case when a.id is null then 'creado'
            when a.prix_vente is distinct from p.prix_vente then 'precio cambiado'
            else 'sin cambio' end as resultado,
       (select count(*) from public.product_recipes r where r.product_id = p.id) as lineas_receta
  from public.products p
  left join public.categories c on c.id = p.categoria_id
  left join v3_antes a on a.id = p.id
 order by c.nom, p.nom_produit;

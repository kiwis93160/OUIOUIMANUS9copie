-- Las cuatro promociones de salida. EJECUTAR SOLO EL DÍA DE LA APERTURA, después de v3_carta.sql y v3_seguridad.sql.
-- Si ya existe una promoción con el mismo nombre (o el mismo código), no se toca. Después se cambian en la página Promociones.

begin;

do $$
declare
  v_chiqui uuid; v_papas uuid; r record; v_n int;
begin
  select count(*), min(id::text)::uuid into v_n, v_chiqui from public.products where privado.clave_plato(nom_produit) = 'chiqui' and estado <> 'archive';
  if v_n <> 1 then raise exception 'Debe haber un solo CHIQUI en la carta (hay %)', v_n; end if;
  select count(*), min(id::text)::uuid into v_n, v_papas from public.products where privado.clave_plato(nom_produit) = 'papas parisina' and estado <> 'archive';
  if v_n <> 1 then raise exception 'Debe haber una sola PAPAS PARISINA en la carta (hay %). Ejecuta antes v3_carta.sql', v_n; end if;

  for r in select * from (values
    ('2x1 en Chiqui', 'buy_x_get_y', 40,
      '{"buy_quantity": 2, "get_quantity": 1, "hours_of_day": {"start": "18:00", "end": "22:00"}}'::jsonb,
      jsonb_build_object('type', 'percentage', 'value', 100, 'applies_to', 'products', 'product_ids', jsonb_build_array(v_chiqui)),
      '{"badge_text": "2x1", "banner_text": "2x1 en Chiqui de 6 a 10 p. m."}'::jsonb),
    ('Domicilio gratis', 'free_shipping', 30, '{"min_order_amount": 60000}', '{"type": "percentage", "value": 100, "applies_to": "shipping"}',
      '{"badge_text": "Domicilio gratis", "banner_text": "Domicilio gratis desde $60.000"}'),
    ('Papas Parisina de regalo', 'free_product', 20, '{"min_order_amount": 80000}',
      jsonb_build_object('type', 'percentage', 'value', 100, 'applies_to', 'products', 'product_ids', jsonb_build_array(v_papas)),
      '{"badge_text": "Regalo", "banner_text": "Papas Parisina de regalo desde $80.000"}'),
    ('Bienvenida', 'promo_code', 10, '{"promo_code": "BIENVENIDO", "max_uses_per_customer": 1}', '{"type": "fixed_amount", "value": 5000, "applies_to": "total"}', null))
    as v(nombre, tipo, prioridad, condiciones, descuento, visuales)
  loop
    if not exists (select 1 from public.promotions p where lower(btrim(p.name)) = lower(r.nombre)
                      or (r.condiciones ? 'promo_code' and upper(btrim(p.conditions ->> 'promo_code')) = r.condiciones ->> 'promo_code')) then
      insert into public.promotions (name, type, status, priority, conditions, discount, visuals)
      values (r.nombre, r.tipo, 'active', r.prioridad, r.condiciones, r.descuento, r.visuales);
    end if;
  end loop;
end $$;

commit;

select name, type, status, priority, conditions, discount from public.promotions order by priority desc;

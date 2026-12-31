-- Estructura de la versión 3: pocas columnas y tablas nuevas, ninguna se borra ni cambia de nombre.
-- Orden: v3_estructura -> v3_carta -> v3_seguridad -> v3_permisos_roles -> v3_primer_administrador -> (el día de la apertura) v3_promociones_iniciales -> v3_horarios.
-- Se puede volver a ejecutar. No abre ningún acceso.

begin;

-- Todo lo interno vive aquí: la llave pública no llega a este esquema.
create schema if not exists privado;
revoke all on schema privado from public, anon, authenticated;

-- 1. Pedidos: domicilio cobrado y billete del cliente en su propia casilla (antes iban solo dentro de la dirección),
--    y un número corto que vuelve a 1 cada día para llamar los pedidos en voz alta.
alter table public.orders
  add column if not exists domicilio numeric not null default 0,
  add column if not exists paga_con numeric,
  add column if not exists numero int;

-- Avance de cada plato en cocina, para que el salón vea si ya se empezó: null = sin empezar.
alter table public.order_items add column if not exists preparacion text;

create table if not exists privado.contador_pedidos (dia date primary key, ultimo int not null);

create or replace function privado.numera_pedido() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into privado.contador_pedidos as c (dia, ultimo)
  values ((coalesce(new.date_creation, now()) at time zone 'America/Bogota')::date, 1)
  on conflict (dia) do update set ultimo = c.ultimo + 1
  returning c.ultimo into new.numero;
  return new;
end $$;
drop trigger if exists v3_numera_pedido on public.orders;
create trigger v3_numera_pedido before insert on public.orders for each row execute function privado.numera_pedido();

-- 2. Importes y cantidades que nunca pueden ser negativos.
do $$
declare r record;
begin
  for r in select * from (values
    ('orders', 'v3_importes', 'coalesce(subtotal, 0) >= 0 and coalesce(total_discount, 0) >= 0 and coalesce(total, 0) >= 0 and domicilio >= 0 and coalesce(paga_con, 0) >= 0'),
    ('order_items', 'v3_cantidad', 'quantite > 0 and prix_unitaire >= 0'),
    ('order_items', 'v3_preparacion', 'preparacion in (''en_curso'', ''hecho'')'),
    ('products', 'v3_precio', 'prix_vente >= 0'),
    ('promotions', 'v3_usos', 'usage_count >= 0'),
    ('promotion_usages', 'v3_importe', 'discount_amount >= 0')) as v(tabla, nombre, regla)
  loop
    if not exists (select 1 from pg_constraint where conname = r.nombre and conrelid = format('public.%I', r.tabla)::regclass) then
      execute format('alter table public.%I add constraint %I check (%s)', r.tabla, r.nombre, r.regla);
    end if;
  end loop;
  -- Una promoción se anota una sola vez por pedido.
  if not exists (select 1 from pg_constraint where conname = 'v3_un_uso_por_pedido') then
    alter table public.promotion_usages add constraint v3_un_uso_por_pedido unique (promotion_id, order_id);
  end if;
end $$;

-- 3. Índices de las búsquedas de cada pedido y de cada pantalla.
create index if not exists v3_orders_fecha on public.orders (date_creation);
create index if not exists v3_orders_celular on public.orders (right(regexp_replace(coalesce(client_telephone, ''), '[^0-9]', '', 'g'), 10));
create index if not exists v3_items_pedido on public.order_items (order_id);
create index if not exists v3_recetas_producto on public.product_recipes (product_id);
create index if not exists v3_ventas_pedido on public.sales (order_id);
create index if not exists v3_usos_pedido on public.promotion_usages (order_id);
create index if not exists v3_usos_celular on public.promotion_usages (promotion_id, customer_phone);

-- 4. Al borrar un pedido, sus promociones dejan de contar como usadas.
create or replace function privado.devuelve_uso() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.promotions set usage_count = greatest(usage_count - 1, 0) where id = old.promotion_id;
  return null;
end $$;
drop trigger if exists v3_devuelve_uso on public.promotion_usages;
create trigger v3_devuelve_uso after delete on public.promotion_usages for each row execute function privado.devuelve_uso();

-- 5. Rastro de los platos quitados o rebajados después de salir a cocina. Se escribe solo; nadie lo puede cambiar desde la aplicación.
create table if not exists public.platos_anulados (
  id bigint generated always as identity primary key,
  order_id uuid not null,          -- sin enlace: el rastro queda aunque se borre el pedido
  numero int,
  nom_produit text not null,
  cantidad int not null,
  prix_unitaire numeric not null,
  rol_id text,                     -- rol de la sesión que lo quitó, si la hay
  anulado_en timestamptz not null default now()
);
-- Lo que la cocina necesita para avisar « ANULADO »: la mesa, el plato con sus cambios y si ya lo estaba preparando.
alter table public.platos_anulados add column if not exists mesa text, add column if not exists empezado boolean not null default false, add column if not exists plato jsonb;
alter table public.platos_anulados enable row level security;
revoke all on public.platos_anulados from public, anon, authenticated;

create or replace function privado.anota_anulado() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_quitados int := old.quantite;
begin
  if tg_op = 'UPDATE' and new.estado <> 'annule' then v_quitados := old.quantite - new.quantite; end if;
  if v_quitados > 0 and old.estado <> 'annule' and (old.date_envoi is not null or old.estado <> 'en_attente') then
    insert into public.platos_anulados (order_id, numero, mesa, nom_produit, cantidad, prix_unitaire, rol_id, empezado, plato)
    values (old.order_id, (select o.numero from public.orders o where o.id = old.order_id), (select o.table_nom from public.orders o where o.id = old.order_id), old.nom_produit, v_quitados, old.prix_unitaire,
            nullif(current_setting('request.jwt.claims', true), '')::jsonb -> 'app_metadata' ->> 'rol_id',
            old.estado = 'enviado' and old.preparacion is not null, to_jsonb(old));
  end if;
  return null;
end $$;
drop trigger if exists v3_anota_anulado on public.order_items;
create trigger v3_anota_anulado after delete or update of quantite, estado on public.order_items for each row execute function privado.anota_anulado();

-- 6. Al quitar un plato, el pedido de mesa no se queda esperando a una cocina que ya no tiene nada que preparar.
--    Sin platos enviados vuelve a « no_enviado » (la mesa se puede liberar); si los demás ya están listos, vuelve a « listo » o « servido ».
create or replace function privado.ajusta_cocina() returns trigger
language plpgsql security definer set search_path = '' as $$
declare o public.orders; v_enviados int; v_faltan int; v_estado text;
begin
  if old.estado not in ('enviado', 'listo') or (tg_op = 'UPDATE' and new.estado <> 'annule') then return null; end if;
  -- Dos tabletas que quitan platos a la vez pasan de una en una: la segunda cuenta lo que dejó la primera.
  select * into o from public.orders where id = old.order_id for update;
  if not found or o.type <> 'sur_place' or o.statut = 'finalisee' or o.payment_status = 'paid' or o.estado_cocina = 'no_enviado' then return null; end if;
  select count(*), count(*) filter (where i.estado = 'enviado') into v_enviados, v_faltan from public.order_items i where i.order_id = o.id and i.estado in ('enviado', 'listo');
  if v_enviados = 0 then
    update public.orders set estado_cocina = 'no_enviado', date_envoi_cuisine = null, date_listo_cuisine = null, date_servido = null where id = o.id;
  elsif v_faltan = 0 and o.estado_cocina = 'recibido' then
    -- Una adición ya lista que nadie ha llevado a la mesa sigue por entregar.
    v_estado := case when o.date_servido >= o.date_listo_cuisine
      and not exists (select 1 from public.order_items i where i.order_id = o.id and i.estado = 'listo' and i.date_envoi > o.date_servido) then 'servido' else 'listo' end;
    update public.orders set estado_cocina = v_estado, date_listo_cuisine = coalesce(date_listo_cuisine, now()) where id = o.id;
    update public.restaurant_tables set statut = case v_estado when 'servido' then 'para_pagar' else 'para_entregar' end where id = o.table_id and commande_id = o.id;
  end if;
  return null;
end $$;
drop trigger if exists v3_ajusta_cocina on public.order_items;
create trigger v3_ajusta_cocina after delete or update of estado on public.order_items for each row execute function privado.ajusta_cocina();

-- 7. Un pedido listo tiene listos sus platos, aunque la red se corte justo después de tocar « Listo ».
--    Lo que la sala envió mientras tanto (más nuevo que el envío del pedido) sigue por hacer.
create or replace function privado.completa_listo() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.order_items i set estado = 'listo' where i.order_id = new.id and i.estado = 'enviado' and (i.date_envoi > new.date_envoi_cuisine) is not true;
  return null;
end $$;
drop trigger if exists v3_completa_listo on public.orders;
create trigger v3_completa_listo after update of estado_cocina on public.orders for each row
  when (old.estado_cocina = 'recibido' and new.estado_cocina = 'listo') execute function privado.completa_listo();

revoke all on all functions in schema privado from public, anon, authenticated;
revoke all on all tables in schema privado from public, anon, authenticated;

commit;

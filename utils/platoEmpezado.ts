import type { Order, OrderItem } from '../types';

/** Mismo texto que la base (migrations/v3_seguridad.sql): así se reconoce su rechazo. */
export const PLATO_EMPEZADO = 'La cocina ya empezó este plato: solo el administrador puede quitarlo';

/**
 * La cocina aceptó el plato: tocó « Empezar » o « Listo ».
 * Es la regla `privado.empezado` de la base, que es la que decide; aquí solo sirve para bloquear el botón a tiempo.
 */
export const cocinaYaEmpezo = (
  item: Pick<OrderItem, 'estado' | 'preparacion' | 'date_envoi'>,
  order: Pick<Order, 'estado_cocina' | 'date_listo_cuisine'>,
): boolean =>
  item.estado === 'listo' ||
  (item.estado === 'enviado' &&
    (Boolean(item.preparacion) ||
      (['listo', 'servido', 'entregada'].includes(order.estado_cocina) &&
        item.date_envoi !== undefined &&
        order.date_listo_cuisine !== undefined &&
        item.date_envoi <= order.date_listo_cuisine)));

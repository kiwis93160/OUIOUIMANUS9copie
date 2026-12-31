import type { Order, OrderItem } from '../types';

type PricedItem = Pick<OrderItem, 'prix_unitaire' | 'quantite'>;

export interface OrderTotals {
  subtotal: number;
  total_discount: number;
  total: number;
}

export interface OrderTotalsInput {
  type?: Order['type'] | string;
  items: PricedItem[];
  subtotal?: number | null;
  total_discount?: number | null;
  total?: number | null;
  /** Platos que había antes de un cambio: permite conservar el domicilio incluido en el subtotal. */
  previousItems?: PricedItem[];
}

const positive = (value?: number | null): number =>
  typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0;

export const sumOrderItems = (items: PricedItem[]): number =>
  items.reduce((sum, item) => sum + positive(item.prix_unitaire) * positive(item.quantite), 0);

/**
 * Dinero cobrado por el domicilio: lo que queda del total después de los platos con su descuento.
 * En la base va dentro del subtotal y no tiene venta propia, para no tocar los márgenes por producto.
 */
export const resolveDeliveryRevenue = (order: Pick<Order, 'type' | 'items' | 'total' | 'total_discount'>): number => {
  if (order.type === 'sur_place' || order.items.length === 0) {
    return 0;
  }
  const itemsRevenue = Math.max(0, sumOrderItems(order.items) - positive(order.total_discount));
  return Math.max(0, positive(order.total) - itemsRevenue);
};

/**
 * Única fuente de las cuentas de un pedido. La base recalcula `total = subtotal - total_discount`
 * en cada escritura, así que los tres valores siempre se guardan juntos.
 *
 * - En sala, el subtotal es la suma de los platos.
 * - En línea y para llevar, el subtotal guardado incluye el domicilio: se conserva, y si cambian
 *   los platos solo cambia la parte de los platos.
 */
export const resolveOrderTotals = (input: OrderTotalsInput): OrderTotals => {
  const itemsTotal = sumOrderItems(input.items);
  const discount = positive(input.total_discount);
  const storedSubtotal =
    positive(input.subtotal) || (positive(input.total) > 0 ? positive(input.total) + discount : 0);

  let subtotal: number;
  if (input.type === 'sur_place') {
    subtotal = itemsTotal > 0 || input.previousItems ? itemsTotal : storedSubtotal;
  } else if (input.previousItems) {
    subtotal = itemsTotal + Math.max(0, storedSubtotal - sumOrderItems(input.previousItems));
  } else {
    subtotal = storedSubtotal || itemsTotal;
  }

  const totalDiscount = Math.min(discount, subtotal);
  return { subtotal, total_discount: totalDiscount, total: subtotal - totalDiscount };
};

/** Número que ven el cliente, la caja y la cocina. Sin número en la base: los 4 últimos signos del identificador. */
export const numeroPedido = (pedido: { id: string; numero?: number | null }): string =>
  pedido.numero ? String(pedido.numero) : pedido.id.slice(-4).toUpperCase();

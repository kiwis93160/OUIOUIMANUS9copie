import type { Order, Table } from '../types';

/**
 * Estado de una mesa según su pedido. `sin_pedir`: clientes sentados y nada enviado a cocina.
 * Sin pedido (o si no se encuentra) la mesa está libre.
 */
export const estadoMesa = (
  row: { commande_id?: string | null; statut?: string | null },
  estadoCocina?: Order['estado_cocina'],
): Table['statut'] => {
  if (!row.commande_id || !estadoCocina) return 'libre';
  if (estadoCocina === 'no_enviado') return 'sin_pedir';
  if (estadoCocina === 'listo') return 'para_entregar';
  if (estadoCocina === 'servido' || estadoCocina === 'entregada') return 'para_pagar';
  if (row.statut === 'para_entregar' || row.statut === 'para_pagar') return row.statut;
  return 'en_cuisine';
};

/** Cifras de la sala para el resumen de arriba. */
export const resumirSala = (tables: Table[]) => {
  const ocupadas = tables.filter(table => table.statut !== 'libre');
  const contar = (statut: Table['statut']) => ocupadas.filter(table => table.statut === statut).length;
  return {
    total: tables.length,
    ocupadas: ocupadas.length,
    clientes: ocupadas.reduce((suma, table) => suma + (table.couverts ?? 0), 0),
    sinPedir: contar('sin_pedir'),
    enCocina: contar('en_cuisine'),
    paraEntregar: contar('para_entregar'),
    paraPagar: contar('para_pagar'),
  };
};

export const textoClientes = (cantidad: number): string => `${cantidad} ${cantidad === 1 ? 'cliente' : 'clientes'}`;

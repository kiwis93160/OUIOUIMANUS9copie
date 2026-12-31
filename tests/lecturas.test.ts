import { describe, it, expect, vi, beforeEach } from 'vitest';

// Base de mentira que filtra, ordena y corta las respuestas como Supabase (`tope` filas como máximo).
const base = vi.hoisted(() => ({
  tablas: {} as Record<string, any[]>,
  tope: 1000,
  leidas: [] as { tabla: string; ids: string[] }[],
  escritas: [] as { tabla: string; ids: string[] }[],
  despues: null as null | ((tabla: string) => void),
  rpc: [] as unknown[],
  negado: null as null | string,
}));

vi.mock('../services/supabaseClient', () => {
  // Filtros `.or()` de PostgREST: « columna.op.valor », « columna.in.(a,b) » y « and(...) ».
  const partes = (texto: string) => {
    const lista = [''];
    let nivel = 0;
    for (const c of texto) {
      nivel += c === '(' ? 1 : c === ')' ? -1 : 0;
      if (c === ',' && !nivel) lista.push('');
      else lista[lista.length - 1] += c;
    }
    return lista;
  };
  const cumple = (fila: any, expresion: string): boolean => {
    if (expresion.startsWith('and(')) return partes(expresion.slice(4, -1)).every(p => cumple(fila, p));
    const [, columna, op, valor] = expresion.match(/^(\w+)\.(\w+)\.(.*)$/)!;
    const v = fila[columna!];
    if (op === 'eq') return v === valor;
    if (op === 'gte') return v != null && v >= valor!;
    if (op === 'in') return valor!.slice(1, -1).split(',').includes(v);
    throw new Error(`filtro desconocido: ${expresion}`);
  };

  const from = (tabla: string) => {
    const filtros: ((f: any) => boolean)[] = [];
    const orden: [string, boolean][] = [];
    let rango: [number, number] | null = null;
    let cambio: any = null;
    let una = false;
    const filtrar = (f: (fila: any) => boolean) => { filtros.push(f); return q; };
    const q: any = {
      select: () => q,
      delete: () => q,
      limit: () => q,
      eq: (c: string, v: unknown) => filtrar(f => f[c] === v),
      in: (c: string, v: unknown[]) => filtrar(f => v.includes(f[c])),
      gte: (c: string, v: string) => filtrar(f => f[c] != null && f[c] >= v),
      lt: (c: string, v: string) => filtrar(f => f[c] != null && f[c] < v),
      or: (texto: string) => filtrar(f => partes(texto).some(p => cumple(f, p))),
      order: (c: string, o?: { ascending?: boolean }) => { orden.push([c, o?.ascending !== false]); return q; },
      range: (desde: number, hasta: number) => { rango = [desde, hasta]; return q; },
      update: (datos: any) => { cambio = datos; return q; },
      single: () => { una = true; return q; },
      maybeSingle: () => { una = true; return q; },
      then: (resolver: (v: unknown) => unknown, rechazar?: (e: unknown) => unknown) =>
        Promise.resolve().then(() => {
          let filas = (base.tablas[tabla] ?? []).filter(f => filtros.every(x => x(f)));
          if (cambio) {
            filas.forEach(f => Object.assign(f, cambio));
            base.escritas.push({ tabla, ids: filas.map(f => f.id) });
          } else {
            filas = [...filas].sort((a, b) => {
              for (const [c, asc] of orden) {
                if (a[c] !== b[c]) return (a[c] < b[c] ? -1 : 1) * (asc ? 1 : -1);
              }
              return 0;
            });
            const desde = rango?.[0] ?? 0;
            filas = filas.slice(desde, Math.min(rango ? rango[1] + 1 : Infinity, desde + base.tope));
            base.leidas.push({ tabla, ids: filas.map(f => f.id) });
          }
          const datos = filas.map(f => ({
            ...f,
            ...(tabla === 'orders' && { order_items: (base.tablas.order_items ?? []).filter(i => i.order_id === f.id).map(i => ({ ...i })) }),
          }));
          base.despues?.(tabla);
          return { data: una ? datos[0] ?? null : datos, error: null };
        }).then(resolver, rechazar),
    };
    return q;
  };
  const rpc = async (nombre: string, datos: unknown) => {
    base.rpc.push([nombre, datos]);
    return base.negado ? { data: null, error: { message: base.negado } } : { data: 'rechazado', error: null };
  };
  return { supabase: { from, rpc } };
});

import { api, getBusinessDayStart } from '../services/api';

const hoy = () => new Date(getBusinessDayStart().getTime() + 1000).toISOString();
const ANTIGUO = '2020-01-01T12:00:00.000Z';

const pedido = (id: string, datos: Record<string, unknown> = {}) => ({
  id, type: 'sur_place', statut: 'finalisee', estado_cocina: 'servido', date_creation: hoy(),
  payment_status: 'paid', subtotal: 1000, total: 1000, total_discount: 0, ...datos,
});
const plato = (id: string, order_id: string, datos: Record<string, unknown> = {}) => ({
  id, order_id, produit_id: 'x', nom_produit: 'Taco', prix_unitaire: 1000, quantite: 1, estado: 'en_attente', date_envoi: null, ...datos,
});
const venta = (i: number) => ({ id: `v${String(i).padStart(5, '0')}`, product_id: 'x', product_name: 'Taco', total_price: 1000, sale_date: hoy() });
const varios = <T>(n: number, crear: (i: number) => T): T[] => Array.from({ length: n }, (_, i) => crear(i));
const idsLeidos = () => base.leidas.filter(l => l.tabla === 'orders').flatMap(l => l.ids).sort();

beforeEach(() => {
  base.tablas = {};
  base.tope = 1000;
  base.leidas = [];
  base.escritas = [];
  base.despues = null;
  base.rpc = [];
  base.negado = null;
});

describe.each([1000, 500])('lecturas completas con un servidor que corta en %i filas', tope => {
  beforeEach(() => {
    base.tope = tope;
    base.tablas.sales = varios(2500, venta);
    base.tablas.orders = varios(2500, i => pedido(`p${i}`));
    base.tablas.order_items = varios(2500, i => plato(`i${i}`, `p${i}`));
  });

  it('suma las 2500 ventas y devuelve los 2500 pedidos cerrados', async () => {
    expect(await api.getSalesHistory()).toHaveLength(2500);
    expect(await api.getSalesByProduct()).toEqual([{ name: 'Taco', value: 2_500_000 }]);
    expect(await api.getFinalizedOrders()).toHaveLength(2500);
  });

  it('el tablero y el informe del día cuentan todos los pedidos', async () => {
    const tablero = await api.getDashboardStats('week');
    expect([tablero.commandesPeriode, tablero.ventesPeriode]).toEqual([2500, 2_500_000]);
    // El informe mira « hasta ahora »: los pedidos de prueba quedan justo después de las 5 h.
    vi.useFakeTimers({ toFake: ['Date'], now: getBusinessDayStart().getTime() + 60_000 });
    try {
      expect((await api.generateDailyReport()).ventesDuJour).toBe(2_500_000);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('lecturas por páginas', () => {
  it('una venta que entra entre dos páginas no se cuenta dos veces', async () => {
    base.tablas.sales = varios(1500, venta);
    base.despues = () => {
      base.despues = null;
      base.tablas.sales!.push({ ...venta(9999), sale_date: new Date(Date.now() + 86_400_000).toISOString() });
    };
    const ventas = await api.getSalesHistory();
    expect(new Set(ventas.map(v => v.id)).size).toBe(ventas.length);
    expect(ventas).toHaveLength(1500);
  });
});

describe('solo se piden las filas útiles', () => {
  const enLinea = (id: string, datos: Record<string, unknown>) => pedido(id, { type: 'pedir_en_linea', ...datos });

  beforeEach(() => {
    base.tablas.orders = [
      ...varios(30, i => enLinea(`viejo${i}`, { estado_cocina: 'entregada', date_creation: ANTIGUO })),
      enLinea('porValidar', { statut: 'pendiente_validacion', estado_cocina: 'no_enviado', payment_status: 'unpaid' }),
      pedido('porValidar2', { type: 'a_emporter', statut: 'pendiente_validacion', estado_cocina: 'no_enviado', date_creation: ANTIGUO }),
      enLinea('listo', { statut: 'en_cours', estado_cocina: 'listo' }),
      pedido('mesaLista', { statut: 'en_cours', estado_cocina: 'listo' }),
      pedido('enCocina', { statut: 'en_cours', estado_cocina: 'recibido' }),
      pedido('mesaAbierta', { statut: 'en_cours', estado_cocina: 'no_enviado' }),
    ];
  });

  it('para llevar recibe solo lo que muestra, en el mismo orden', async () => {
    const { pending, ready } = await api.getTakeawayOrders();
    expect(pending.map(o => o.id)).toEqual(['porValidar', 'porValidar2']);
    expect(ready.map(o => o.id)).toEqual(['listo']);
    expect(idsLeidos()).toEqual(['listo', 'porValidar', 'porValidar2']);
  });

  it('los avisos cuentan lo mismo sin leer el historial', async () => {
    expect(await api.getNotificationCounts({ conExistencias: false })).toEqual({
      pendingTakeaway: 2, readyTakeaway: 1, kitchenOrders: 1, lowStockIngredients: 0, readyForService: 1,
    });
    expect(idsLeidos()).toEqual(['enCocina', 'listo', 'mesaLista', 'porValidar', 'porValidar2']);
  });

  it('el informe del día no lee los pedidos antiguos y toma los servidos hoy', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: getBusinessDayStart().getTime() + 60_000 });
    try {
      base.tablas.orders!.push(
        pedido('deHoy'),
        pedido('servidoHoy', { date_creation: ANTIGUO, date_servido: hoy() }),
        pedido('listoHoy', { date_creation: ANTIGUO, date_listo_cuisine: hoy() }),
        pedido('deAntes', { date_creation: ANTIGUO, date_servido: ANTIGUO }),
      );
      expect((await api.generateDailyReport()).ventesDuJour).toBe(3000);
      expect(idsLeidos()).toEqual(['deHoy', 'listoHoy', 'servidoHoy']);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('validar un pedido en línea', () => {
  const pago = { received: true, method: 'transferencia' as const };

  beforeEach(() => {
    base.tablas.orders = [pedido('p1', { type: 'pedir_en_linea', statut: 'pendiente_validacion', estado_cocina: 'no_enviado', payment_status: 'unpaid' })];
    base.tablas.order_items = [plato('a', 'p1'), plato('b', 'p1'), plato('c', 'p1', { estado: 'annule' })];
  });

  const modificadas = (tabla: string) => base.escritas.filter(e => e.tabla === tabla).flatMap(e => e.ids);

  it('dos validaciones a la vez escriben una sola vez', async () => {
    const [una, otra] = await Promise.all([api.validateTakeawayOrder('p1', pago), api.validateTakeawayOrder('p1', pago)]);
    expect([una.statut, otra.statut]).toEqual(['en_cours', 'en_cours']);
    expect(modificadas('orders')).toEqual(['p1']);
    expect(modificadas('order_items')).toEqual(['a', 'b']);
    expect(base.tablas.order_items!.map(i => i.estado)).toEqual(['enviado', 'enviado', 'annule']);
  });

  it('avisa en español si el pedido desaparece mientras se valida', async () => {
    base.despues = () => {
      base.despues = null;
      base.tablas.orders = [];
    };
    await expect(api.validateTakeawayOrder('p1', pago)).rejects.toThrow('No se pudo validar el pedido: ya no existe.');
  });

  it('un pedido rechazado en otra pantalla no pasa por validado', async () => {
    base.despues = () => {
      base.despues = null;
      base.tablas.orders![0].statut = 'rechazado';
    };
    await expect(api.validateTakeawayOrder('p1', pago)).rejects.toThrow('ya se rechazó en otra pantalla');
    await expect(api.validateTakeawayOrder('p1', pago)).rejects.toThrow('ya se rechazó en otra pantalla');
    expect(modificadas('orders')).toEqual([]);
  });

  it('rechazar lo hace todo la base, avisa a las pantallas y no esconde una negativa', async () => {
    const avisos: string[] = [];
    const soltar = [api.notifications.subscribe('orders_updated', () => avisos.push('pedidos')), api.notifications.subscribe('notifications_updated', () => avisos.push('avisos'))];
    await api.rejectTakeawayOrder('p1');
    expect(base.rpc).toEqual([['rechazar_pedido', { p_id: 'p1' }]]);
    expect(base.escritas).toEqual([]);
    expect(avisos.sort()).toEqual(['avisos', 'pedidos']);
    base.negado = 'Este pedido ya se confirmó: no se puede rechazar';
    await expect(api.rejectTakeawayOrder('p1')).rejects.toThrow('No se pudo rechazar el pedido: Este pedido ya se confirmó');
    soltar.forEach(f => f());
  });
});

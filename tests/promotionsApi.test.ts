import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// Base de mentira: cada tabla devuelve sus filas y se apunta todo lo que se pide.
const base = vi.hoisted(() => ({
  tables: {} as Record<string, any[]>,
  errors: {} as Record<string, unknown>,
  rpcs: {} as Record<string, unknown>,
  calls: [] as string[],
}));

vi.mock('../services/supabaseClient', () => {
  const query = (table: string) => {
    let rows = base.tables[table] ?? [];
    let single = false;
    const q: any = {
      select: () => q,
      order: () => q,
      eq: (column: string, value: unknown) => { rows = rows.filter(r => r[column] === value); return q; },
      in: (column: string, values: unknown[]) => { rows = rows.filter(r => values.includes(r[column])); return q; },
      single: () => { single = true; return q; },
      insert: (data: any[]) => { base.calls.push(`insert:${table}`); rows = data; return q; },
      update: (data: any) => { base.calls.push(`update:${table}`); rows = rows.map(r => ({ ...r, ...data })); return q; },
      delete: () => { base.calls.push(`delete:${table}`); return q; },
      then: (resolve: (v: unknown) => unknown, reject?: (e: unknown) => unknown) =>
        Promise.resolve(
          base.errors[table] ? { data: null, error: base.errors[table] } : { data: single ? rows[0] ?? null : rows, error: null },
        ).then(resolve, reject),
    };
    return q;
  };
  return {
    supabase: {
      from: query,
      rpc: async (name: string, args: unknown) => {
        base.calls.push(`rpc:${name}`);
        const answer = base.rpcs[name];
        return { data: typeof answer === 'function' ? answer(args) : answer ?? null, error: answer === undefined ? { message: 'sin función' } : null };
      },
    },
  };
});

import * as api from '../services/promotionsApi';

beforeEach(() => {
  base.tables = {};
  base.errors = {};
  base.rpcs = {};
  base.calls = [];
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

describe('lectura y escritura del personal', () => {
  it('lee la tabla de promociones y avisa en español si falla', async () => {
    base.tables.promotions = [{ id: 'p1', name: '2x1' }];
    expect(await api.fetchPromotions()).toHaveLength(1);
    base.errors.promotions = { message: 'sin permiso' };
    await expect(api.fetchPromotions()).rejects.toThrow('No se pudieron cargar las promociones.');
  });

  it('crea con el contador en cero y pausa sin tocar el contador', async () => {
    const created = await api.createPromotion({ name: 'x', type: 'percentage', status: 'active', priority: 0, conditions: {}, discount: {} as any });
    expect(created.usage_count).toBe(0);
    base.tables.promotions = [{ id: 'p1', status: 'active', usage_count: 7 }];
    const paused = await api.updatePromotionStatus('p1', 'inactive');
    expect(paused).toMatchObject({ status: 'inactive', usage_count: 7 });
  });

  it('da la carta sin los productos archivados', async () => {
    base.tables.products = [
      { id: 'a', nom_produit: 'Chiqui', prix_vente: 18000, categoria_id: 'tacos', estado: 'disponible' },
      { id: 'b', nom_produit: 'Porky', prix_vente: 22000, categoria_id: 'tacos', estado: 'agotado' },
      { id: 'c', nom_produit: 'Viejo', prix_vente: 1, categoria_id: 'tacos', estado: 'archive' },
    ];
    base.tables.categories = [{ id: 'tacos', nom: 'Tacos' }];
    const catalog = await api.fetchPromotionCatalog();
    expect(catalog.products.map(p => [p.name, p.available])).toEqual([['Chiqui', true], ['Porky', false]]);
    expect(catalog.categories).toEqual([{ id: 'tacos', name: 'Tacos' }]);
  });
});

describe('usos', () => {
  it('se leen de la tabla, con el número del pedido', async () => {
    base.tables.promotion_usages = [
      { id: 'u1', promotion_id: 'p1', order_id: 'o1', customer_phone: '3000000000', discount_amount: '18000.00', applied_at: '2026-12-29T23:00:00Z' },
      { id: 'u2', promotion_id: 'otra', order_id: 'o2', discount_amount: 1, applied_at: '2026-12-29T23:00:00Z' },
    ];
    base.tables.orders = [{ id: 'o1', numero: 12 }];
    const usages = await api.fetchPromotionUsages('p1');
    expect(usages).toEqual([expect.objectContaining({ id: 'u1', discount_amount: 18000, order_number: 12 })]);
  });

  it('un error no se confunde con « sin usos »', async () => {
    base.errors.promotion_usages = { message: 'sin permiso' };
    await expect(api.fetchPromotionUsages('p1')).rejects.toThrow('No se pudieron cargar los usos.');
  });
});

describe('lo público', () => {
  it('las promociones activas salen de promociones_publicas, no de la tabla', async () => {
    base.rpcs.promociones_publicas = [{ id: 'p1' }];
    base.tables.promotions = [{ id: 'secreta' }];
    expect(await api.fetchActivePromotions()).toEqual([{ id: 'p1' }]);
    expect(base.calls).toEqual(['rpc:promociones_publicas']);
  });

  it('el código se manda normalizado a validar_codigo', async () => {
    let sent: any;
    base.rpcs.validar_codigo = (args: unknown) => { sent = args; return { ok: true, mensaje: 'Código aplicado.', promocion: { id: 'c1' } }; };
    expect(await api.fetchPromotionByCode('  bienvenido ')).toEqual({ id: 'c1' });
    expect(sent).toEqual({ codigo: 'BIENVENIDO', telefono: null, contexto: {} });
  });

  it('un código que no sirve da null y uno vacío no se pregunta', async () => {
    base.rpcs.validar_codigo = { ok: false, motivo: 'no_valido', mensaje: 'Este código no es válido o ya lo usaste.' };
    expect(await api.fetchPromotionByCode('NADA')).toBeNull();
    base.calls = [];
    expect(await api.fetchPromotionByCode('   ')).toBeNull();
    expect(base.calls).toEqual([]);
  });

  it('si la función falla, se avisa en vez de decir que el código es malo', async () => {
    await expect(api.fetchPromotionByCode('BIENVENIDO')).rejects.toThrow('No se pudo validar el código.');
  });
});

import { describe, it, expect, vi, beforeEach } from 'vitest';

// Base de mentira: `falla` corta la escritura elegida, `antes` cambia los datos justo antes de una escritura.
const base = vi.hoisted(() => ({
  tablas: {} as Record<string, any[]>,
  falla: '',
  antes: null as null | ((clave: string) => void),
}));

vi.mock('../services/supabaseClient', () => {
  const from = (tabla: string) => {
    const filtros: ((f: any) => boolean)[] = [];
    let accion = 'leer';
    let datos: any = null;
    let una = false;
    const filtrar = (f: (fila: any) => boolean) => { filtros.push(f); return q; };
    const q: any = {
      select: () => q,
      order: () => q,
      limit: () => q,
      single: () => { una = true; return q; },
      maybeSingle: () => { una = true; return q; },
      insert: (d: any) => { accion = 'crear'; datos = d; return q; },
      update: (d: any) => { accion = 'cambiar'; datos = d; return q; },
      delete: () => { accion = 'borrar'; return q; },
      eq: (c: string, v: unknown) => filtrar(f => f[c] === v),
      in: (c: string, v: unknown[]) => filtrar(f => v.includes(f[c])),
      gte: (c: string, v: number) => filtrar(f => f[c] >= v),
      lte: (c: string, v: number) => filtrar(f => f[c] <= v),
      then: (bien: (v: unknown) => unknown, mal?: (e: unknown) => unknown) =>
        Promise.resolve().then(() => {
          const clave = `${accion} ${tabla}`;
          base.antes?.(clave);
          if (base.falla === clave) return { data: null, error: { message: 'sin red' } };
          const todas = (base.tablas[tabla] ??= []);
          let filas = todas.filter(f => filtros.every(x => x(f)));
          if (accion === 'crear') {
            filas = [datos].flat().map((d, i) => ({ id: `${tabla}-${todas.length + i + 1}`, ...d }));
            todas.push(...filas);
          }
          if (accion === 'cambiar') filas.forEach(f => Object.assign(f, datos));
          if (accion === 'borrar') base.tablas[tabla] = todas.filter(f => !filas.includes(f));
          const copia = filas.map(f => ({ ...f }));
          return { data: una ? copia[0] ?? null : copia, error: null };
        }).then(bien, mal),
    };
    return q;
  };
  return { supabase: { from, storage: { from: () => ({ remove: async () => ({ error: null }) }) } } };
});

import { api } from '../services/api';

const receta = () => base.tablas.product_recipes!.map(r => [r.product_id, r.ingredient_id, r.qte_utilisee]);
const taco = { nom_produit: 'Taco', prix_vente: 10, categoria_id: 'c1', estado: 'disponible', recipe: [{ ingredient_id: 'pollo', qte_utilisee: 100 }] } as any;

beforeEach(() => {
  base.falla = '';
  base.antes = null;
  base.tablas = {
    products: [{ id: 'p1', nom_produit: 'Taco', prix_vente: 10, categoria_id: 'c1', estado: 'disponible', is_best_seller: false, best_seller_rank: null }],
    product_recipes: [{ id: 'r1', product_id: 'p1', ingredient_id: 'pollo', qte_utilisee: 100 }],
    ingredients: [{ id: 'pollo', nom: 'Pollo', unite: 'kg', stock_minimum: 0, stock_actuel: 10, prix_unitaire: 100 }],
    categories: [{ id: 'c1', nom: 'Tacos' }],
    purchases: [],
  };
});

describe('recetas', () => {
  it('cambia la receta entera', async () => {
    await api.updateProduct('p1', { recipe: [{ ingredient_id: 'queso', qte_utilisee: 30 }] });
    expect(receta()).toEqual([['p1', 'queso', 30]]);
  });

  it('un corte al guardar avisa y no deja el plato sin receta', async () => {
    base.falla = 'crear product_recipes';
    await expect(api.updateProduct('p1', { recipe: [{ ingredient_id: 'queso', qte_utilisee: 30 }] })).rejects.toThrow('Guárdala de nuevo');
    expect(receta()).toEqual([['p1', 'pollo', 100]]);
  });

  it('un producto nuevo no queda guardado sin su receta', async () => {
    base.falla = 'crear product_recipes';
    await expect(api.addProduct(taco)).rejects.toThrow('sin red');
    expect(base.tablas.products!.map(p => p.id)).toEqual(['p1']);
  });
});

describe('productos y categorías', () => {
  it('guarda la marca de destacado al modificar', async () => {
    await api.updateProduct('p1', { is_best_seller: true, best_seller_rank: 2 });
    expect(base.tablas.products![0]).toMatchObject({ is_best_seller: true, best_seller_rank: 2 });
    await api.updateProduct('p1', { is_best_seller: false, best_seller_rank: null });
    expect(base.tablas.products![0]).toMatchObject({ is_best_seller: false, best_seller_rank: null });
  });

  it('marcar agotado no toca el destacado', async () => {
    base.tablas.products![0].is_best_seller = true;
    await api.updateProduct('p1', { estado: 'agotado_temporal' });
    expect(base.tablas.products![0]).toMatchObject({ estado: 'agotado_temporal', is_best_seller: true });
  });

  it('si no se borra, avisa', async () => {
    base.falla = 'borrar products';
    await expect(api.deleteProduct('p1')).rejects.toThrow('No se pudo eliminar el producto');
    expect(receta()).toHaveLength(1);
    base.falla = 'borrar categories';
    await expect(api.deleteCategory('c1')).rejects.toThrow('No se pudo eliminar la categoría');
  });
});

describe('existencias', () => {
  it('no borra un ingrediente que está en una receta, ni sin poder comprobarlo', async () => {
    expect(await api.deleteIngredient('pollo')).toEqual({ success: false });
    base.falla = 'leer product_recipes';
    await expect(api.deleteIngredient('pollo')).rejects.toThrow('No se pudo comprobar');
    expect(base.tablas.ingredients).toHaveLength(1);
  });

  it('una compra suma al stock y promedia el precio', async () => {
    expect(await api.resupplyIngredient('pollo', 10, 200)).toMatchObject({ stock_actuel: 20, prix_unitaire: 150 });
    expect(base.tablas.purchases).toMatchObject([{ ingredient_id: 'pollo', quantite_achetee: 10, prix_total: 2000 }]);
  });

  it('una venta en ese momento no se pierde', async () => {
    let vendido = false;
    base.antes = clave => {
      if (clave === 'cambiar ingredients' && !vendido) { vendido = true; base.tablas.ingredients![0].stock_actuel -= 3; }
    };
    expect(await api.resupplyIngredient('pollo', 10, 100)).toMatchObject({ stock_actuel: 17 });
    expect(base.tablas.purchases).toHaveLength(1);
  });
});

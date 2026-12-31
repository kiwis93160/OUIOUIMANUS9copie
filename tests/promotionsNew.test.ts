import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { Order } from '../types';

const base = vi.hoisted(() => ({ publicas: [] as any[], codigo: null as any, fail: false, products: [] as any[] }));

vi.mock('../services/supabaseClient', () => ({
  supabase: {
    from: (table: string) => {
      const q: any = {
        select: () => q,
        order: () => q,
        then: (resolve: (v: unknown) => unknown) =>
          Promise.resolve({ data: table === 'products' ? base.products : [], error: null }).then(resolve),
      };
      return q;
    },
    rpc: async (name: string) => {
      if (base.fail) return { data: null, error: { message: 'sin red' } };
      if (name === 'promociones_publicas') return { data: base.publicas, error: null };
      return { data: base.codigo ? { ok: true, mensaje: 'Código aplicado.', promocion: base.codigo } : { ok: false, mensaje: 'no' }, error: null };
    },
  },
}));

import { applyPromotionsToOrder } from '../services/promotionsApi';
import { promotionsForProduct } from '../hooks/useProductPromotions';
import { calcula, normaliza } from '../utils/promociones.js';
import {
  Catalog, PromotionForm, buildRow, describeRow, emptyForm, exampleFor, formFromPromotion, fromBogotaInput, normalizeCode,
  toBogotaInput, validateForm,
} from '../components/promotions/promotionForm';

const catalog: Catalog = {
  categories: [{ id: 'tacos', name: 'Tacos' }, { id: 'bebidas', name: 'Bebidas' }],
  products: [
    { id: 'chiqui', name: 'Chiqui', price: 18000, categoryId: 'tacos', available: true },
    { id: 'porky', name: 'Porky', price: 24000, categoryId: 'tacos', available: true },
    { id: 'papas', name: 'Papas', price: 9000, categoryId: 'bebidas', available: true },
  ],
};

// 29 de diciembre de 2026 es martes. Las horas son de Colombia.
const martes = Date.parse('2026-12-29T19:00:00-05:00');
const miercoles = Date.parse('2026-12-30T19:00:00-05:00');

const form = (changes: Partial<PromotionForm>): PromotionForm => ({ ...emptyForm(), ...changes });
const row = (changes: Partial<PromotionForm>) => ({ id: 'p', ...buildRow(form(changes), catalog), status: 'active' });

const cart = (promociones: any[], extra: Record<string, unknown> = {}) =>
  calcula({
    ahora: martes, entrega: 'domicilio', domicilio: 8000,
    productos: [{ producto: 'chiqui', categoria: 'tacos', precio: 18000, cantidad: 4, valor: 72000 }],
    formulas: 0, articulos: 4, regalos: [{ producto: 'papas', nombre: 'Papas', precio: 9000 }],
    promociones, codigo: '', cliente: null, ...extra,
  });

describe('la ventana guarda filas que el cálculo entiende', () => {
  it('2x1 del martes en una categoría', () => {
    const promo = row({ categoryIds: ['tacos'], days: [2] });
    expect(validateForm(form({ categoryIds: ['tacos'], days: [2] }))).toBeNull();
    expect(promo.discount).toEqual({ type: 'percentage', value: 100, applies_to: 'categories', category_ids: ['tacos'] });
    expect(promo.name).toBe('2x1 en Tacos los martes');
    expect(normaliza(promo)).toMatchObject({ modo: 'lleva', lleva: 2, gratis: 1, dias: [2] });
    expect(cart([promo]).descuento).toBe(36000);
    expect(cart([promo], { ahora: miercoles }).descuento).toBe(0);
  });

  it('código de porcentaje, escrito como lo guarda la base', () => {
    const promo = row({ type: 'promo_code', code: '  martes10 ', value: '10' });
    expect(promo.conditions).toEqual({ promo_code: 'MARTES10' });
    expect(cart([promo]).descuento).toBe(0);
    expect(cart([promo], { codigo: 'martes10' }).descuento).toBe(7200);
    expect(normalizeCode(' ñandú ')).toBe('ñANDú');
  });

  it('domicilio gratis desde un monto, sin pedir valor', () => {
    const promo = row({ type: 'free_shipping', min: '70000' });
    expect(promo.discount).toEqual({ type: 'percentage', value: 100, applies_to: 'shipping' });
    expect(cart([promo])).toMatchObject({ envio: 0, envio_gratis: true, total: 72000 });
    expect(cart([row({ type: 'free_shipping', min: '80000' })]).envio).toBe(8000);
  });

  it('producto de regalo', () => {
    const promo = row({ type: 'free_product', productIds: ['papas'], min: '70000' });
    expect(cart([promo]).regalo).toMatchObject({ producto: 'papas', precio: 9000 });
  });

  it('pesos, monto mínimo y happy hour', () => {
    expect(cart([row({ type: 'fixed_amount', value: '5000' })]).descuento).toBe(5000);
    expect(cart([row({ type: 'threshold', value: '10', min: '70000' })]).descuento).toBe(7200);
    const happy = row({ type: 'happy_hour', value: '50', from: '18:00', to: '20:00' });
    expect(cart([happy]).descuento).toBe(36000);
    expect(cart([happy], { ahora: Date.parse('2026-12-29T20:00:00-05:00') }).descuento).toBe(0);
  });

  it('no deja guardar lo que el sitio no sabría aplicar', () => {
    expect(validateForm(form({}))).toContain('Elige al menos un producto');
    expect(validateForm(form({ type: 'free_product' }))).toContain('regala');
    expect(validateForm(form({ type: 'percentage', value: '150' }))).toContain('100');
    expect(validateForm(form({ type: 'promo_code', value: '10' }))).toContain('código');
    expect(validateForm(form({ type: 'threshold', value: '10' }))).toContain('monto');
    expect(validateForm(form({ type: 'combo' }))).toContain('Combo');
    expect(validateForm(form({ type: 'percentage', value: '10', appliesTo: 'categories' }))).toContain('categoría');
    expect(validateForm(form({ type: 'percentage', value: '10', from: '25:00' }))).toContain('no sabría aplicar');
  });

  it('no deja repetir un código', () => {
    const other = { ...row({ type: 'promo_code', code: 'HOLA', value: '10', name: 'Saludo' }), id: 'otra' };
    expect(validateForm(form({ type: 'promo_code', code: 'hola', value: '5' }), [other])).toContain('Saludo');
    expect(validateForm(form({ type: 'promo_code', code: 'hola', value: '5' }), [other], 'otra')).toBeNull();
  });
});

describe('fechas en hora de Colombia', () => {
  it('lo que se escribe se guarda con -05:00 y vuelve igual', () => {
    const stored = fromBogotaInput('2026-12-29T18:00')!;
    expect(stored).toBe('2026-12-29T18:00:00-05:00');
    expect(Date.parse(stored)).toBe(Date.parse('2026-12-29T23:00:00Z'));
    expect(toBogotaInput(stored)).toBe('2026-12-29T18:00');
  });

  it('una fecha guardada en hora universal se muestra en hora de Colombia', () => {
    expect(toBogotaInput('2026-12-29T23:00:00.000Z')).toBe('2026-12-29T18:00');
    expect(toBogotaInput('2026-12-29', true)).toBe('2026-12-29T23:59');
  });

  it('editar y guardar varias veces no mueve las fechas', () => {
    let promo: any = row({ type: 'percentage', value: '10', start: '2026-12-29T18:00', end: '2026-12-29T22:00' });
    for (let i = 0; i < 3; i++) promo = { id: 'p', ...buildRow(formFromPromotion(promo), catalog) };
    expect(promo.conditions.start_date).toBe('2026-12-29T18:00:00-05:00');
    expect(promo.conditions.end_date).toBe('2026-12-29T22:00:59-05:00');
    expect(cart([promo], { ahora: Date.parse('2026-12-29T17:59:00-05:00') }).descuento).toBe(0);
    expect(cart([promo], { ahora: Date.parse('2026-12-29T22:00:00-05:00') }).descuento).toBe(7200);
    expect(cart([promo], { ahora: Date.parse('2026-12-29T22:01:00-05:00') }).descuento).toBe(0);
  });
});

describe('filas antiguas', () => {
  it('se leen con sus nombres de antes y se guardan limpias', () => {
    const old = {
      id: 'vieja', name: 'Vieja', type: 'buy_x_get_y', status: 'active', priority: 3,
      conditions: { time_range: { start_time: '18:00', end_time: '22:00' }, usage_limit: 5, order_types: ['pedir_en_linea'] },
      discount: { buy_x_get_y_config: { buy_quantity: 1, get_quantity: 1, product_ids: ['chiqui'] } },
    };
    const saved = buildRow(formFromPromotion(old), catalog);
    expect(saved.conditions).toEqual({
      buy_quantity: 1, get_quantity: 1, max_uses_total: 5, order_types: ['domicilio'], hours_of_day: { start: '18:00', end: '22:00' },
    });
    expect(cart([{ ...saved, id: 'vieja', status: 'active' }]).descuento).toBe(36000);
  });
});

describe('textos para el gerente', () => {
  it('describe y da un ejemplo calculado, aunque hoy no sea el día', () => {
    const built = buildRow(form({ categoryIds: ['tacos'], days: [2], from: '18:00', to: '22:00' }), catalog);
    expect(describeRow(built, catalog)).toBe('2x1 en Tacos los martes de 6:00 p. m. a 10:00 p. m.');
    expect(exampleFor(built, catalog)).toEqual({ items: '2 × Porky + domicilio', before: 56000, after: 32000, gift: null });
  });
});

describe('promotionsForProduct', () => {
  const product = { id: 'chiqui', categoria_id: 'tacos' };
  const rows: any[] = [row({ categoryIds: ['tacos'], days: [2] })];

  it('solo cuando vale y para su categoría', () => {
    expect(promotionsForProduct(rows, product, martes)).toHaveLength(1);
    expect(promotionsForProduct(rows, product, martes)[0]!.config).toMatchObject({ buy_quantity: 2, get_quantity: 1 });
    expect(promotionsForProduct(rows, product, miercoles)).toHaveLength(0);
    expect(promotionsForProduct(rows, { id: 'papas', categoria_id: 'bebidas' }, martes)).toHaveLength(0);
  });
});

describe('applyPromotionsToOrder', () => {
  const order = (changes: Partial<Order> = {}): Order => ({
    id: 'o1', type: 'pedir_en_linea', couverts: 1, statut: 'en_cours', estado_cocina: 'non_envoye' as any,
    date_creation: martes, payment_status: 'unpaid', total: 36000, shipping_cost: 8000,
    items: [{ id: 'i1', produitRef: 'chiqui', nom_produit: 'Chiqui', prix_unitaire: 20000, quantite: 2, excluded_ingredients: [], commentaire: '', estado: 'en_attente' as any }],
    ...changes,
  });

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(martes);
    base.fail = false;
    base.codigo = null;
    base.publicas = [row({ categoryIds: ['tacos'], name: 'Martes' }), { ...row({ type: 'free_shipping' }), id: 'envio' }];
    base.products = catalog.products.map(p => ({ id: p.id, nom_produit: p.name, prix_vente: p.price, categoria_id: p.categoryId, estado: 'disponible' }));
  });
  afterEach(() => vi.useRealTimers());

  it('2x1 sobre el precio de carta (los extras se pagan) y domicilio aparte', async () => {
    const result = await applyPromotionsToOrder(order());
    expect(result).toMatchObject({ subtotal: 40000, total_discount: 18000, total: 22000 });
    expect(result.applied_promotions).toEqual([
      expect.objectContaining({ promotion_id: 'p', name: 'Martes', discount_amount: 18000 }),
      expect.objectContaining({ promotion_id: 'envio', type: 'FREE_SHIPPING', discount_amount: 8000 }),
    ]);
  });

  it('suma el código después del 2x1', async () => {
    base.codigo = { ...row({ type: 'promo_code', code: 'HOLA', value: '10' }), id: 'hola' };
    const result = await applyPromotionsToOrder(order({ promo_code: 'hola' }));
    expect(result).toMatchObject({ total_discount: 20200, total: 19800 });
    expect(result.applied_promotions![1]!.config).toEqual({ promo_code: 'HOLA' });
  });

  it('sin conexión devuelve el pedido como estaba', async () => {
    base.fail = true;
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const original = order();
    expect(await applyPromotionsToOrder(original)).toBe(original);
  });
});

import { supabase } from './supabaseClient';
import { calcula } from '../utils/promociones.js';
import { normalizeCode, type Catalog } from '../components/promotions/promotionForm';
import type { Promotion, PromotionStatus } from '../types/promotions';
import type { Order } from '../types';

const db: any = supabase;

export interface PromotionUsage {
  id: string;
  promotion_id: string;
  order_id: string;
  customer_phone?: string | null;
  discount_amount: number;
  applied_at: string;
  /** Número del pedido, si se pudo leer. */
  order_number?: number | null;
}

type PromotionInput = Omit<Promotion, 'id' | 'created_at' | 'updated_at' | 'usage_count'>;

const fail = (error: unknown, message: string): never => {
  console.error(message, error);
  throw new Error(message);
};

// Lectura y escritura del personal (tabla `promotions`).

export const fetchPromotions = async (): Promise<Promotion[]> => {
  const { data, error } = await db.from('promotions').select('*').order('priority', { ascending: false });
  if (error) fail(error, 'No se pudieron cargar las promociones.');
  return data || [];
};

export const fetchPromotionById = async (id: string): Promise<Promotion | null> => {
  const { data, error } = await db.from('promotions').select('*').eq('id', id).single();
  if (error) {
    console.error('Error fetching promotion:', error);
    return null;
  }
  return data;
};

export const createPromotion = async (promotion: PromotionInput): Promise<Promotion> => {
  const { data, error } = await db.from('promotions').insert([{ ...promotion, usage_count: 0 }]).select().single();
  if (error) fail(error, 'No se pudo crear la promoción.');
  return data;
};

export const updatePromotion = async (id: string, promotion: Partial<PromotionInput>): Promise<Promotion> => {
  const { data, error } = await db.from('promotions').update(promotion).eq('id', id).select().single();
  if (error) fail(error, 'No se pudo guardar la promoción.');
  return data;
};

export const updatePromotionStatus = (id: string, status: PromotionStatus): Promise<Promotion> =>
  updatePromotion(id, { status });

export const deletePromotion = async (id: string): Promise<void> => {
  const { error } = await db.from('promotions').delete().eq('id', id);
  if (error) fail(error, 'No se pudo eliminar la promoción.');
};

/** Productos y categorías para escoger a qué aplica una promoción. */
export const fetchPromotionCatalog = async (): Promise<Catalog> => {
  const [products, categories] = await Promise.all([
    db.from('products').select('id, nom_produit, prix_vente, categoria_id, estado').order('nom_produit'),
    db.from('categories').select('id, nom').order('nom'),
  ]);
  if (products.error || categories.error) fail(products.error ?? categories.error, 'No se pudo cargar la carta.');
  return {
    products: (products.data || [])
      .filter((p: any) => p.estado !== 'archive')
      .map((p: any) => ({
        id: p.id,
        name: p.nom_produit,
        price: Number(p.prix_vente) || 0,
        categoryId: p.categoria_id ?? null,
        available: p.estado === 'disponible' || !p.estado,
      })),
    categories: (categories.data || []).map((c: any) => ({ id: c.id, name: c.nom })),
  };
};

// Los usos los escribe la base (crear_pedido). Desde el navegador solo se leen.

export const fetchPromotionUsages = async (promotionId: string): Promise<PromotionUsage[]> => {
  const { data, error } = await db
    .from('promotion_usages')
    .select('*')
    .eq('promotion_id', promotionId)
    .order('applied_at', { ascending: false });
  if (error) fail(error, 'No se pudieron cargar los usos.');

  const usages: PromotionUsage[] = (data || []).map((u: any) => ({ ...u, discount_amount: Number(u.discount_amount) || 0 }));
  if (!usages.length) return usages;

  const { data: orders, error: ordersError } = await db
    .from('orders')
    .select('id, numero')
    .in('id', [...new Set(usages.map(u => u.order_id))]);
  if (ordersError) return usages;
  const numbers = new Map((orders || []).map((o: any) => [o.id, o.numero]));
  return usages.map(u => ({ ...u, order_number: (numbers.get(u.order_id) as number | null | undefined) ?? null }));
};

// Lo que puede ver cualquiera (funciones públicas de la base).

export const fetchActivePromotions = async (): Promise<Promotion[]> => {
  const { data, error } = await db.rpc('promociones_publicas', {});
  if (error) fail(error, 'No se pudieron cargar las promociones activas.');
  return data || [];
};

export interface CodeCheck {
  ok: boolean;
  aplica?: boolean;
  motivo?: string | null;
  falta?: number | null;
  mensaje: string;
  promocion?: Promotion;
}

export const validatePromoCode = async (
  code: string,
  phone: string | null = null,
  context: { entrega?: 'domicilio' | 'recoger'; neto?: number } = {},
): Promise<CodeCheck> => {
  const { data, error } = await db.rpc('validar_codigo', { codigo: normalizeCode(code), telefono: phone, contexto: context });
  if (error || !data) fail(error, 'No se pudo validar el código. Intenta de nuevo.');
  return data;
};

export const fetchPromotionByCode = async (code: string): Promise<Promotion | null> => {
  if (!normalizeCode(code)) return null;
  const check = await validatePromoCode(code);
  return check.ok ? check.promocion ?? null : null;
};

// Cuenta de un pedido, con la misma regla que la página y la base.

const DELIVERY: Record<string, string> = {
  pedir_en_linea: 'domicilio', delivery: 'domicilio', a_emporter: 'recoger', takeaway: 'recoger', sur_place: 'salon', dine_in: 'salon',
};

export const applyPromotionsToOrder = async (order: Order): Promise<Order> => {
  try {
    const promotions: any[] = [...(await fetchActivePromotions())];
    const code = normalizeCode(order.promo_code ?? '');
    if (code) {
      const found = await fetchPromotionByCode(code);
      if (found) promotions.push(found);
    }
    const catalog = await fetchPromotionCatalog();

    const lines = new Map<string, { producto: string; categoria: string | null; precio: number; cantidad: number; valor: number }>();
    for (const item of order.items) {
      const product = catalog.products.find(p => p.id === item.produitRef);
      const line = lines.get(item.produitRef) ?? {
        producto: item.produitRef,
        categoria: product?.categoryId ?? null,
        precio: product?.price || item.prix_unitaire,
        cantidad: 0,
        valor: 0,
      };
      line.cantidad += item.quantite;
      line.valor += item.prix_unitaire * item.quantite;
      lines.set(item.produitRef, line);
    }

    const result = calcula({
      ahora: Date.now(),
      entrega: (DELIVERY[order.type] ?? order.type) as 'domicilio' | 'recoger',
      domicilio: order.shipping_cost ?? 0,
      productos: [...lines.values()],
      formulas: 0,
      articulos: order.items.reduce((sum, item) => sum + item.quantite, 0),
      regalos: catalog.products.filter(p => p.available).map(p => ({ producto: p.id, nombre: p.name, precio: p.price })),
      promociones: promotions,
      codigo: code,
      cliente: null,
    });

    // El regalo no está en las líneas del pedido: la base lo agrega y lo cuenta en crear_pedido.
    const applied = result.aplicadas
      .filter(a => a.sobre !== 'regalo')
      .map(a => {
        const row = promotions.find(p => p.id === a.id);
        return {
          promotion_id: a.id,
          name: a.nombre,
          discount_amount: a.monto,
          type: a.sobre === 'envio' ? 'FREE_SHIPPING' : a.tipo,
          config: a.tipo === 'promo_code' ? { promo_code: code } : undefined,
          visuals: row?.visuals ?? null,
        };
      });

    return {
      ...order,
      subtotal: result.neto + result.descuento,
      total_discount: result.descuento,
      total: result.neto,
      applied_promotions: applied,
    };
  } catch (error) {
    console.error('Error applying promotions:', error);
    return order;
  }
};

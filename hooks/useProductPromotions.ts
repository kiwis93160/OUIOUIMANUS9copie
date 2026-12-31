import { useState, useEffect } from 'react';
import { Product } from '../types';
import type { Promotion } from '../types/promotions';
import { fetchActivePromotions } from '../services/promotionsApi';
import { anuncios } from '../utils/promociones.js';

/** `config` es la forma que leen PromotionBadge y ProductCardWithPromotion. */
export type ProductPromotion = Promotion & { config: Record<string, any> };

/** Las promociones automáticas que valen ahora para un producto o su categoría, por prioridad. */
export const promotionsForProduct = (
  rows: Promotion[],
  product: { id: string; categoria_id?: string | null },
  now: number = Date.now(),
): ProductPromotion[] =>
  anuncios(rows as any, now)
    .filter(a => a.ahora && (a.productos.includes(product.id) || (!!product.categoria_id && a.categorias.includes(product.categoria_id))))
    .map(a => {
      const row = rows.find(r => r.id === a.id) as any;
      return {
        ...row,
        config: {
          ...row.discount,
          discount_type: row.discount?.type ?? row.discount?.discount_type,
          discount_value: row.discount?.value ?? row.discount?.discount_value,
          // En un 2x1 la base guarda 100 % de descuento: lo que se muestra es la cantidad.
          ...(a.modo === 'lleva'
            ? { discount_type: undefined, buy_quantity: a.lleva, get_quantity: (a.lleva ?? 0) - (a.gratis ?? 0) }
            : {}),
          visuals: row.visuals ?? {},
        },
      };
    });

/**
 * Hook para las promociones de un producto
 */
const useProductPromotions = (product: Product | null) => {
  const [promotions, setPromotions] = useState<ProductPromotion[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<Error | null>(null);

  useEffect(() => {
    if (!product) {
      setPromotions([]);
      setLoading(false);
      return;
    }

    const load = async () => {
      try {
        setLoading(true);
        setError(null);
        setPromotions(promotionsForProduct(await fetchActivePromotions(), product));
      } catch (err) {
        console.error('[useProductPromotions]', err);
        setError(err instanceof Error ? err : new Error('No se pudieron cargar las promociones.'));
        setPromotions([]);
      } finally {
        setLoading(false);
      }
    };

    load();
  }, [product]);

  return { promotions, bestPromotion: promotions[0] ?? null, loading, error };
};

export default useProductPromotions;

import { useState, useEffect } from 'react';
import type { Promotion } from '../types/promotions';
import { fetchActivePromotions } from '../services/promotionsApi';
import { anuncios } from '../utils/promociones.js';

/**
 * Las promociones con anuncio que valen hoy, por prioridad.
 */
const useActiveBannerPromotions = () => {
  const [promotions, setPromotions] = useState<Promotion[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<Error | null>(null);

  useEffect(() => {
    const load = async () => {
      try {
        setLoading(true);
        const rows = await fetchActivePromotions();
        const today = anuncios(rows as any, Date.now()).filter(a => a.hoy).map(a => a.id);
        setPromotions(rows.filter(p => today.includes(p.id) && (p.visuals?.banner_text || p.visuals?.banner_image)));
      } catch (err) {
        setError(err instanceof Error ? err : new Error('No se pudieron cargar las promociones.'));
        setPromotions([]);
      } finally {
        setLoading(false);
      }
    };

    load();
  }, []);

  return { promotions, loading, error };
};

export default useActiveBannerPromotions;

import { useState } from 'react';
import { validatePromoCode } from '../services/promotionsApi';
import type { Promotion } from '../types/promotions';
import { normalizeCode } from '../components/promotions/promotionForm';

/**
 * Hook para el código promocional. La base decide si sirve.
 */
const usePromoCode = () => {
  const [promoCode, setPromoCode] = useState<string | null>(null);
  const [promoCodePromotion, setPromoCodePromotion] = useState<Promotion | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  /** true si el código es válido. El mensaje de la base queda en `error`. */
  const applyPromoCode = async (code: string): Promise<boolean> => {
    setLoading(true);
    setError(null);

    try {
      const check = await validatePromoCode(code);
      if (!check.ok || !check.promocion) {
        setError(check.mensaje);
        return false;
      }
      setPromoCode(normalizeCode(code));
      setPromoCodePromotion(check.promocion);
      return true;
    } catch (err) {
      setError('No se pudo validar el código. Intenta de nuevo.');
      console.error(err);
      return false;
    } finally {
      setLoading(false);
    }
  };

  const removePromoCode = () => {
    setPromoCode(null);
    setPromoCodePromotion(null);
    setError(null);
  };

  return { promoCode, promoCodePromotion, loading, error, applyPromoCode, removePromoCode };
};

export default usePromoCode;

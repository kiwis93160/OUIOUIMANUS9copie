import { describe, expect, it } from 'vitest';
import { resolveOrderTotals } from './orderTotals';

const plato = (prix_unitaire: number, quantite = 1) => ({ prix_unitaire, quantite });

describe('resolveOrderTotals', () => {
  it('suma los platos en sala aunque el subtotal guardado sea 0', () => {
    expect(resolveOrderTotals({ type: 'sur_place', items: [plato(40000), plato(5000, 2)], subtotal: 0, total: 0 }))
      .toEqual({ subtotal: 50000, total_discount: 0, total: 50000 });
  });

  it('descuenta una sola vez y nunca deja un total negativo', () => {
    expect(resolveOrderTotals({ type: 'sur_place', items: [plato(40000)], total_discount: 5000 }).total).toBe(35000);
    expect(resolveOrderTotals({ type: 'sur_place', items: [plato(4000)], total_discount: 5000 }))
      .toEqual({ subtotal: 4000, total_discount: 4000, total: 0 });
  });

  it('queda en 0 al quitar el último plato', () => {
    expect(resolveOrderTotals({ type: 'sur_place', items: [], previousItems: [plato(40000)], subtotal: 40000, total: 40000 }).total).toBe(0);
  });

  it('conserva el domicilio de un pedido en línea', () => {
    const base = { type: 'pedir_en_linea', subtotal: 48000, total_discount: 3000, total: 45000 };
    expect(resolveOrderTotals({ ...base, items: [plato(40000)] })).toEqual({ subtotal: 48000, total_discount: 3000, total: 45000 });
    expect(resolveOrderTotals({ ...base, items: [plato(40000, 2)], previousItems: [plato(40000)] }).subtotal).toBe(88000);
  });

  it('reconstruye un subtotal ausente a partir del total o de los platos', () => {
    expect(resolveOrderTotals({ type: 'a_emporter', items: [plato(40000)], subtotal: null, total: 48000 }).subtotal).toBe(48000);
    expect(resolveOrderTotals({ type: 'a_emporter', items: [plato(40000)] }).total).toBe(40000);
  });
});

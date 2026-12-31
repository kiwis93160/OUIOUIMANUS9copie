import { describe, it, expect } from 'vitest';
import type { OrderItem } from '../types';
import { planOrderItemChanges } from '../utils/orderMerge';
import { cocinaYaEmpezo } from '../utils/platoEmpezado';

const plato = (mas: Partial<OrderItem> = {}): OrderItem => ({
  id: 'a', produitRef: 'taco', nom_produit: 'Taco', prix_unitaire: 10, quantite: 1, excluded_ingredients: [],
  commentaire: '', selected_extras: [], estado: 'enviado', date_envoi: 100, ...mas,
} as OrderItem);

describe('la cocina ya empezó el plato', () => {
  const enCocina = { estado_cocina: 'recibido' as const, date_listo_cuisine: undefined };

  it('no, mientras nadie lo toca', () => {
    expect(cocinaYaEmpezo(plato(), enCocina)).toBe(false);
    expect(cocinaYaEmpezo(plato({ estado: 'en_attente' }), enCocina)).toBe(false);
  });

  it('sí, desde « Empezar » o « Listo »', () => {
    expect(cocinaYaEmpezo(plato({ preparacion: 'en_curso' }), enCocina)).toBe(true);
    expect(cocinaYaEmpezo(plato({ preparacion: 'hecho' }), enCocina)).toBe(true);
    expect(cocinaYaEmpezo(plato({ estado: 'listo' }), enCocina)).toBe(true);
  });

  it('un pedido listo cubre lo enviado antes, no lo enviado después', () => {
    const listo = { estado_cocina: 'listo' as const, date_listo_cuisine: 200 };
    expect(cocinaYaEmpezo(plato({ date_envoi: 100 }), listo)).toBe(true);
    expect(cocinaYaEmpezo(plato({ date_envoi: 300 }), listo)).toBe(false);
  });
});

describe('unidades de un plato enviado', () => {
  it('las de más salen en una línea nueva, sin empezar', () => {
    const antes = plato({ preparacion: 'en_curso' });
    const { resultado } = planOrderItemChanges([antes], [{ ...antes, quantite: 3 }], [antes], () => 'nueva');
    expect(resultado.map(i => [i.id, i.quantite, i.estado, i.preparacion])).toEqual([
      ['a', 1, 'enviado', 'en_curso'],
      ['nueva', 2, 'en_attente', undefined],
    ]);
  });

  it('las de menos se quitan de la misma línea', () => {
    const antes = plato({ quantite: 3 });
    const { cambios } = planOrderItemChanges([antes], [{ ...antes, quantite: 2 }], [antes], () => 'nueva');
    expect(cambios.map(c => [c.tipo, c.item.id, c.item.quantite])).toEqual([['cambiar', 'a', 2]]);
  });
});

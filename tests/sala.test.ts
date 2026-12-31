import { describe, it, expect } from 'vitest';
import type { Table } from '../types';
import { estadoMesa, resumirSala, textoClientes } from '../utils/sala';

const mesa = (statut: Table['statut'], couverts?: number): Table => ({ id: statut, nom: statut, capacite: 4, statut, couverts });

describe('estadoMesa', () => {
  it('distingue una mesa libre de una sentada sin pedir', () => {
    expect(estadoMesa({ commande_id: null })).toBe('libre');
    expect(estadoMesa({ commande_id: 'p1' })).toBe('libre');
    expect(estadoMesa({ commande_id: 'p1', statut: 'en_cuisine' }, 'no_enviado')).toBe('sin_pedir');
  });

  it('sigue el estado de la cocina', () => {
    expect(estadoMesa({ commande_id: 'p1' }, 'recibido')).toBe('en_cuisine');
    expect(estadoMesa({ commande_id: 'p1' }, 'listo')).toBe('para_entregar');
    expect(estadoMesa({ commande_id: 'p1' }, 'servido')).toBe('para_pagar');
  });
});

describe('resumirSala', () => {
  it('cuenta mesas ocupadas, clientes y estados', () => {
    const resumen = resumirSala([mesa('libre', 3), mesa('sin_pedir', 1), mesa('en_cuisine', 4), mesa('para_pagar', 4)]);
    expect(resumen).toEqual({ total: 4, ocupadas: 3, clientes: 9, sinPedir: 1, enCocina: 1, paraEntregar: 0, paraPagar: 1 });
  });

  it('escribe el singular y el plural', () => {
    expect([textoClientes(1), textoClientes(4)]).toEqual(['1 cliente', '4 clientes']);
  });
});

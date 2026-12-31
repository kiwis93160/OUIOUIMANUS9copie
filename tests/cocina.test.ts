import { describe, it, expect, vi } from 'vitest';
import type { FilaAnulado, FilaPedido, FilaPlato, Preparacion } from '../components/cocina/tipos';

const base = vi.hoisted(() => ({ escrituras: [] as { tabla: string; datos: any }[] }));

vi.mock('../services/supabaseClient', () => ({
  supabase: {
    from: (tabla: string) => {
      const q: any = {
        select: () => q,
        eq: () => q,
        in: () => q,
        limit: () => q,
        update: (datos: any) => {
          base.escrituras.push({ tabla, datos });
          return q;
        },
        then: (resolver: (v: unknown) => unknown) =>
          Promise.resolve({
            data: [{ id: 'p1', estado_cocina: 'listo', table_id: null, order_items: [] }],
            error: null,
          }).then(resolver),
      };
      return q;
    },
  },
}));

import {
  anotar, aplicarSinGuardar, avisosAnulados, contarPorPreparar, enviarSinGuardar, lineasVisibles, podar, quitarGuardados,
  soloPresentes, ticketsPendientes, type Contexto, type SinGuardar,
} from '../components/cocina/logica';
import { cocinaApi } from '../services/cocinaApi';

const ctx: Contexto = { ingredientes: {}, estaciones: {}, memoria: {} };

const plato = (id: string, preparacion: Preparacion | null = null, nombre = 'Taco'): FilaPlato => ({
  id, produit_id: nombre, nom_produit: nombre, quantite: 1, excluded_ingredients: null,
  commentaire: null, estado: 'enviado', date_envoi: '2026-01-01T12:00:00Z', preparacion,
});

const pedido = (platos: FilaPlato[]): FilaPedido => ({
  id: 'p1', numero: 1, type: 'sur_place', table_id: 't1', table_nom: 'Mesa 4', estado_cocina: 'recibido',
  date_creation: '2026-01-01T12:00:00Z', date_envoi_cuisine: '2026-01-01T12:00:00Z',
  date_listo_cuisine: null, client_nom: null, order_items: platos,
});

const ticket = (platos: FilaPlato[]) => ticketsPendientes([pedido(platos)], ctx)[0]!;

describe('avance de una línea y de un ticket', () => {
  it('agrupa platos iguales y guarda sus id', () => {
    const t = ticket([plato('a'), plato('b')]);
    expect(t.lineas).toHaveLength(1);
    expect(t.lineas[0]).toMatchObject({ cantidad: 2, platoIds: ['a', 'b'], preparacion: null });
    expect(t.empezado).toBe(false);
  });

  it('hecha solo si todos sus platos lo están', () => {
    expect(ticket([plato('a', 'hecho'), plato('b', 'hecho')]).lineas[0]!.preparacion).toBe('hecho');
    expect(ticket([plato('a', 'hecho'), plato('b')]).lineas[0]!.preparacion).toBe('en_curso');
    expect(ticket([plato('a', 'en_curso'), plato('b')]).lineas[0]!.preparacion).toBe('en_curso');
  });

  it('el ticket está empezado desde el primer plato tocado', () => {
    expect(ticket([plato('a'), plato('b', 'en_curso', 'Burger')]).empezado).toBe(true);
  });

  it('contarPorPreparar no cuenta las líneas hechas', () => {
    const t = ticket([plato('a', 'hecho'), plato('b', 'en_curso', 'Burger'), plato('c', null, 'Papas')]);
    expect(contarPorPreparar([t], 'Todo')).toEqual([['Burger', 1], ['Papas', 1]]);
  });
});

describe('cambios sin guardar', () => {
  it('lo local gana sobre lo leído', () => {
    const sinGuardar = anotar({}, ['a'], 'hecho', 1000);
    const [visto] = aplicarSinGuardar([pedido([plato('a'), plato('b', 'en_curso')])], sinGuardar);
    expect(visto!.order_items!.map(p => p.preparacion)).toEqual(['hecho', 'en_curso']);
  });

  it('al guardar no se quita un cambio más nuevo', () => {
    const enviado = anotar({}, ['a', 'b'], 'hecho', 1000);
    const ahora = anotar(enviado, ['b'], 'en_curso', 2000);
    expect(Object.keys(quitarGuardados(ahora, enviado))).toEqual(['b']);
  });

  it('se podan después de un día', () => {
    const viejo = anotar({}, ['a'], 'hecho', 0);
    const nuevo = anotar(viejo, ['b'], 'hecho', 86_400_000);
    expect(Object.keys(podar(nuevo, 86_400_001, c => c.cuando))).toEqual(['b']);
  });

  it('si la base falla se conserva y se envía después', async () => {
    let cola: SinGuardar = anotar(anotar({}, ['a'], 'hecho', 1), ['b'], 'en_curso', 2);
    let caida = true;
    const escribir = vi.fn(async () => {
      if (caida) throw new Error('sin red');
    });
    const enviar = () => enviarSinGuardar(() => cola, escribir, lote => { cola = quitarGuardados(cola, lote); });
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    await enviar();
    expect(Object.keys(cola)).toEqual(['a', 'b']);
    expect(escribir).toHaveBeenCalledTimes(2);
    caida = false;
    await enviar();
    expect(cola).toEqual({});
    expect(escribir).toHaveBeenCalledWith(['a'], 'hecho');
    expect(escribir).toHaveBeenCalledWith(['b'], 'en_curso');
  });

  it('un cambio hecho durante el envío sale después, en orden', async () => {
    let cola: SinGuardar = anotar({}, ['a'], 'hecho', 1);
    const valores: string[] = [];
    await enviarSinGuardar(
      () => cola,
      async (_ids, valor) => {
        valores.push(valor);
        if (valores.length === 1) cola = anotar(cola, ['a'], 'en_curso', 2);
      },
      lote => { cola = quitarGuardados(cola, lote); },
    );
    expect(valores).toEqual(['hecho', 'en_curso']);
    expect(cola).toEqual({});
  });
});

describe('un plato retirado ya no se sigue guardando', () => {
  it('sale de la cola cuando ya no está en la lectura', () => {
    const cola = anotar({}, ['a', 'retirado'], 'hecho', 1);
    expect(Object.keys(soloPresentes(cola, [pedido([plato('a')])]))).toEqual(['a']);
  });

  it('sale de la cola un plato anulado que sigue en la lectura', () => {
    const cola = anotar({}, ['a', 'b'], 'hecho', 1);
    expect(Object.keys(soloPresentes(cola, [pedido([plato('a'), { ...plato('b'), estado: 'annule' }])]))).toEqual(['a']);
  });

  it('sin nada que quitar devuelve la misma cola', () => {
    const cola = anotar({}, ['a'], 'hecho', 1);
    expect(soloPresentes(cola, [pedido([plato('a')])])).toBe(cola);
  });
});

describe('platos anulados', () => {
  const anulado = (id: number, mas: Partial<FilaAnulado> = {}): FilaAnulado => ({
    id, order_id: 'p1', numero: 12, mesa: 'Mesa 4', nom_produit: 'TACO', cantidad: 1, empezado: true,
    plato: { ...plato('x', 'en_curso', 'TACO'), quantite: 3, excluded_ingredients: ['cebolla'], commentaire: 'sin picante' },
    anulado_en: '2026-01-01T12:05:00Z', ...mas,
  });

  it('un aviso por pedido, con la mesa, la cantidad quitada y los cambios del plato', () => {
    const avisos = avisosAnulados([anulado(1), anulado(2, { nom_produit: 'PAPAS', plato: null }), anulado(3, { order_id: 'p2', mesa: 'Mesa 9' })], {}, ctx);
    expect(avisos.map(a => [a.numero, a.destino, a.lineas.length])).toEqual([['4', 'Mesa 4', 2], ['9', 'Mesa 9', 1]]);
    expect(avisos[0]!.lineas[0]).toMatchObject({ cantidad: 1, nombre: 'Taco', sin: ['cebolla'], nota: 'sin picante', platoIds: ['1'] });
    expect(avisos[0]!.lineas[1]).toMatchObject({ cantidad: 1, nombre: 'Papas', estacion: 'Freidora' });
  });

  it('el reloj cuenta desde el último plato quitado', () => {
    const [aviso] = avisosAnulados([anulado(2, { anulado_en: '2026-01-01T12:09:00Z' }), anulado(1)], {}, ctx);
    expect(aviso!.desde).toBe(Date.parse('2026-01-01T12:09:00Z'));
  });

  it('lo ya visto no vuelve a salir; otro plato del mismo pedido sí', () => {
    expect(avisosAnulados([anulado(1)], { 1: 5 }, ctx)).toEqual([]);
    expect(avisosAnulados([anulado(1), anulado(2)], { 1: 5 }, ctx)[0]!.lineas.map(l => l.platoIds)).toEqual([['2']]);
  });

  describe('la base no alcanzó a saber que ya lo habían empezado', () => {
    const sinSaber = (mas: Partial<FilaAnulado> = {}) => anulado(1, { empezado: false, cantidad: 3, plato: { ...plato('x', null, 'TACO'), quantite: 3 }, ...mas });
    const quitado = Date.parse('2026-01-01T12:05:00Z');

    it('nadie lo había tocado: sin aviso', () => expect(avisosAnulados([sinSaber()], {}, ctx)).toEqual([]));

    it('la cocina ya lo había tocado en esta pantalla: aviso', () => {
      expect(avisosAnulados([sinSaber()], {}, ctx, { x: quitado + 3000 })).toHaveLength(1);
      expect(avisosAnulados([sinSaber()], {}, ctx, { otro: quitado })).toEqual([]);
    });

    it('un plato que ya había salido no avisa', () => {
      expect(avisosAnulados([sinSaber({ plato: { ...plato('x'), estado: 'listo', quantite: 3 } })], {}, ctx, { x: quitado })).toEqual([]);
    });

    it('bajaron la cantidad mucho antes de empezarlo: sin aviso', () => {
      expect(avisosAnulados([sinSaber({ cantidad: 1 })], {}, ctx, { x: quitado + 60_000 })).toEqual([]);
      expect(avisosAnulados([sinSaber({ cantidad: 1 })], {}, ctx, { x: quitado - 1000 })).toHaveLength(1);
    });
  });

  it('el domicilio no es un plato', () => {
    expect(avisosAnulados([anulado(1, { nom_produit: 'Domicilio', plato: null })], {}, ctx)).toEqual([]);
  });

  it('sin mesa muestra el número del pedido', () => {
    expect(avisosAnulados([anulado(1, { mesa: null })], {}, ctx)[0]).toMatchObject({ numero: '12', destino: 'Pedido 12' });
  });

  it('cada estación ve lo suyo', () => {
    const [aviso] = avisosAnulados([anulado(1), anulado(2, { nom_produit: 'PAPAS', plato: null })], {}, ctx);
    expect(lineasVisibles(aviso!, 'Freidora').map(l => l.nombre)).toEqual(['Papas']);
  });
});

describe('volver a cocina', () => {
  const t = () => ticket([plato('a')]);

  it('Volver a cocina borra el avance', async () => {
    base.escrituras.length = 0;
    await cocinaApi.devolver(t(), null, true);
    expect(base.escrituras[0]).toEqual({ tabla: 'order_items', datos: { estado: 'enviado', preparacion: null } });
  });

  it('Deshacer lo conserva', async () => {
    base.escrituras.length = 0;
    await cocinaApi.devolver(t(), null, false);
    expect(base.escrituras[0]).toEqual({ tabla: 'order_items', datos: { estado: 'enviado' } });
  });
});

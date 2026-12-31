/**
 * Existencias de ingredientes.
 *
 * Regla: se descuentan cuando el plato se guarda en el pedido, y se devuelven una sola vez si el plato
 * se retira o el pedido se cancela, salvo que la cocina ya lo haya preparado.
 *
 * Cada movimiento se anota en la tableta antes de escribir el plato. Si algo falla (red, recarga de la
 * página), el movimiento sigue anotado y se termina después, sin repetir lo que ya se hizo.
 */
import { supabase } from './supabaseClient';
import type { Ingredient, OrderItem, SelectedProductExtraOption } from '../types';
import { convertUsageQuantityToStockUnit } from '../utils/ingredientUnits';

type Cantidades = Record<string, number>;

export type NuevoMovimiento = {
  tipo: 'tomar' | 'devolver';
  pedidoId: string;
  plato: OrderItem;
  /** Plato de la pantalla que originó el cambio (distinto si las unidades nuevas van en otra línea). */
  origenId: string;
  /** Cantidad del plato antes y después de la escritura (0: el plato no existe). */
  de: number;
  a: number;
  /** false: el plato ya estaba preparado y no se devuelve nada. */
  conExistencias?: boolean;
};

type Movimiento = {
  id: string;
  tipo: 'tomar' | 'devolver';
  pedidoId: string;
  platoId: string;
  origenId: string;
  plato: Pick<OrderItem, 'produitRef' | 'excluded_ingredients' | 'selected_extras'>;
  de: number;
  a: number;
  conExistencias: boolean;
  /** true: la escritura del plato quedó guardada en la base. */
  confirmado: boolean;
  creado: number;
  /** Lo que falta mover por ingrediente, en la unidad de las existencias. */
  porHacer?: Cantidades;
};

/** Escritura de existencias enviada cuyo resultado todavía no se conoce. */
type Intento = { de: number; a: number; partes: Array<{ id: string; efectivo: number }> };
type Diario = { movimientos: Movimiento[]; intentos: Record<string, Intento>; tocado: number };
type Tomado = { unidades: number; cantidades: Cantidades; fecha: number };

type FilaReceta = { product_id: string; ingredient_id: string; qte_utilisee: number };
type FilaIngrediente = { id: string; unite: Ingredient['unite']; stock_actuel: number | string | null };

const PREFIJO = 'ouioui_existencias_';
const CLAVE_TOMADO = 'ouioui_tomado';
const INACTIVO_MS = 120_000;
const CADUCA_MS = 3 * 24 * 3_600_000;
const MAX_TOMADO = 400;
const MARGEN = 0.000001;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** randomUUID no existe en http://192.168.x.x: se arma con getRandomValues. */
export const nuevoUuid = (): string => {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  const bytes = new Uint8Array(16);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    bytes.forEach((_, index) => { bytes[index] = Math.floor(Math.random() * 256); });
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
};

const redondear = (valor: number): number => Math.round(valor * 1_000_000) / 1_000_000;
const iguales = (a: number, b: number): boolean => Math.abs(a - b) <= MARGEN;

const almacen = (): Storage | null => {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
};

const leerJson = <T>(clave: string): T | null => {
  try {
    const texto = almacen()?.getItem(clave);
    return texto ? (JSON.parse(texto) as T) : null;
  } catch {
    return null;
  }
};

const guardarJson = (clave: string, valor: unknown): boolean => {
  try {
    const destino = almacen();
    if (!destino) return false;
    destino.setItem(clave, JSON.stringify(valor));
    return true;
  } catch {
    return false;
  }
};

const claveDiario = `${PREFIJO}${nuevoUuid()}`;
let diario: Diario = { movimientos: [], intentos: {}, tocado: Date.now() };
let guardadoEnDisco = false;
let tomadoEnMemoria: Record<string, Tomado> = {};
/** Movimientos cuya escritura está en camino en esta página: nadie más decide por ellos. */
const enCurso = new Set<string>();

/** Si otra pestaña adoptó este diario (página dormida mucho tiempo), aquí ya no queda nada que hacer. */
const cargar = (): Diario => {
  if (guardadoEnDisco && almacen() && !almacen()!.getItem(claveDiario)) {
    diario = { movimientos: diario.movimientos.filter(m => enCurso.has(m.id)), intentos: {}, tocado: Date.now() };
    guardadoEnDisco = false;
  }
  return diario;
};

const guardar = (): void => {
  diario.tocado = Date.now();
  if (diario.movimientos.length === 0 && Object.keys(diario.intentos).length === 0) {
    almacen()?.removeItem(claveDiario);
    guardadoEnDisco = false;
    return;
  }
  guardadoEnDisco = guardarJson(claveDiario, diario);
};

const leerTomado = (): Record<string, Tomado> => leerJson<Record<string, Tomado>>(CLAVE_TOMADO) ?? tomadoEnMemoria;

const guardarTomado = (tomado: Record<string, Tomado>): void => {
  const entradas = Object.entries(tomado).filter(([, valor]) => valor.unidades > 0);
  entradas.sort((a, b) => b[1].fecha - a[1].fecha);
  tomadoEnMemoria = Object.fromEntries(entradas.slice(0, MAX_TOMADO));
  guardarJson(CLAVE_TOMADO, tomadoEnMemoria);
};

/** Anota los movimientos antes de escribir los platos. */
export const anotarMovimientos = (nuevos: NuevoMovimiento[]): string[] => {
  const actual = cargar();
  const ids = nuevos.map(nuevo => {
    const id = nuevoUuid();
    actual.movimientos.push({
      id,
      tipo: nuevo.tipo,
      pedidoId: nuevo.pedidoId,
      platoId: nuevo.plato.id,
      origenId: nuevo.origenId,
      plato: {
        produitRef: nuevo.plato.produitRef,
        excluded_ingredients: nuevo.plato.excluded_ingredients ?? [],
        selected_extras: nuevo.plato.selected_extras,
      },
      de: nuevo.de,
      a: nuevo.a,
      conExistencias: nuevo.conExistencias !== false,
      confirmado: false,
      creado: Date.now(),
    });
    enCurso.add(id);
    return id;
  });
  if (ids.length > 0) guardar();
  return ids;
};

export const confirmarMovimientos = (ids: string[]): void => {
  if (ids.length === 0) return;
  const actual = cargar();
  ids.forEach(id => enCurso.delete(id));
  actual.movimientos = actual.movimientos.filter(m => !ids.includes(m.id) || m.conExistencias);
  actual.movimientos.forEach(m => { if (ids.includes(m.id)) m.confirmado = true; });
  guardar();
};

export const descartarMovimientos = (ids: string[]): void => {
  if (ids.length === 0) return;
  const actual = cargar();
  ids.forEach(id => enCurso.delete(id));
  actual.movimientos = actual.movimientos.filter(m => !ids.includes(m.id));
  guardar();
};

/** No se pudo saber si la escritura quedó guardada: se decide en la próxima lectura del pedido. */
export const dejarEnDuda = (ids: string[]): void => ids.forEach(id => enCurso.delete(id));

/** Con los platos recién leídos, decide qué movimientos en duda sí quedaron guardados. */
export const resolverMovimientos = (
  corresponde: (movimiento: { pedidoId: string; platoId: string }) => boolean,
  platos: Array<{ id: string; quantite: number }>,
): Array<{ origenId: string; de: number; a: number }> => {
  const actual = cargar();
  const enDuda = actual.movimientos.filter(m => !m.confirmado && !enCurso.has(m.id) && corresponde(m));
  if (enDuda.length === 0) return [];

  const cantidades = new Map(platos.map(plato => [plato.id, plato.quantite]));
  const hechos = enDuda.filter(m => {
    const cantidad = cantidades.get(m.platoId) ?? 0;
    return m.tipo === 'tomar' ? cantidad >= m.a : cantidad <= m.a;
  });
  confirmarMovimientos(hechos.map(m => m.id));
  descartarMovimientos(enDuda.filter(m => !hechos.includes(m)).map(m => m.id));
  return hechos.map(({ origenId, de, a }) => ({ origenId, de, a }));
};

const usoDeExtra = (extra: SelectedProductExtraOption, receta: FilaReceta[]): number => {
  const explicito = Number(extra.ingredient_usage);
  if (Number.isFinite(explicito) && explicito > 0) return explicito;
  const enReceta = Number(receta.find(fila => fila.ingredient_id === extra.ingredient_id)?.qte_utilisee);
  return Number.isFinite(enReceta) && enReceta > 0 ? enReceta : 1;
};

/** Consumo de una unidad del plato, por ingrediente y en la unidad de la receta. */
const consumoPorUnidad = (plato: Movimiento['plato'], receta: FilaReceta[] | undefined): Cantidades => {
  if (!receta) return {};
  const consumo: Cantidades = {};
  const sumar = (id: string, cantidad: number) => {
    if (Number.isFinite(cantidad) && cantidad > 0) consumo[id] = (consumo[id] ?? 0) + cantidad;
  };
  const quitados = new Set(plato.excluded_ingredients ?? []);
  receta.filter(fila => !quitados.has(fila.ingredient_id)).forEach(fila => sumar(fila.ingredient_id, Number(fila.qte_utilisee)));
  (plato.selected_extras ?? []).forEach(extra => {
    if (extra.ingredient_id) sumar(extra.ingredient_id, usoDeExtra(extra, receta));
  });
  return consumo;
};

const leer = async <T>(consulta: PromiseLike<{ data: unknown; error: { message: string } | null }>): Promise<T> => {
  const { data, error } = await consulta;
  if (error) throw new Error(error.message);
  return (data ?? []) as T;
};

const leerIngredientes = (ids: string[]): Promise<FilaIngrediente[]> =>
  leer<FilaIngrediente[]>(supabase.from('ingredients').select('id, unite, stock_actuel').in('id', ids));

/** Calcula una sola vez cuánto mueve cada movimiento por ingrediente. */
const calcular = async (movimientos: Movimiento[]): Promise<void> => {
  const pendientes = movimientos.filter(m => !m.porHacer);
  if (pendientes.length === 0) return;

  const productos = Array.from(new Set(pendientes.map(m => m.plato.produitRef).filter(ref => ref && UUID.test(ref))));
  const recetas = new Map<string, FilaReceta[]>();
  if (productos.length > 0) {
    const filas = await leer<FilaReceta[]>(
      supabase.from('product_recipes').select('product_id, ingredient_id, qte_utilisee').in('product_id', productos),
    );
    filas.forEach(fila => recetas.set(fila.product_id, [...(recetas.get(fila.product_id) ?? []), fila]));
  }

  const consumos = pendientes.map(m => consumoPorUnidad(m.plato, recetas.get(m.plato.produitRef)));
  const ids = Array.from(new Set(consumos.flatMap(consumo => Object.keys(consumo))));
  const unidades = new Map((ids.length > 0 ? await leerIngredientes(ids) : []).map(fila => [fila.id, fila.unite]));

  const tomado = leerTomado();
  pendientes.forEach((m, indice) => {
    const cantidad = Math.abs(m.a - m.de);
    const segunReceta: Cantidades = {};
    Object.entries(consumos[indice]).forEach(([id, consumo]) => {
      const unidad = unidades.get(id);
      if (unidad) segunReceta[id] = convertUsageQuantityToStockUnit(unidad, consumo * cantidad);
    });

    const previo = tomado[m.platoId];
    if (m.tipo === 'tomar') {
      m.porHacer = segunReceta;
      tomado[m.platoId] = {
        unidades: (previo?.unidades ?? 0) + cantidad,
        cantidades: previo?.cantidades ?? {},
        fecha: Date.now(),
      };
      return;
    }

    // Esta tableta tomó el plato: devuelve la parte exacta de lo que tomó, aunque la receta haya cambiado
    // o no hubiera suficiente. Lo que tomó otra tableta se calcula con la receta.
    if (!previo) {
      m.porHacer = segunReceta;
      return;
    }
    const propias = Math.min(cantidad, previo.unidades);
    const porHacer: Cantidades = {};
    Object.entries(previo.cantidades).forEach(([id, total]) => {
      porHacer[id] = (total * propias) / previo.unidades;
      previo.cantidades[id] = total - porHacer[id];
    });
    if (cantidad > propias) {
      Object.entries(segunReceta).forEach(([id, total]) => {
        porHacer[id] = (porHacer[id] ?? 0) + (total * (cantidad - propias)) / cantidad;
      });
    }
    previo.unidades -= propias;
    m.porHacer = porHacer;
  });
  guardarTomado(tomado);
  guardar();
};

const cerrarIntento = (ingredienteId: string): void => {
  const intento = diario.intentos[ingredienteId];
  if (!intento) return;
  const tomado = leerTomado();
  intento.partes.forEach(({ id, efectivo }) => {
    const movimiento = diario.movimientos.find(m => m.id === id);
    if (!movimiento?.porHacer) return;
    delete movimiento.porHacer[ingredienteId];
    const registro = tomado[movimiento.platoId];
    if (movimiento.tipo === 'tomar' && registro) {
      registro.cantidades[ingredienteId] = (registro.cantidades[ingredienteId] ?? 0) + efectivo;
    }
  });
  delete diario.intentos[ingredienteId];
  guardarTomado(tomado);
  guardar();
};

/** Mueve un ingrediente solo si nadie lo cambió desde la lectura; si alguien lo cambió, vuelve a leer. */
const ajustar = async (ingredienteId: string, movimientos: Movimiento[], lectura?: number): Promise<void> => {
  let actual = lectura;
  let errores = 0;
  for (let vuelta = 0; vuelta < 12; vuelta += 1) {
    if (actual === undefined) {
      const [fila] = await leerIngredientes([ingredienteId]);
      if (!fila) {
        movimientos.forEach(m => { delete m.porHacer?.[ingredienteId]; });
        delete diario.intentos[ingredienteId];
        guardar();
        return;
      }
      actual = Number(fila.stock_actuel) || 0;
    }

    const anterior = diario.intentos[ingredienteId];
    if (anterior) {
      // Se envió una escritura sin respuesta: el valor actual dice si llegó.
      if (iguales(actual, anterior.de)) {
        delete diario.intentos[ingredienteId];
      } else {
        cerrarIntento(ingredienteId);
      }
    }

    const partes: Intento['partes'] = [];
    let valor = actual;
    movimientos.forEach(m => {
      const cantidad = m.porHacer?.[ingredienteId];
      if (cantidad === undefined) return;
      const siguiente = m.tipo === 'tomar' ? Math.max(valor - cantidad, 0) : valor + cantidad;
      partes.push({ id: m.id, efectivo: Math.abs(siguiente - valor) });
      valor = siguiente;
    });
    if (partes.length === 0) return;

    const nuevo = redondear(valor);
    diario.intentos[ingredienteId] = { de: actual, a: nuevo, partes };
    if (iguales(nuevo, actual)) {
      cerrarIntento(ingredienteId);
      return;
    }
    guardar();

    const { data, error } = await supabase
      .from('ingredients')
      .update({ stock_actuel: nuevo })
      .eq('id', ingredienteId)
      .gte('stock_actuel', actual - MARGEN / 2)
      .lte('stock_actuel', actual + MARGEN / 2)
      .select('id');

    if (!error && (data ?? []).length > 0) {
      cerrarIntento(ingredienteId);
      return;
    }
    if (error) {
      errores += 1;
      if (errores >= 3) throw new Error(error.message);
    } else {
      delete diario.intentos[ingredienteId];
    }
    actual = undefined;
    if (vuelta > 0) await new Promise(resolver => setTimeout(resolver, 20 + Math.random() * 60 * vuelta));
  }
  throw new Error('otra tableta cambia este ingrediente sin parar, o la base no deja modificarlo');
};

const pasada = async (tipo: Movimiento['tipo']): Promise<void> => {
  const actual = cargar();
  const tomasPendientes = new Set(actual.movimientos.filter(m => m.tipo === 'tomar').map(m => m.platoId));
  const listos = actual.movimientos.filter(
    // Una devolución espera a que termine el descuento del mismo plato: así devuelve lo que de verdad se tomó.
    m => m.confirmado && m.tipo === tipo && (tipo === 'tomar' || !tomasPendientes.has(m.platoId)),
  );
  if (listos.length === 0) return;

  await calcular(listos);
  const ids = Array.from(new Set(listos.flatMap(m => Object.keys(m.porHacer ?? {}))));
  const lecturas = new Map((ids.length > 0 ? await leerIngredientes(ids) : []).map(f => [f.id, Number(f.stock_actuel) || 0]));
  const resultados = await Promise.allSettled(ids.map(id => ajustar(id, listos, lecturas.get(id))));

  diario.movimientos = diario.movimientos.filter(m => !(m.porHacer && Object.keys(m.porHacer).length === 0));
  guardar();
  const fallo = resultados.find((r): r is PromiseRejectedResult => r.status === 'rejected');
  if (fallo) throw fallo.reason;
};

let cola: Promise<void> = Promise.resolve();

/** Termina los movimientos confirmados. Nunca bloquea el servicio: lo que falle queda anotado para después. */
export const procesarExistencias = (): Promise<void> => {
  cola = cola.then(async () => {
    for (const tipo of ['tomar', 'devolver'] as const) {
      try {
        await pasada(tipo);
      } catch (error) {
        console.error('Existencias pendientes: se terminarán más tarde', error);
      }
    }
  });
  return cola;
};

/** Recoge lo que dejó anotado una página cerrada a mitad de camino. */
const adoptarDiariosAbandonados = (): void => {
  const origen = almacen();
  if (!origen) return;
  const claves = Array.from({ length: origen.length }, (_, indice) => origen.key(indice)).filter(
    (clave): clave is string => !!clave && clave.startsWith(PREFIJO) && clave !== claveDiario,
  );
  const actual = cargar();
  for (const clave of claves) {
    const ajeno = leerJson<Diario>(clave);
    if (ajeno && Date.now() - ajeno.tocado < INACTIVO_MS) continue;
    // Dos escrituras sin respuesta del mismo ingrediente no se pueden mezclar: se toma en la siguiente vuelta.
    if (ajeno && Object.keys(ajeno.intentos).some(id => actual.intentos[id])) continue;
    origen.removeItem(clave);
    if (!ajeno) continue;
    actual.movimientos.push(...ajeno.movimientos.filter(m => Date.now() - m.creado < CADUCA_MS));
    Object.assign(actual.intentos, ajeno.intentos);
    guardar();
  }
};

/** Termina lo pendiente de esta tableta, incluso de antes de recargar la página. Se puede llamar cuantas veces se quiera. */
export const reanudarExistencias = async (): Promise<void> => {
  try {
    adoptarDiariosAbandonados();
    const enDuda = cargar().movimientos.filter(m => !m.confirmado && !enCurso.has(m.id));
    if (enDuda.length > 0) {
      const ids = new Set(enDuda.map(m => m.platoId));
      const platos = await leer<Array<{ id: string; quantite: number }>>(
        supabase.from('order_items').select('id, quantite').in('id', Array.from(ids)),
      );
      resolverMovimientos(m => ids.has(m.platoId), platos);
    }
  } catch (error) {
    console.error('No se pudieron revisar las existencias pendientes', error);
  }
  if (cargar().movimientos.length > 0) await procesarExistencias();
};

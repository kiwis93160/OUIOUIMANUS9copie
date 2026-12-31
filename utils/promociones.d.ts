/** Módulo puro de promociones. Las reglas de suma están al comienzo de promociones.js. */
export type Entrega = 'domicilio' | 'recoger';
export type TipoPromocion = 'percentage' | 'fixed_amount' | 'threshold' | 'happy_hour' | 'promo_code' | 'buy_x_get_y' | 'free_shipping' | 'free_product';
/** Hora como milisegundos, Date o texto ISO con zona. */
export type Instante = number | string | Date;

/** Una fila de la tabla `promotions` (o de `promociones_publicas()`). */
export interface FilaPromocion {
  id: string; name: string; type: string; status: string; priority?: number | null;
  conditions?: unknown; discount?: unknown; visuals?: unknown; usage_count?: number | null;
}

export interface Ficha {
  id: string; nombre: string; tipo: TipoPromocion; prioridad: number; codigo: string | null;
  modo: 'porcentaje' | 'fijo' | 'lleva' | 'regalo';
  /** Pesos, o centésimas de porcentaje (12,5 % = 1250). */
  valor: number;
  aplica: 'total' | 'productos' | 'categorias' | 'envio' | 'regalo';
  productos: string[]; categorias: string[]; pide_productos: string[]; pide_categorias: string[];
  tope: number | null; min: number | null; max: number | null; min_n: number | null; max_n: number | null;
  entregas: string[]; dias: number[]; de: number | null; a: number | null; inicio: number | null; fin: number | null;
  limite: number | null; limite_cliente: number | null; primera: boolean; lleva: number | null; gratis: number | null; usos: number;
}

/** Lo que se sabe del cliente. null = desconocido: no se bloquea, la base decide con el celular. */
export interface ClientePromos { usos?: Record<string, number>; anteriores?: number }

export interface ContextoPromos {
  ahora: Instante;
  entrega: Entrega;
  /** Tarifa normal del domicilio. */
  domicilio: number;
  /** Platos sueltos, una entrada por producto. `precio` = carta, sin extras; `valor` = todo lo que suman, con extras. */
  productos: { producto: string; categoria: string | null; precio: number; cantidad: number; valor: number }[];
  /** Total de las fórmulas (combo, Dúo, parche), ya con su precio. */
  formulas: number;
  /** Número de artículos del carrito, como lo ve el cliente. */
  articulos: number;
  /** Productos que se pueden regalar y están disponibles. */
  regalos: { producto: string; nombre: string; precio: number }[];
  promociones: FilaPromocion[] | null;
  codigo: string;
  cliente: ClientePromos | null;
}

export type MotivoCodigo = 'no_valido' | 'minimo' | 'maximo' | 'cantidad' | 'productos' | 'entrega' | 'sin_efecto';

export interface Aplicada { id: string; nombre: string; tipo: TipoPromocion; monto: number; sobre: 'platos' | 'envio' | 'regalo' }
/** « Te faltan `falta` para... » */
export interface Meta { id: string; nombre: string; tipo: 'envio' | 'regalo' | 'descuento'; valor: number; falta: number; ok: boolean }

export interface ResultadoPromos {
  aplicadas: Aplicada[];
  /** Descuento en platos, sin contar el regalo ni el domicilio. */
  descuento: number;
  neto: number;
  envio: number;
  envio_gratis: boolean;
  regalo: { promocion: string; producto: string; nombre: string; precio: number } | null;
  codigo: { ok: boolean; motivo: MotivoCodigo | null; falta: number | null } | null;
  total: number;
  /** Lo que va en orders.total_discount: descuento + precio del regalo. */
  total_descuento: number;
  metas: Meta[];
}

export interface Anuncio {
  id: string; nombre: string; tipo: TipoPromocion; ahora: boolean; hoy: boolean;
  /** Minutos del día en Bogotá; null = todo el día. */
  de: number | null; a: number | null; dias: number[]; productos: string[]; categorias: string[];
  modo: Ficha['modo']; valor: number; aplica: Ficha['aplica']; min: number | null; lleva: number | null; gratis: number | null; visuals: unknown;
}

export function normaliza(fila: unknown): Ficha | null;
export function calcula(ctx: ContextoPromos): ResultadoPromos;
/** Promociones sin código, sin límites de uso: lo único que puede ver el público. */
export function publicas(filas: FilaPromocion[] | null, ahora: Instante): FilaPromocion[];
export function buscaCodigo(filas: FilaPromocion[] | null, codigo: string, ahora: Instante, cliente?: ClientePromos | null): { ok: boolean; promocion: FilaPromocion | null };
export function anuncios(filas: FilaPromocion[] | null, ahora: Instante): Anuncio[];

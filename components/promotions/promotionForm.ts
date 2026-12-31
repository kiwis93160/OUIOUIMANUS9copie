// De la ficha del formulario a la fila de `promotions` y al revés, más los textos que la describen.
// La regla de cálculo está en utils/promociones.js: aquí no se calcula ningún descuento.
import { calcula, normaliza } from '../../utils/promociones.js';
import { formatCurrencyCOP } from '../../utils/formatIntegerAmount';

export interface CatalogProduct { id: string; name: string; price: number; categoryId: string | null; available: boolean }
export interface CatalogCategory { id: string; name: string }
export interface Catalog { products: CatalogProduct[]; categories: CatalogCategory[] }

export type FormType =
  | 'buy_x_get_y' | 'percentage' | 'fixed_amount' | 'promo_code'
  | 'free_shipping' | 'free_product' | 'threshold' | 'happy_hour';

export const TYPE_OPTIONS: { value: FormType; label: string }[] = [
  { value: 'buy_x_get_y', label: '2x1 (o 3x2)' },
  { value: 'percentage', label: 'Descuento en %' },
  { value: 'fixed_amount', label: 'Descuento en pesos' },
  { value: 'promo_code', label: 'Código de descuento' },
  { value: 'free_shipping', label: 'Domicilio gratis' },
  { value: 'free_product', label: 'Producto de regalo' },
  { value: 'threshold', label: 'Descuento desde un monto' },
  { value: 'happy_hour', label: 'Descuento por horas (happy hour)' },
];

export const TYPE_LABELS: Record<string, string> = {
  ...Object.fromEntries(TYPE_OPTIONS.map(o => [o.value, o.label])),
  combo: 'Combo (ya no se usa)',
};

export const DAY_NAMES = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
/** La semana como se lee en Colombia: empieza el lunes. */
export const WEEK = [1, 2, 3, 4, 5, 6, 0];

export interface PromotionForm {
  name: string;
  type: FormType | 'combo';
  active: boolean;
  priority: number;
  code: string;
  kind: 'percentage' | 'fixed_amount';
  value: string;
  cap: string;
  appliesTo: 'total' | 'products' | 'categories' | 'shipping';
  productIds: string[];
  categoryIds: string[];
  buy: string;
  get: string;
  min: string;
  max: string;
  maxUses: string;
  perClient: string;
  firstOnly: boolean;
  orderTypes: string[];
  /** Fecha y hora de Colombia, como las muestra un campo datetime-local. */
  start: string;
  end: string;
  from: string;
  to: string;
  days: number[];
  visuals: Record<string, unknown>;
  /** Condiciones que la ventana no edita y que se conservan. */
  keep: Record<string, unknown>;
}

export const emptyForm = (): PromotionForm => ({
  name: '', type: 'buy_x_get_y', active: true, priority: 0, code: '', kind: 'percentage', value: '', cap: '',
  appliesTo: 'total', productIds: [], categoryIds: [], buy: '2', get: '1', min: '', max: '', maxUses: '', perClient: '',
  firstOnly: false, orderTypes: [], start: '', end: '', from: '', to: '', days: [], visuals: {}, keep: {},
});

/** Igual que en la base: sin espacios a los lados y con las letras de la a a la z en mayúscula. */
export const normalizeCode = (value: string): string =>
  value.replace(/^[ \t\r\n]+|[ \t\r\n]+$/g, '').replace(/[a-z]/g, c => c.toUpperCase());

/** Colombia está 5 horas detrás de la hora universal todo el año. */
const BOGOTA_OFFSET_MS = 5 * 3600 * 1000;

/** Cualquier fecha guardada -> « AAAA-MM-DDTHH:MM » en hora de Colombia. */
export const toBogotaInput = (value: unknown, isEnd = false): string => {
  if (typeof value !== 'string' || !value.trim()) return '';
  const text = value.trim();
  if (/^\d{4}-\d\d-\d\d$/.test(text)) return `${text}T${isEnd ? '23:59' : '00:00'}`;
  if (!/(Z|[+-]\d\d:?\d\d)$/.test(text)) return text.replace(' ', 'T').slice(0, 16);
  const ms = Date.parse(text);
  return Number.isFinite(ms) ? new Date(ms - BOGOTA_OFFSET_MS).toISOString().slice(0, 16) : '';
};

export const fromBogotaInput = (value: string, isEnd = false): string | undefined =>
  value ? `${value.slice(0, 16)}:${isEnd ? '59' : '00'}-05:00` : undefined;

export const formatBogotaDate = (value?: string | null): string => {
  if (!value) return '—';
  const date = new Date(/^\d{4}-\d\d-\d\d$/.test(value) ? `${value}T12:00:00-05:00` : value);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('es-CO', {
    day: '2-digit', month: '2-digit', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'America/Bogota',
  }).format(date);
};

type Sheet = Record<string, any>;

const sheet = (value: unknown): Sheet => {
  let v = value;
  if (typeof v === 'string') { try { v = JSON.parse(v); } catch { return {}; } }
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Sheet) : {};
};

const first = (sheets: Sheet[], ...names: string[]): any => {
  for (const name of names) for (const s of sheets) if (s[name] !== undefined && s[name] !== null && s[name] !== '') return s[name];
  return undefined;
};

const str = (v: unknown): string => (v === undefined || v === null || v === 0 ? '' : String(v));
const list = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);

const ORDER_TYPES: Record<string, string> = {
  pedir_en_linea: 'domicilio', delivery: 'domicilio', domicilio: 'domicilio', a_emporter: 'recoger', takeaway: 'recoger',
  pickup: 'recoger', recoger: 'recoger', sur_place: 'sur_place', dine_in: 'sur_place', salon: 'sur_place',
};

/** Lee una fila guardada, con cualquiera de las formas que acepta el cálculo. */
export function formFromPromotion(promotion: any): PromotionForm {
  const c = sheet(promotion.conditions), d = sheet(promotion.discount);
  const g = sheet(first([c, d], 'buy_x_get_y_config'));
  const hours = sheet(first([c, d], 'hours_of_day', 'time_range'));
  const clock = (v: unknown) => (typeof v === 'string' ? v.trim().slice(0, 5).padStart(v ? 5 : 0, '0') : '');
  const productIds = list(first([d, c, g], 'product_ids'));
  const categoryIds = list(first([d, c, g], 'category_ids'));
  const kind = [promotion.type, d.type, d.discount_type].find(x => x === 'percentage' || x === 'fixed_amount') ?? 'percentage';
  const applies = d.applies_to ?? (productIds.length ? 'products' : categoryIds.length ? 'categories' : 'total');
  const primera = first([c, d], 'first_order_only');
  const keep: Sheet = {};
  for (const k of ['specific_products', 'specific_categories', 'min_items_count', 'max_items_count', 'customer_groups']) {
    const v = first([c, d], k);
    if (v !== undefined) keep[k] = v;
  }
  return {
    name: promotion.name ?? '',
    type: promotion.type,
    active: promotion.status === 'active',
    priority: promotion.priority ?? 0,
    code: normalizeCode(String(first([c, d], 'promo_code') ?? '')),
    kind,
    value: str(first([d], 'value', 'discount_value')),
    cap: str(first([d, c], 'max_discount_amount')),
    appliesTo: applies,
    productIds,
    categoryIds,
    buy: str(first([c, d, g], 'buy_quantity')),
    get: str(first([c, d, g], 'get_quantity')),
    min: str(first([c, d], 'min_order_amount')),
    max: str(first([c, d], 'max_order_amount')),
    maxUses: str(first([c, d], 'max_uses_total', 'usage_limit')),
    perClient: str(first([c, d], 'max_uses_per_customer', 'usage_limit_per_customer')),
    firstOnly: primera === true || primera === 'true',
    orderTypes: [...new Set(list(first([c, d], 'order_types')).map(x => ORDER_TYPES[x] ?? x))],
    start: toBogotaInput(first([c, d], 'start_date')),
    end: toBogotaInput(first([c, d], 'end_date'), true),
    from: clock(hours.start ?? hours.start_time),
    to: clock(hours.end ?? hours.end_time),
    days: list((first([c, d], 'days_of_week') ?? []).map(String)).map(Number),
    visuals: sheet(promotion.visuals),
    keep,
  };
}

const num = (v: string): number | undefined => {
  const n = Number(v.replace(',', '.'));
  return v.trim() && Number.isFinite(n) && n > 0 ? n : undefined;
};

/** Los tipos que no piden valor: el cálculo no lo lee, se guarda 100. */
export const hasNoValue = (type: string) => type === 'buy_x_get_y' || type === 'free_product' || type === 'free_shipping';

export interface PromotionRow {
  name: string;
  type: any;
  status: any;
  priority: number;
  conditions: any;
  discount: any;
  visuals: any;
}

const clean = <T extends Sheet>(o: T): T =>
  Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== '' && !(Array.isArray(v) && !v.length))) as T;

export function buildRow(form: PromotionForm, catalog?: Catalog): PromotionRow {
  const { type } = form;
  const { customer_groups: _sinGrupos, ...keep } = form.keep;
  const conditions = clean({
    ...keep,
    promo_code: type === 'promo_code' ? normalizeCode(form.code) : undefined,
    buy_quantity: type === 'buy_x_get_y' ? num(form.buy) : undefined,
    get_quantity: type === 'buy_x_get_y' ? num(form.get) : undefined,
    min_order_amount: num(form.min),
    max_order_amount: num(form.max),
    max_uses_total: num(form.maxUses),
    max_uses_per_customer: num(form.perClient),
    first_order_only: form.firstOnly || undefined,
    order_types: form.orderTypes,
    start_date: fromBogotaInput(form.start),
    end_date: fromBogotaInput(form.end, true),
    days_of_week: form.days.length === 7 ? [] : [...form.days].sort((a, b) => a - b),
    hours_of_day: form.from || form.to ? clean({ start: form.from, end: form.to }) : undefined,
  });

  let discount: Sheet;
  if (type === 'buy_x_get_y') {
    discount = {
      type: 'percentage', value: 100,
      applies_to: !form.productIds.length && form.categoryIds.length ? 'categories' : 'products',
      product_ids: form.productIds, category_ids: form.categoryIds,
    };
  } else if (type === 'free_product') {
    discount = { type: 'percentage', value: 100, applies_to: 'products', product_ids: form.productIds };
  } else if (type === 'free_shipping') {
    discount = { type: 'percentage', value: 100, applies_to: 'shipping' };
  } else {
    const kind = type === 'percentage' || type === 'fixed_amount' ? type : form.kind;
    discount = {
      type: kind, value: num(form.value) ?? 0, applies_to: form.appliesTo,
      product_ids: form.appliesTo === 'products' ? form.productIds : [],
      category_ids: form.appliesTo === 'categories' ? form.categoryIds : [],
    };
  }
  if (discount.type === 'percentage' || hasNoValue(type)) discount.max_discount_amount = num(form.cap);

  const row: PromotionRow = {
    name: form.name.trim(),
    type,
    status: form.active ? 'active' : 'inactive',
    priority: form.priority,
    conditions,
    discount: clean(discount),
    visuals: clean(form.visuals as Sheet),
  };
  if (!row.name) row.name = describeRow(row, catalog) || TYPE_LABELS[type] || 'Promoción';
  return row;
}

/** La ficha que leería el sitio si la promoción estuviera activa; null = no la sabría aplicar. */
export const readRow = (row: any) => normaliza({ ...row, id: row.id ?? 'nueva', status: 'active' });

/** Primer problema del formulario, en palabras del gerente; null = se puede guardar. */
export function validateForm(form: PromotionForm, others: any[] = [], editingId?: string): string | null {
  const { type } = form;
  if (type === 'combo') return 'El tipo « Combo » ya no se usa: los combos están en la carta. Elige otro tipo.';
  const picked = form.productIds.length + form.categoryIds.length;
  if (type === 'buy_x_get_y') {
    const buy = num(form.buy), get = num(form.get);
    if (!buy || !get || !Number.isInteger(buy) || !Number.isInteger(get) || buy > 100 || get > 100) return 'Escribe cuántos lleva y cuántos van gratis (números enteros, máximo 100).';
    if (!picked) return 'Elige al menos un producto o una categoría para el 2x1.';
  }
  if (type === 'free_product' && !form.productIds.length) return 'Elige el producto que se regala.';
  if (!hasNoValue(type)) {
    const kind = type === 'percentage' || type === 'fixed_amount' ? type : form.kind;
    const value = num(form.value);
    if (!value) return kind === 'percentage' ? 'Escribe el porcentaje de descuento.' : 'Escribe el valor del descuento en pesos.';
    if (kind === 'percentage' && value > 100) return 'El porcentaje no puede pasar de 100.';
    if (kind === 'fixed_amount' && !Number.isInteger(value)) return 'El descuento va en pesos enteros, sin decimales.';
    if (form.appliesTo === 'products' && !form.productIds.length) return 'Elige al menos un producto.';
    if (form.appliesTo === 'categories' && !form.categoryIds.length) return 'Elige al menos una categoría.';
  }
  if (type === 'promo_code') {
    const code = normalizeCode(form.code);
    if (!code) return 'Escribe el código que va a teclear el cliente.';
    if (code.length > 40) return 'El código puede tener máximo 40 caracteres.';
    const twin = others.find(p => p.id !== editingId && p.type === 'promo_code' && formFromPromotion(p).code === code);
    if (twin) return `El código ${code} ya lo usa la promoción « ${twin.name} ».`;
  }
  if (type === 'threshold' && !num(form.min)) return 'Escribe desde qué monto del pedido se aplica.';
  if (type === 'happy_hour' && !form.from && !form.to) return 'Escribe la hora de inicio y la de fin.';
  if (form.start && form.end && form.end < form.start) return 'La fecha de fin es anterior a la de inicio.';
  if (num(form.min) && num(form.max) && num(form.max)! < num(form.min)!) return 'El monto máximo es menor que el mínimo.';
  if (!readRow(buildRow(form))) return 'El sitio no sabría aplicar esta promoción así como está escrita. Revisa los campos: no se guardó.';
  return null;
}

const join = (items: string[]) =>
  items.length < 2 ? (items[0] ?? '') : `${items.slice(0, -1).join(', ')} y ${items[items.length - 1]}`;

const clockText = (minutes: number) => {
  const h = Math.floor(minutes / 60) % 24, m = minutes % 60;
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'a. m.' : 'p. m.'}`;
};

export const daysText = (days: number[]) => {
  if (!days.length || days.length === 7) return '';
  const names = WEEK.filter(d => days.includes(d)).map(d => DAY_NAMES[d] as string);
  return `los ${join(names.map(n => (n.endsWith('s') ? n : `${n}s`)))}`;
};

/** Cuándo vale: días y horas. */
export const scheduleText = (row: any): string => {
  const f = readRow(row);
  if (!f) return '';
  const hours = f.de === null || f.a === null || (f.de === 0 && f.a === 1440) ? '' : `de ${clockText(f.de)} a ${clockText(f.a)}`;
  return [daysText(f.dias), hours].filter(Boolean).join(' ');
};

/** Una frase que dice qué hace la promoción. Vacía si el sitio no la sabe leer. */
export function describeRow(row: any, catalog?: Catalog): string {
  const f = readRow(row);
  if (!f) return '';
  const names = [
    ...f.categorias.map(id => catalog?.categories.find(c => c.id === id)?.name),
    ...f.productos.map(id => catalog?.products.find(p => p.id === id)?.name),
  ].filter((n): n is string => Boolean(n));
  const total = f.categorias.length + f.productos.length;
  const what = !names.length || names.length < total ? 'los platos elegidos' : names.length > 3 ? `${names.length} opciones elegidas` : join(names);
  const amount = f.modo === 'porcentaje' ? `${String(f.valor / 100).replace('.', ',')} %` : formatCurrencyCOP(f.valor);
  let head: string;
  if (f.modo === 'lleva') head = `${f.lleva}x${f.lleva! - f.gratis!} en ${what}`;
  else if (f.modo === 'regalo') head = `${names.length ? join(names) : 'Un producto'} de regalo`;
  else if (f.aplica === 'envio') head = f.modo === 'porcentaje' && f.valor === 10000 ? 'Domicilio gratis' : `${amount} de descuento en el domicilio`;
  else head = `${amount} de descuento ${f.aplica === 'total' ? 'en el pedido' : `en ${what}`}`;
  return [
    head,
    f.min !== null ? `desde ${formatCurrencyCOP(f.min)}` : '',
    f.codigo ? `con el código ${f.codigo}` : '',
    scheduleText(row),
  ].filter(Boolean).join(' ');
}

export interface Example { items: string; before: number; after: number; gift: string | null }

/** Un carrito de muestra pasado por calcula(), sin mirar días, horas, fechas ni límites. */
export function exampleFor(row: PromotionRow, catalog: Catalog): Example | null {
  const f = readRow(row);
  if (!f) return null;
  const sellable = catalog.products.filter(p => p.available && p.price > 0);
  const targeted = f.modo !== 'regalo' && (f.productos.length || f.categorias.length)
    ? sellable.filter(p => f.productos.includes(p.id) || (p.categoryId !== null && f.categorias.includes(p.categoryId)))
    : sellable.filter(p => !f.productos.includes(p.id));
  const product = [...targeted].sort((a, b) => b.price - a.price)[0];
  if (!product) return null;
  const quantity = Math.max(f.lleva ?? 1, f.min ? Math.ceil(f.min / product.price) : 1, f.min_n ?? 1);
  if (quantity > 100) return null;
  const delivery = f.entregas.includes('recoger') && !f.entregas.includes('domicilio') ? 'recoger' : 'domicilio';
  const fee = 8000;
  const { start_date, end_date, days_of_week, hours_of_day, time_range, max_uses_total, max_uses_per_customer, usage_limit, first_order_only, specific_products, specific_categories, ...conditions } = row.conditions;
  const result = calcula({
    ahora: Date.now(), entrega: delivery, domicilio: fee,
    productos: [{ producto: product.id, categoria: product.categoryId, precio: product.price, cantidad: quantity, valor: product.price * quantity }],
    formulas: 0, articulos: quantity,
    regalos: sellable.map(p => ({ producto: p.id, nombre: p.name, precio: p.price })),
    promociones: [{ ...row, id: 'nueva', status: 'active', conditions }],
    codigo: f.codigo ?? '', cliente: null,
  });
  if (!result.aplicadas.length) return null;
  return {
    items: `${quantity} × ${product.name}${delivery === 'domicilio' ? ' + domicilio' : ''}`,
    before: product.price * quantity + (delivery === 'domicilio' ? fee : 0),
    after: result.total,
    gift: result.regalo?.nombre ?? null,
  };
}

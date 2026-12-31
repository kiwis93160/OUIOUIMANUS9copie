/* Las cuentas del pedido. Módulo puro: ni página, ni red, ni reloj propio (la hora entra como dato).
   Aquí están las reglas de la carta (extras, bowl, combo, Dúo, parche, domicilio); las promociones salen de la base y las
   calcula utils/promociones.js. La base repite la cuenta al recibir el pedido y decide.
   cuenta() da lo que ve el cliente; desglosa() da los platos que se envían, con sus descuentos aparte (sin la línea del regalo:
   la agrega la base). Regla que nunca se rompe: subtotal - total_discount === total que ve el cliente (el subtotal ya incluye el domicilio). */
import { calcula } from '../utils/promociones.js';

export const REGLAS = {
  bowl: 1000,
  extras: { 'Tocineta ahumada': 6000, 'Pollo': 5000, 'Champiñones': 4000, 'Cebolla caramelizada': 3000 },
  combo: { p: 10000, trae: [['papas-parisina', 1], ['coca', 1]] },
  packs: {
    duo: { n: 'Dúo OUI', p: 89000, trae: [['costeno', 1], ['crispy', 1], ['papas-parisina', 1], ['coca', 2]] },
    parche: { n: 'El parche', p: 149000, trae: [['bacon', 1], ['porky', 1], ['sugar', 1], ['chiqui', 1], ['papas-newyork', 1], ['coca', 4]] },
  },
  envio: { valor: 8000 },
};

/* Bogotá va siempre 5 horas detrás de la hora universal: así no importa la zona del teléfono */
export const bogota = ms => { const t = new Date(ms - 5 * 3600e3); return { dia: t.getUTCDay(), min: t.getUTCHours() * 60 + t.getUTCMinutes() }; };

const suma = (l, f) => l.reduce((s, x) => s + f(x), 0);
const valor = (trae, precio) => suma(trae, ([id, n]) => precio(id) * n);
/* una fórmula nunca cuesta más que sus platos sueltos */
export const precioCombo = precio => { const antes = valor(REGLAS.combo.trae, precio), p = Math.min(REGLAS.combo.p, antes); return { p, antes, ahorro: antes - p }; };
export const precioPack = (id, precio) => { const k = REGLAS.packs[id], antes = valor(k.trae, precio), p = Math.min(k.p, antes); return { p, antes, ahorro: antes - p }; };
const adicion = l => (l.bowl ? REGLAS.bowl : 0) + suma(l.ex, e => REGLAS.extras[e] || 0);
export const unidad = (l, precio) => REGLAS.packs[l.id] ? precioPack(l.id, precio).p : precio(l.id) + adicion(l) + (l.combo ? precioCombo(precio).p : 0);
/* los productos reales que salen de una línea del pedido */
export const traeLinea = l => REGLAS.packs[l.id] ? REGLAS.packs[l.id].trae : [[l.id, 1], ...(l.combo ? REGLAS.combo.trae : [])];

const ahorros = (l, precio) => REGLAS.packs[l.id] ? precioPack(l.id, precio).ahorro : l.combo ? precioCombo(precio).ahorro : 0;
const ahorroTotal = c => c.formulas + suma(c.descuentos, d => d.monto) + (c.dom && c.n ? Math.max(0, REGLAS.envio.valor - c.env) : 0) + (c.regalo?.precio ?? 0);

/* datos: { car, modo: 'dom' | 'rec', cupon, ahora, precio(id), producto(id) -> { id: uuid, cat } | null,
            promociones: filas de la base (null o [] = sin descuentos), regalos: [{ producto: uuid, nombre, precio }] disponibles } */
export function cuenta({ car, modo, cupon, ahora, precio, producto = () => null, promociones = [], regalos = [] }) {
  const dom = modo === 'dom', sueltos = new Map(); let fijas = 0;
  /* platos sueltos, una entrada por producto; lo que va en una fórmula entra por su precio de fórmula */
  for (const l of car) {
    if (REGLAS.packs[l.id]) { fijas += precioPack(l.id, precio).p * l.q; continue; }
    if (l.combo) fijas += precioCombo(precio).p * l.q;
    const p = producto(l.id), id = p?.id ?? l.id, u = sueltos.get(id) ?? { producto: id, categoria: p?.cat ?? null, precio: precio(l.id), cantidad: 0, valor: 0 };
    u.cantidad += l.q; u.valor += (precio(l.id) + adicion(l)) * l.q; sueltos.set(id, u);
  }
  const n = suma(car, l => l.q);
  const r = calcula({ ahora, entrega: dom ? 'domicilio' : 'recoger', domicilio: REGLAS.envio.valor, productos: [...sueltos.values()], formulas: fijas, articulos: n, regalos, promociones, codigo: cupon || '', cliente: null });
  const c = { n, dom, sub: suma(car, l => unidad(l, precio) * l.q), formulas: suma(car, l => ahorros(l, precio) * l.q), neto: r.neto, env: r.envio, tot: r.total, envGratis: r.envio_gratis,
    aplicadas: r.aplicadas, regalo: r.regalo, codigo: r.codigo, metas: r.metas, sig: r.metas.find(m => !m.ok),
    descuentos: r.aplicadas.filter(a => a.sobre === 'platos').map(a => ({ id: a.id, n: a.tipo === 'promo_code' ? 'Código ' + cupon : a.nombre, monto: a.monto, tipo: a.tipo })) };
  return { ...c, ahorro: ahorroTotal(c) };
}

/* la cuenta con las cifras que devolvió la base (crear_pedido): mandan sobre las del teléfono */
export function segunBase(c, r) {
  const lista = r.promociones || [], regalada = lista.find(p => p.type === 'free_product');
  const x = { ...c, env: r.domicilio ?? c.env, tot: r.total,
    regalo: r.regalo ?? (regalada ? { promocion: regalada.promotion_id, producto: c.regalo?.producto ?? null, nombre: c.regalo?.nombre ?? regalada.name, precio: regalada.discount_amount } : null),
    descuentos: lista.filter(p => !String(p.promotion_id).startsWith('web-') && p.type !== 'FREE_SHIPPING' && p.type !== 'free_product').map(p => ({ id: p.promotion_id, n: p.name, monto: p.discount_amount, tipo: p.type })) };
  x.envGratis = x.dom && x.n > 0 && !x.env;
  return { ...x, ahorro: ahorroTotal(x) };
}

/* los platos del pedido. producto(id) -> { id: uuid, n: nombre en la base, cat } o null */
export function desglosa(datos, producto) {
  const { car, precio } = datos, c = cuenta({ ...datos, producto }), R = REGLAS, items = [], faltan = new Set(), promos = [];
  const pon = (id, q, x = {}) => { const p = producto(id); if (!p) faltan.add(id); items.push({ clave: id, produit_id: p?.id ?? null, nom_produit: p?.n ?? id, prix_unitaire: precio(id) + (x.mas || 0), quantite: q, excluded_ingredients: x.sin || [], commentaire: x.nota || null, selected_extras: x.extras || [] }); };
  const promo = (promotion_id, name, discount_amount, type) => { if (discount_amount > 0) promos.push({ promotion_id, name, discount_amount, type }); };
  let combos = 0; const packs = {};
  for (const l of car) {
    if (R.packs[l.id]) { packs[l.id] = (packs[l.id] || 0) + l.q; for (const [id, n] of R.packs[l.id].trae) pon(id, n * l.q); continue; }
    pon(l.id, l.q, { mas: adicion(l), sin: [...l.sin], nota: (l.nota || '').trim(), extras: [...(l.bowl ? [{ extraName: 'Presentación', optionName: 'En bowl', price: R.bowl }] : []), ...l.ex.map(e => ({ extraName: 'Extra', optionName: e, price: R.extras[e] || 0 }))] });
    if (l.combo) { combos += l.q; for (const [id, n] of R.combo.trae) pon(id, n * l.q); }
  }
  promo('web-combo', combos > 1 ? `Combo x${combos}` : 'Combo', combos * precioCombo(precio).ahorro, 'combo');
  for (const id in packs) promo('web-' + id, R.packs[id].n + (packs[id] > 1 ? ` x${packs[id]}` : ''), packs[id] * precioPack(id, precio).ahorro, 'pack');
  for (const d of c.descuentos) promo(d.id, d.n, d.monto, d.tipo);
  const total_discount = suma(promos, p => p.discount_amount), subtotal = suma(items, i => i.prix_unitaire * i.quantite) + c.env;
  /* informativo: el domicilio gratis no está en total_discount */
  for (const a of c.aplicadas) if (a.sobre === 'envio') promo(a.id, a.nombre, a.monto, 'FREE_SHIPPING');
  return { items, faltan: [...faltan], promociones: promos, subtotal, total_discount, shipping: c.env, total: subtotal - total_discount, cuenta: c };
}

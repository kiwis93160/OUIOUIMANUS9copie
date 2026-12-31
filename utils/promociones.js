/* Promociones de OuiOui. Módulo puro: ni página, ni red, ni reloj (la hora entra como dato, siempre se lee en hora de Bogotá).
   La base hace la misma cuenta (migrations/v3_seguridad.sql, esquema privado). Si cambia una, cambia la otra:
   pruebas/promociones/ compara las dos con los mismos casos.

   CÓMO SE SUMAN (de arriba abajo, cada paso sobre lo que queda por pagar en platos):
   0. Las fórmulas de la carta (combo, Dúo, parche) ya vienen con su precio. Sus platos no entran al 2x1 ni a descuentos por producto.
   1. 2x1, 3x2...: platos idénticos, solo el precio de carta (los extras se pagan). Una unidad sirve para una sola promoción.
   2. Un solo código por pedido.
   3. Descuentos automáticos, uno tras otro.
   4. Un solo regalo: el primero que se alcanza y que está disponible.
   5. Domicilio: primero las promociones automáticas, luego el código si es de domicilio.
   En cada paso manda la prioridad mayor; si empatan, el id menor. El mínimo de una promoción se mide con lo que queda por pagar en
   platos cuando le toca el turno. Todo en pesos enteros, redondeando hacia abajo; nunca queda un total negativo.
   Una promoción mal escrita se ignora: nunca se adivina un descuento. */

const TIPOS = ['percentage', 'fixed_amount', 'threshold', 'happy_hour', 'promo_code', 'buy_x_get_y', 'free_shipping', 'free_product'];
const ENTREGAS = { pedir_en_linea: 'domicilio', delivery: 'domicilio', domicilio: 'domicilio', a_emporter: 'recoger', takeaway: 'recoger', pickup: 'recoger', recoger: 'recoger', sur_place: 'salon', dine_in: 'salon' };
const APLICA = { total: 'total', products: 'productos', categories: 'categorias', shipping: 'envio' };
const MAL = Symbol('mal escrito');
const tiene = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const texto = t => t.replace(/^[ \t\r\n]+|[ \t\r\n]+$/g, '');
const esObjeto = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const vacio = v => v === null || v === undefined || v === false || v === 0 || (typeof v === 'string' && texto(v) === '') || (Array.isArray(v) && !v.length);

const objeto = v => { if (typeof v === 'string' && texto(v)) { try { v = JSON.parse(v); } catch { return MAL; } } return vacio(v) ? {} : esObjeto(v) ? v : MAL; };
/* el primer valor lleno: nombre por nombre, y cada nombre en todas las fichas */
const campo = (fichas, ...nombres) => { for (const n of nombres) for (const f of fichas) if (!vacio(f[n])) return f[n]; return null; };
const entero = v => { if (vacio(v)) return null; if (typeof v === 'number') return v >= 0 && v < 1e9 ? Math.floor(v) : MAL; return typeof v === 'string' && /^\d{1,9}(\.\d+)?$/.test(texto(v)) ? parseInt(texto(v), 10) : MAL; };
/* porcentaje en centésimas: 12.5 -> 1250 */
const centesimas = v => { const m = /^(\d{1,3})(?:\.(\d+))?$/.exec(typeof v === 'number' ? String(v) : typeof v === 'string' ? texto(v) : ''); return m ? +m[1] * 100 + +(m[2] ?? '').slice(0, 2).padEnd(2, '0') : MAL; };
const lista = v => vacio(v) ? [] : Array.isArray(v) && v.every(x => typeof x === 'string' && texto(x)) ? v : MAL;
const minutos = v => { if (vacio(v)) return null; const m = typeof v === 'string' && /^(\d{1,2}):([0-5]\d)(:[0-5]\d)?$/.exec(texto(v)); if (!m) return MAL; const t = +m[1] * 60 + +m[2]; return t <= 1440 ? t : MAL; };
/* fecha -> segundos. Sin zona es hora de Bogotá; sin hora es el día completo */
const fecha = (v, fin) => {
  if (vacio(v)) return null;
  const m = typeof v === 'string' && /^([12]\d{3})-(\d\d)-(\d\d)(?:[T ](\d\d):(\d\d)(?::(\d\d)(?:\.\d+)?)?(Z|[+-]\d\d:?\d\d)?)?$/.exec(texto(v)); if (!m) return MAL;
  const [, a, me, d, h, mi, s = '0', z] = m, dia = new Date(Date.UTC(+a, +me - 1, +d));
  if (dia.getUTCMonth() !== +me - 1 || dia.getUTCDate() !== +d) return MAL;
  const base = dia.getTime() / 1000; if (h === undefined) return base + 18000 + (fin ? 86399 : 0);
  if (+h > 23 || +mi > 59 || +s > 59) return MAL;
  let zona = -18000; if (z === 'Z') zona = 0; else if (z) { const zh = +z.slice(1, 3), zm = +z.slice(-2); if (zh > 14 || zm > 59) return MAL; zona = (z[0] === '-' ? -1 : 1) * (zh * 3600 + zm * 60); }
  return base + +h * 3600 + +mi * 60 + +s - zona;
};
const limpiaCodigo = v => typeof v === 'string' ? texto(v).replace(/[a-z]/g, c => c.toUpperCase()) : '';
const segundos = v => { const ms = typeof v === 'number' ? v : v instanceof Date ? v.getTime() : Date.parse(v); return Number.isFinite(ms) ? Math.floor(ms / 1000) : null; };

/** Lee una fila de `promotions` con cualquiera de sus formas. Devuelve la ficha limpia, o null si está apagada o mal escrita. */
export function normaliza(fila) {
  if (!esObjeto(fila) || fila.status !== 'active' || typeof fila.id !== 'string' || !fila.id || !TIPOS.includes(fila.type)) return null;
  const c = objeto(fila.conditions), d = objeto(fila.discount); if (c === MAL || d === MAL) return null;
  const g = objeto(campo([c, d], 'buy_x_get_y_config')); if (g === MAL) return null;
  const tipo = fila.type, y = [c, d], todo = [c, d, g];
  if (!vacio(campo(y, 'customer_groups'))) return null; /* no hay grupos de clientes: no se puede comprobar */

  const f = {
    id: fila.id, nombre: (typeof fila.name === 'string' && texto(fila.name)) || 'Promoción', tipo,
    prioridad: Number.isInteger(fila.priority) && Math.abs(fila.priority) < 1e9 ? fila.priority : 0, codigo: null, modo: null, valor: 0, aplica: null,
    productos: lista(campo([d, c, g], 'product_ids')), categorias: lista(campo([d, c, g], 'category_ids')),
    pide_productos: lista(campo(y, 'specific_products')), pide_categorias: lista(campo(y, 'specific_categories')),
    tope: entero(campo([d, c], 'max_discount_amount')), min: entero(campo(y, 'min_order_amount')), max: entero(campo(y, 'max_order_amount')),
    min_n: entero(campo(y, 'min_items_count')), max_n: entero(campo(y, 'max_items_count')), entregas: [], dias: [], de: null, a: null,
    inicio: fecha(campo(y, 'start_date'), false), fin: fecha(campo(y, 'end_date'), true),
    limite: entero(campo(y, 'max_uses_total', 'usage_limit')), limite_cliente: entero(campo(y, 'max_uses_per_customer', 'usage_limit_per_customer')),
    primera: false, lleva: null, gratis: null, usos: entero(fila.usage_count) ?? 0,
  };
  const primera = campo(y, 'first_order_only'); if (primera === true || primera === 'true') f.primera = true; else if (primera !== null && primera !== 'false') return null;

  const entregas = lista(campo(y, 'order_types')); if (entregas === MAL || entregas.some(x => !tiene(ENTREGAS, x))) return null;
  f.entregas = [...new Set(entregas.map(x => ENTREGAS[x]))].sort();
  const dias = campo(y, 'days_of_week') ?? []; if (!Array.isArray(dias) || dias.some(x => !/^[0-6]$/.test(typeof x === 'number' || typeof x === 'string' ? String(x) : ''))) return null;
  f.dias = [...new Set(dias.map(Number))].sort();

  const h = objeto(campo(y, 'hours_of_day', 'time_range')); if (h === MAL) return null;
  const de = minutos(campo([h], 'start', 'start_time')), a = minutos(campo([h], 'end', 'end_time')); if (de === MAL || a === MAL) return null;
  if (de !== null || a !== null) { f.de = (de ?? 0) % 1440; f.a = a ?? 1440; if (f.de === f.a % 1440) { f.de = 0; f.a = 1440; } }

  if (tipo === 'free_product') { f.modo = 'regalo'; f.aplica = 'regalo'; if (!f.productos.length) return null; }
  else if (tipo === 'buy_x_get_y') {
    /* 2 y 1 = 2x1 ; 3 y 1 = 3x2 ; 1 y 1 = 2x1 (paga uno, lleva otro) */
    f.modo = 'lleva'; f.aplica = 'productos'; const b = entero(campo(todo, 'buy_quantity')), k = entero(campo(todo, 'get_quantity'));
    if (!b || !k || b === MAL || k === MAL || b > 100 || k > 100 || !(f.productos.length || f.categorias.length)) return null;
    f.lleva = b > k ? b : b + k; f.gratis = k;
  } else if (tipo === 'free_shipping') { f.modo = 'porcentaje'; f.valor = 10000; f.aplica = 'envio'; }
  else {
    const clase = tipo === 'percentage' || tipo === 'fixed_amount' ? tipo : campo([d], 'type', 'discount_type'), v = campo([d], 'value', 'discount_value');
    if (clase === 'percentage') { f.modo = 'porcentaje'; f.valor = centesimas(v); }
    else if (clase === 'fixed_amount') { f.modo = 'fijo'; f.valor = entero(v); } else return null;
    if (f.valor === MAL || !f.valor || (f.modo === 'porcentaje' && f.valor > 10000)) return null;
    const aplica = campo([d], 'applies_to'); if (aplica !== null && typeof aplica !== 'string') return null;
    f.aplica = aplica === null ? (f.productos.length ? 'productos' : f.categorias.length ? 'categorias' : 'total') : tiene(APLICA, aplica) ? APLICA[aplica] : null;
    if (!f.aplica || (f.aplica === 'productos' && !f.productos.length) || (f.aplica === 'categorias' && !f.categorias.length)) return null;
  }
  if (tipo === 'threshold' && !f.min) return null;
  if (tipo === 'happy_hour' && f.de === null) return null;
  if (tipo === 'promo_code') { f.codigo = limpiaCodigo(campo(y, 'promo_code')); if (!f.codigo || f.codigo.length > 40) return null; }
  for (const k of ['tope', 'min', 'max', 'min_n', 'max_n', 'limite', 'limite_cliente']) if (f[k] === 0) f[k] = null; /* 0,5 redondeado: sin condición */
  return Object.values(f).includes(MAL) ? null : f;
}

const orden = (a, b) => b.prioridad - a.prioridad || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
const fichas = filas => (Array.isArray(filas) ? filas : []).map(normaliza).filter(Boolean).sort(orden);

const enFecha = (p, s) => (p.inicio === null || s >= p.inicio) && (p.fin === null || s <= p.fin);
/* minuto del día y día de la semana en Bogotá (5 horas detrás de la hora universal, todo el año) */
const reloj = s => { const l = s - 18000, dia = Math.floor(l / 86400); return { min: Math.floor((l - dia * 86400) / 60), dia: ((dia % 7) + 11) % 7 }; };
/* una franja que pasa la medianoche pertenece al día en que empezó */
const enHora = (p, s) => {
  const { min, dia } = reloj(s), va = d => !p.dias.length || p.dias.includes(d);
  if (p.de === null || p.de < p.a) return va(dia) && (p.de === null || (min >= p.de && min < p.a));
  return (min >= p.de && va(dia)) || (min < p.a && va((dia + 6) % 7));
};
/* lo que no depende del carrito. Un cliente desconocido pasa: la base lo comprueba con su celular */
const vigente = (p, s, cliente) => s !== null && enFecha(p, s) && enHora(p, s) && (p.limite === null || p.usos < p.limite)
  && !(cliente && ((p.limite_cliente !== null && (cliente.usos?.[p.id] ?? 0) >= p.limite_cliente) || (p.primera && (cliente.anteriores ?? 0) > 0)));

const num = v => Number.isFinite(v) && v > 0 ? Math.floor(v) : 0;
const reparto = (monto, pesos) => { const t = pesos.reduce((s, x) => s + x, 0); let van = 0, dados = 0; return pesos.map(x => { van += x; const hasta = t ? Number(BigInt(monto) * BigInt(van) / BigInt(t)) : 0, k = hasta - dados; dados = hasta; return k; }); };

/** Toda la cuenta de las promociones de un pedido. `ctx` está descrito en promociones.d.ts. */
export function calcula(ctx) {
  const s = segundos(ctx.ahora), domicilio = ctx.entrega === 'domicilio', cliente = ctx.cliente ?? null, promos = fichas(ctx.promociones);
  const platos = (Array.isArray(ctx.productos) ? ctx.productos : []).map(p => ({ producto: p.producto, categoria: p.categoria ?? null, precio: num(p.precio), cantidad: num(p.cantidad), queda: num(p.valor), usadas: 0 }));
  const bolsas = [...platos, { producto: null, categoria: null, precio: 0, cantidad: 0, queda: num(ctx.formulas), usadas: 0 }];
  const articulos = num(ctx.articulos), hay = articulos > 0, neto = () => bolsas.reduce((t, b) => t + b.queda, 0), aplicadas = [];
  const toca = (p, b) => p.aplica === 'total' || (b.producto !== null && ((p.aplica === 'productos' && p.productos.includes(b.producto)) || ((p.aplica === 'categorias' || p.modo === 'lleva') && p.categorias.includes(b.categoria))));
  const motivo = (p, sinMonto) => {
    if (!vigente(p, s, cliente)) return 'no_valido';
    if (p.entregas.length && !p.entregas.includes(ctx.entrega)) return 'entrega';
    if ((p.min_n !== null && articulos < p.min_n) || (p.max_n !== null && articulos > p.max_n)) return 'cantidad';
    if ((p.pide_productos.length || p.pide_categorias.length) && !platos.some(b => p.pide_productos.includes(b.producto) || p.pide_categorias.includes(b.categoria))) return 'productos';
    if (sinMonto) return null;
    const n = neto(); return p.min !== null && n < p.min ? 'minimo' : p.max !== null && n > p.max ? 'maximo' : null;
  };
  const anota = (p, monto, sobre) => aplicadas.push({ id: p.id, nombre: p.nombre, tipo: p.tipo, monto, sobre });
  const importe = (p, base) => Math.min(p.modo === 'fijo' ? Math.min(p.valor, base) : Math.floor(base * p.valor / 10000), p.tope ?? Infinity);
  const descuenta = p => { const suyas = bolsas.filter(b => toca(p, b)), monto = importe(p, suyas.reduce((t, b) => t + b.queda, 0)); if (monto <= 0) return false; reparto(monto, suyas.map(b => b.queda)).forEach((k, i) => { suyas[i].queda -= k; }); anota(p, monto, 'platos'); return true; };

  /* 1. 2x1 y parecidos */
  for (const p of promos.filter(x => x.modo === 'lleva')) {
    if (!hay || motivo(p)) continue;
    const suyos = platos.filter(b => toca(p, b)), grupos = suyos.map(b => Math.floor((b.cantidad - b.usadas) / p.lleva)), montos = suyos.map((b, i) => Math.min(grupos[i] * p.gratis * b.precio, b.queda));
    const total = montos.reduce((t, x) => t + x, 0), monto = Math.min(total, p.tope ?? Infinity); if (monto <= 0) continue;
    reparto(monto, montos).forEach((k, i) => { suyos[i].queda -= k; suyos[i].usadas += grupos[i] * p.lleva; }); anota(p, monto, 'platos');
  }
  /* 2. un solo código */
  const escrito = limpiaCodigo(ctx.codigo), suyas = escrito ? promos.filter(p => p.codigo === escrito) : [], cod = suyas.find(p => vigente(p, s, cliente)) ?? null;
  let codigo = escrito ? { ok: false, motivo: 'no_valido', falta: null } : null;
  const prueba = hace => { const m = motivo(cod) ?? (hace() ? null : 'sin_efecto'); codigo = { ok: !m, motivo: m, falta: m === 'minimo' ? cod.min - neto() : null }; };
  if (cod && cod.aplica !== 'envio') prueba(() => descuenta(cod));
  /* 3. automáticas */
  const autos = promos.filter(p => p.codigo === null && (p.modo === 'fijo' || p.modo === 'porcentaje'));
  for (const p of autos) if (p.aplica !== 'envio' && hay && !motivo(p)) descuenta(p);
  /* 4. un regalo */
  const regalos = Array.isArray(ctx.regalos) ? ctx.regalos : [], disponible = p => { for (const id of p.productos) { const r = regalos.find(x => x.producto === id && num(x.precio) > 0); if (r) return r; } return null; };
  let regalo = null;
  for (const p of promos) { if (p.modo !== 'regalo' || regalo || !hay || motivo(p)) continue; const r = disponible(p); if (r) { regalo = { promocion: p.id, producto: r.producto, nombre: r.nombre, precio: num(r.precio) }; anota(p, regalo.precio, 'regalo'); } }
  /* 5. domicilio */
  const tarifa = domicilio && hay ? num(ctx.domicilio) : 0; let envio = tarifa;
  const baja = p => { const k = importe(p, envio); if (k <= 0) return false; envio -= k; anota(p, k, 'envio'); return true; };
  for (const p of autos) if (p.aplica === 'envio' && hay && !motivo(p)) baja(p);
  if (cod && cod.aplica === 'envio') { if (domicilio) prueba(() => baja(cod)); else codigo = { ok: false, motivo: 'entrega', falta: null }; }

  const final = neto(), descuento = aplicadas.reduce((t, a) => t + (a.sobre === 'platos' ? a.monto : 0), 0);
  /* lo que se anuncia: « te faltan X para... » */
  const metas = promos.filter(p => p.codigo === null && p.min !== null && !motivo(p, true) && (p.max === null || final <= p.max) && (p.aplica !== 'envio' || (domicilio && num(ctx.domicilio) > 0)) && (p.modo !== 'regalo' || disponible(p)))
    .map(p => { const ok = final >= p.min || aplicadas.some(a => a.id === p.id); return { id: p.id, nombre: p.nombre, tipo: p.aplica === 'envio' ? 'envio' : p.modo === 'regalo' ? 'regalo' : 'descuento', valor: p.min, falta: ok ? 0 : p.min - final, ok }; })
    .sort((a, b) => a.valor - b.valor || (a.id < b.id ? -1 : 1));
  return { aplicadas, descuento, neto: final, envio, envio_gratis: tarifa > 0 && envio === 0, regalo, codigo, total: final + envio, total_descuento: descuento + (regalo?.precio ?? 0), metas };
}

/* solo estos campos salen al público: ni códigos ni límites de uso */
const PUBLICO_C = ['min_order_amount', 'max_order_amount', 'min_items_count', 'max_items_count', 'start_date', 'end_date', 'days_of_week', 'hours_of_day', 'time_range', 'order_types', 'buy_quantity', 'get_quantity', 'specific_products', 'specific_categories', 'product_ids', 'category_ids', 'max_discount_amount', 'buy_x_get_y_config'];
const PUBLICO_D = [...PUBLICO_C, 'type', 'discount_type', 'value', 'discount_value', 'applies_to'];
const elige = (o, claves) => Object.fromEntries(claves.filter(k => !vacio(o[k])).map(k => [k, o[k]]));
const paraFuera = f => ({ id: f.id, name: f.name, type: f.type, status: 'active', priority: f.priority ?? 0, conditions: elige(objeto(f.conditions), PUBLICO_C), discount: elige(objeto(f.discount), PUBLICO_D), visuals: f.visuals ?? null });
const viva = (p, s) => (p.fin === null || s <= p.fin) && (p.limite === null || p.usos < p.limite);

/** Las promociones que puede ver cualquiera (las futuras también, para anunciarlas). Un código nunca sale aquí. */
export const publicas = (filas, ahora) => { const s = segundos(ahora); return (Array.isArray(filas) ? filas : []).filter(f => { const p = normaliza(f); return p && p.codigo === null && viva(p, s); }).map(paraFuera); };

/** Lo que hace la base con un código escrito. Un solo resultado para todo código que no sirve: no se dice por qué. */
export function buscaCodigo(filas, codigo, ahora, cliente = null) {
  const s = segundos(ahora), escrito = limpiaCodigo(codigo), p = escrito ? fichas(filas).find(x => x.codigo === escrito && vigente(x, s, cliente)) : null; if (!p) return { ok: false, promocion: null };
  const f = paraFuera(filas.find(x => x?.id === p.id)); return { ok: true, promocion: { ...f, conditions: { ...f.conditions, promo_code: p.codigo } } };
}

/** Para los avisos de la página: qué promociones automáticas valen ahora y cuáles valen más tarde hoy. Minutos del día en Bogotá. */
export function anuncios(filas, ahora) {
  const s = segundos(ahora); if (s === null) return []; const { min, dia } = reloj(s), finDelDia = s - ((s - 18000) % 86400 + 86400) % 86400 + 86399;
  return fichas(filas).filter(p => p.codigo === null && viva(p, s)).map(p => {
    const ya = enFecha(p, s) && enHora(p, s), luego = (!p.dias.length || p.dias.includes(dia)) && (p.inicio === null || p.inicio <= finDelDia) && (p.de === null || min < p.de || (p.inicio !== null && p.inicio > s));
    return { id: p.id, nombre: p.nombre, tipo: p.tipo, ahora: ya, hoy: ya || luego, de: p.de, a: p.a, dias: p.dias, productos: p.productos, categorias: p.categorias, modo: p.modo, valor: p.modo === 'porcentaje' ? p.valor / 100 : p.valor, aplica: p.aplica, min: p.min, lleva: p.lleva, gratis: p.gratis, visuals: filas.find(f => f?.id === p.id).visuals ?? null };
  });
}

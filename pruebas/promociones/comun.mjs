// Arma cada caso de casos.json con la forma que reciben los dos cálculos, y compara el resultado con lo esperado.
import { readFileSync } from 'node:fs';

export const D = JSON.parse(readFileSync(new URL('./casos.json', import.meta.url), 'utf8'));

export const fila = clave => ({ id: clave, name: clave, status: 'active', priority: 0, usage_count: 0, visuals: null, ...D.promociones[clave] });

export function contexto(caso) {
  const c = { ...D.base, ...caso }, extras = c.extras ?? {};
  const productos = Object.entries(c.sueltos).map(([id, cantidad]) => ({ producto: id, categoria: D.catalogo[id].categoria, precio: D.catalogo[id].precio, cantidad, valor: D.catalogo[id].precio * cantidad + (extras[id] ?? 0) }));
  return {
    ahora: c.ahora, entrega: c.entrega, domicilio: 8000, productos, formulas: c.formulas ?? 0,
    articulos: productos.reduce((s, p) => s + p.cantidad, 0) + (c.formulas ? 1 : 0),
    regalos: ['papas', 'nachos'].map(id => ({ producto: id, nombre: id, precio: D.catalogo[id].precio })),
    promociones: c.promos.map(fila), codigo: c.codigo ?? '', cliente: c.cliente ?? null,
  };
}

/** Lista de diferencias entre el resultado y lo esperado. */
export function diferencias(r, espera) {
  const mal = [], mira = (que, a, b) => { if (JSON.stringify(a) !== JSON.stringify(b)) mal.push(`${que}: esperado ${JSON.stringify(b)}, obtenido ${JSON.stringify(a)}`); };
  const orden = o => Object.fromEntries(Object.entries(o).sort(([a], [b]) => (a < b ? -1 : 1)));
  for (const [k, v] of Object.entries(espera)) {
    if (k === 'aplicadas') mira(k, orden(Object.fromEntries(r.aplicadas.map(a => [a.id, a.monto]))), orden(v));
    else if (k === 'cuantas') mira(k, r.aplicadas.length, v);
    else if (k === 'regalo') mira(k, r.regalo?.producto ?? null, v);
    else if (k === 'codigo') mira(k, r.codigo ? (r.codigo.ok ? 'ok' : r.codigo.motivo) : null, v);
    else if (k === 'falta') mira(k, r.codigo?.falta, v);
    else mira(k, r[k], v);
  }
  return mal;
}

/** Reglas que deben cumplirse siempre, con cualquier entrada. */
export function reglas(r) {
  const mal = [], s = f => r.aplicadas.filter(f).reduce((a, x) => a + x.monto, 0);
  if (r.neto < 0 || r.envio < 0 || r.total < 0) mal.push('importe negativo');
  if (r.total !== r.neto + r.envio) mal.push('total distinto de neto más domicilio');
  if (s(a => a.sobre === 'platos') !== r.descuento) mal.push('la suma de descuentos no cuadra');
  if (r.total_descuento !== r.descuento + (r.regalo?.precio ?? 0)) mal.push('total_descuento no cuadra');
  if (r.aplicadas.some(a => !Number.isInteger(a.monto) || a.monto <= 0)) mal.push('importe con decimales o vacío');
  if (r.aplicadas.filter(a => a.tipo === 'promo_code').length > 1) mal.push('más de un código');
  return mal;
}

/* TESTIGO independiente: las reglas de las cuatro promociones de salida, escritas a mano. La página ya no las lleva dentro
   (salen de la base); con esas cuatro cargadas, cliente/cuentas.js tiene que dar exactamente lo mismo que esto. */
export function testigo({ car, modo, cupon, ahora, precio, hayRegalo, unidad }) {
  const dom = modo === 'dom', sub = car.reduce((s, l) => s + unidad(l, precio) * l.q, 0), t = new Date(ahora - 5 * 3600e3), min = t.getUTCHours() * 60 + t.getUTCMinutes();
  const nd = car.filter(l => l.id === 'chiqui').reduce((s, l) => s + l.q, 0), dx = min >= 1080 && min < 1320 ? Math.floor(nd / 2) * precio('chiqui') : 0;
  const cu = Math.min(cupon === 'BIENVENIDO' ? 5000 : 0, sub - dx), neto = sub - dx - cu, env = !dom || !car.length || neto >= 60000 ? 0 : 8000, regalo = hayRegalo && neto >= 80000;
  const metas = [...(dom ? [60000] : []), ...(hayRegalo ? [80000] : [])].map(v => [v, Math.max(0, v - neto), neto >= v]);
  return { sub, dx, cu, neto, env, regalo, metas, envGratis: dom && !env && car.length > 0, tot: neto + env };
}
/* lo mismo, leído de lo que devuelve cuenta() */
export const comoTestigo = c => { const de = t => c.descuentos.filter(a => a.tipo === t).reduce((s, a) => s + a.monto, 0);
  return { sub: c.sub, dx: de('buy_x_get_y'), cu: de('promo_code'), neto: c.neto, env: c.env, regalo: !!c.regalo, metas: c.metas.map(m => [m.valor, m.falta, m.ok]), envGratis: c.envGratis, tot: c.tot }; };

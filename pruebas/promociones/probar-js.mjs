// node pruebas/promociones/probar-js.mjs   (nada que instalar)
import assert from 'node:assert/strict';
import { calcula, publicas, anuncios, buscaCodigo, normaliza } from '../../utils/promociones.js';
import { REGLAS, cuenta, unidad } from '../../cliente/cuentas.js';
import { D, comoTestigo, contexto, diferencias, fila, reglas, testigo } from './comun.mjs';

let bien = 0; const fallos = [];
const caso = (n, f) => { try { f(); bien++; } catch (e) { fallos.push(`${n}: ${e.message}`); } };

for (const c of D.casos) caso(c.n, () => { const r = calcula(contexto(c)), mal = [...diferencias(r, c.espera), ...reglas(r)]; if (mal.length) throw new Error(mal.join(' ; ')); });

const INICIALES = ['dos', 'envio', 'regalo', 'bienvenido'].map(fila);
caso('metas: lo que falta para el domicilio y el regalo', () => {
  const m = calcula(contexto({ sueltos: { costeno: 1 } })).metas;
  assert.deepEqual(m.map(x => [x.id, x.tipo, x.valor, x.falta, x.ok]), [['envio', 'envio', 60000, 17000, false], ['regalo', 'regalo', 80000, 37000, false]]);
  assert.deepEqual(calcula(contexto({ sueltos: { costeno: 1 }, entrega: 'recoger' })).metas.map(x => x.id), ['regalo']);
  assert.deepEqual(calcula(contexto({ sueltos: { costeno: 1 }, promos: [] })).metas, []);
});
caso('lo público nunca lleva un código ni los límites', () => {
  const filas = Object.keys(D.promociones).map(fila), p = publicas(filas, D.base.ahora), t = JSON.stringify(p);
  for (const f of filas) { const n = normaliza(f); if (n?.codigo) assert.ok(!t.includes(n.codigo), n.codigo); }
  assert.ok(!/promo_code|max_uses|usage_/.test(t)); assert.ok(p.some(x => x.id === 'dos')); assert.ok(!p.some(x => ['apagada', 'malaForma', 'combo', 'agotado'].includes(x.id)));
});
caso('un código viejo que quedó en una promoción automática tampoco sale', () => {
  const f = { ...fila('diez'), conditions: { promo_code: 'SECRETO' } }; assert.ok(!JSON.stringify(publicas([f], D.base.ahora)).includes('SECRETO')); assert.equal(publicas([f], D.base.ahora).length, 1);
});
caso('anuncios: ahora, más tarde, y nada si no hay promociones', () => {
  const a = anuncios(INICIALES, '2026-12-30T15:00:00-05:00'), d = a.find(x => x.id === 'dos');
  assert.equal(d.ahora, false); assert.equal(d.hoy, true); assert.deepEqual([d.de, d.a], [1080, 1320]); assert.deepEqual(d.productos, ['chiqui']);
  assert.equal(anuncios(INICIALES, '2026-12-30T19:00:00-05:00').find(x => x.id === 'dos').ahora, true);
  assert.ok(!a.some(x => x.id === 'bienvenido')); assert.deepEqual(anuncios([], D.base.ahora), []);
});
caso('buscaCodigo: la ficha que llega al teléfono da el mismo cálculo', () => {
  const r = buscaCodigo(INICIALES, 'bienvenido', D.base.ahora); assert.equal(r.ok, true);
  const x = contexto({ sueltos: { costeno: 1 }, codigo: 'BIENVENIDO' }); assert.equal(calcula({ ...x, promociones: [...publicas(INICIALES, x.ahora), r.promocion] }).total, calcula(x).total);
  assert.equal(buscaCodigo(INICIALES, 'OTRO', D.base.ahora).ok, false); assert.ok(!JSON.stringify(buscaCodigo(INICIALES, 'OTRO', D.base.ahora)).includes('BIENVENIDO'));
  assert.equal(buscaCodigo(INICIALES, 'BIENVENIDO', D.base.ahora, { usos: { bienvenido: 1 } }).ok, false);
});
caso('entradas raras no rompen nada', () => { for (const x of [null, undefined, 3, 'x', [], { type: 'percentage' }, { id: 'a', status: 'active', type: 'percentage', discount: null }, { id: 'a', status: 'active', type: 'percentage', discount: { type: 'percentage', value: {} } }]) assert.equal(normaliza(x), null); calcula({}); calcula({ promociones: null, productos: null }); });

/* con las cuatro promociones de salida, la cuenta de la página da lo mismo que las reglas escritas a mano */
caso('5000 carritos al azar: cliente/cuentas.js igual que el testigo', () => {
  const P = { costeno: 43000, crispy: 37000, bacon: 37000, chiqui: 27000, europeo: 38000, porky: 33000, sugar: 32000, veggie: 38000, 'papas-parisina': 14000, 'papas-newyork': 23000, aros: 15000, coca: 6000 };
  let z = 11; const r = k => (z = z * 16807 % 2147483647) % k, ids = [...Object.keys(P), 'duo', 'parche', 'chiqui', 'chiqui'], EX = Object.keys(REGLAS.extras), precio = id => P[id];
  const promos = [fila('dos'), fila('envio'), { ...fila('regalo'), discount: { ...fila('regalo').discount, product_ids: ['papas-parisina'] } }, fila('bienvenido')];
  const hechos = { dos: 0, cu: 0, regalo: 0, gratis: 0 };
  for (let k = 0; k < 5000; k++) {
    const car = Array.from({ length: r(6) }, () => { const id = ids[r(ids.length)], oui = ids.indexOf(id) < 8; return { id, q: 1 + r(4), sin: [], nota: '', combo: oui && !r(3), bowl: oui && !r(4), ex: oui ? EX.filter(() => !r(3)) : [] }; });
    const ahora = Date.UTC(2026, 11, 28 + r(7), r(24), r(60)), modo = r(2) ? 'dom' : 'rec', cupon = r(3) ? '' : 'BIENVENIDO', hayRegalo = !!r(5);
    const datos = { car, modo, cupon, ahora, precio }, c = cuenta({ ...datos, promociones: promos, regalos: hayRegalo ? [{ producto: 'papas-parisina', nombre: 'Papas', precio: 14000 }] : [] });
    const t = testigo({ ...datos, hayRegalo, unidad });
    assert.deepEqual(comoTestigo(c), t, JSON.stringify({ car, modo, cupon, ahora }));
    if (t.dx) hechos.dos++; if (t.cu) hechos.cu++; if (t.regalo) hechos.regalo++; if (t.envGratis) hechos.gratis++;
  }
  assert.ok(Math.min(...Object.values(hechos)) > 50, JSON.stringify(hechos));
});

console.log(`${bien} correctos, ${fallos.length} fallidos`);
for (const f of fallos) console.log('FALLA', f);
process.exit(fallos.length ? 1 : 0);

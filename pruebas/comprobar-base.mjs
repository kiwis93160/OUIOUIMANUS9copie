// Ejecuta el services/api.ts y services/promotionsApi.ts reales, con supabase-js, contra la base simulada.
// Uso: node pruebas/comprobar-base.mjs   (necesita node_modules; no usa el puerto 54329)
import { existsSync, mkdirSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { crearServidor } from './base-simulada.mjs';
import { uid } from './datos-ficticios.mjs';

const raiz = fileURLToPath(new URL('..', import.meta.url));
const temporal = 'D:/CLAUDE-temp/ouioui-pruebas';
mkdirSync(temporal, { recursive: true });

const memoria = new Map();
globalThis.localStorage = { getItem: k => memoria.get(k) ?? null, setItem: (k, v) => memoria.set(k, String(v)), removeItem: k => memoria.delete(k) };
globalThis.window = { localStorage: globalThis.localStorage };
const avisos = [];
console.warn = console.error = (...a) => avisos.push(a.map(x => x?.message ?? String(x)).join(' '));

const escuchar = opciones => new Promise(ok => {
  const s = crearServidor(opciones);
  s.listen(0, '127.0.0.1', () => ok({ s, url: `http://127.0.0.1:${s.address().port}` }));
});

async function cargarApi(url, nombre) {
  const salida = `${temporal}/api-${nombre}.mjs`;
  await build({
    stdin: { contents: "export * from './services/api'; export * as promos from './services/promotionsApi';", resolveDir: raiz, loader: 'ts' },
    bundle: true, format: 'esm', platform: 'node', outfile: salida, logLevel: 'error', nodePaths: [`${raiz}node_modules`],
    define: { 'import.meta.env': JSON.stringify({ VITE_SUPABASE_URL: url, VITE_SUPABASE_ANON_KEY: 'clave-anon-de-prueba' }) },
    banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" },
  });
  return import(`${pathToFileURL(salida).href}?${Date.now()}`);
}

let bien = 0;
const fallos = [];
async function caso(nombre, fn) {
  try { await fn(); bien++; } catch (e) { fallos.push(`${nombre} : ${e.message}`); }
}
const igual = (a, b, que) => { if (a !== b) throw new Error(`${que} : esperado ${b}, obtenido ${a}`); };
const falla = async (promesa, patron) => {
  try { await promesa; } catch (e) { if (patron.test(e.message)) return; throw new Error(`error inesperado : ${e.message}`); }
  throw new Error(`debía fallar con ${patron}`);
};

const { s, url } = await escuchar({});
const { api, promos } = await cargarApi(url, 'base');
const estado = async () => (await fetch(`${url}/__estado`)).json();
const costeno = uid('prod:COSTEÑO'), papas = uid('ing:papas');
const linea = (extra = {}) => ({ produitRef: costeno, nom_produit: 'COSTEÑO', prix_unitaire: 40000, quantite: 1, excluded_ingredients: [], commentaire: '', estado: 'en_attente', ...extra });
let mesa, pedido, cliente;

await caso('contenido del sitio (leer, upsert)', async () => {
  const c = await api.getSiteContent();
  igual((await api.updateSiteContent(c)).navigation.brand, c.navigation.brand, 'marca');
});
await caso('horarios (leer, upsert por day_of_week)', async () => {
  const h = await api.getOnlineOrderingSchedules();
  h.monday.closed = true;
  igual((await api.updateOnlineOrderingSchedules(h)).monday.closed, true, 'lunes');
  igual((await estado()).online_ordering_schedules.length, 7, 'filas');
});
await caso('carta: productos, categorías, ingredientes, destacados', async () => {
  igual((await api.getProducts()).length, 12, 'productos');
  igual((await api.getCategories()).length, 3, 'categorías');
  igual((await api.getBestSellerProducts()).length, 3, 'destacados');
  igual((await api.getProductById(costeno)).recipe.length > 0, true, 'receta');
});
await caso('mesas (crear, modificar, borrar)', async () => {
  const t = await api.createTable({ nom: 'Mesa 9', capacite: 2 });
  igual((await api.updateTable(t.id, { capacite: 3 })).capacite, 3, 'capacidad');
  await api.deleteTable(t.id);
  mesa = (await api.getTables())[0];
});
await caso('mesa: abrir, añadir, enviar a cocina, lista, servida, cobrar', async () => {
  pedido = await api.createOrGetOrderByTableId(mesa.id, { couverts: 2 });
  pedido = await api.updateOrder(pedido.id, { items: [linea({ id: 'local-1' })] });
  igual(pedido.items.length, 1, 'líneas');
  pedido = await api.updateOrder(pedido.id, { items: [{ ...pedido.items[0], quantite: 2 }] });
  await api.sendOrderToKitchen(pedido.id);
  igual((await api.getKitchenOrders()).length, 1, 'tickets');
  igual((await api.markOrderAsReady(pedido.id)).estado_cocina, 'listo', 'estado');
  await api.markOrderAsServed(pedido.id);
  igual((await api.finalizeOrder(pedido.id, 'efectivo')).statut, 'finalisee', 'cierre');
  igual((await estado()).sales.length > 0, true, 'ventas');
});
await caso('mesa sin enviar: anular', async () => {
  const p = await api.createOrGetOrderByTableId(mesa.id, { couverts: 1 });
  await api.cancelUnsentTableOrder(p.id);
  igual((await api.getTables())[0].statut, 'libre', 'mesa');
});
await caso('pedido en línea (createOrder), validar, entregar', async () => {
  cliente = await api.createOrder({
    order_type: 'pedir_en_linea', status: 'pendiente_validacion', total: 48000, subtotal: 48000, receipt_url: 'https://res.cloudinary.com/x/r.png',
    client_name: 'Cliente Prueba', client_phone: '3000000000', client_address: 'Calle 1', items: [linea()],
  });
  igual((await api.getCustomerOrderStatus(cliente.id)).items.length, 1, 'líneas');
  igual((await api.getTakeawayOrders()).pending.length, 1, 'pendientes');
  // Sin confirmar el pago no sale a cocina.
  for (const pago of [undefined, { method: 'transferencia', received: false }]) await falla(api.validateTakeawayOrder(cliente.id, pago), /Confirma el pago/);
  igual((await api.getTakeawayOrders()).pending.length, 1, 'sigue pendiente');
  const validado = await api.validateTakeawayOrder(cliente.id, { method: 'transferencia', received: true });
  igual([validado.estado_cocina, validado.payment_status].join(), 'recibido,paid', 'cocina y pago');
  await api.markOrderAsReady(cliente.id);
  igual((await api.getTakeawayOrders()).ready.length, 1, 'listos');
  igual((await api.markTakeawayAsDelivered(cliente.id)).estado_cocina, 'entregada', 'entrega');
});
await caso('disparador: total = subtotal - descuento', async () => {
  const o = await api.submitCustomerOrder({ items: [linea()], subtotal: 40000, total_discount: 5000 });
  igual(o.total, 35000, 'total');
});
await caso('panel, informes e historial', async () => {
  await api.getDashboardStats('month');
  await api.getNotificationCounts();
  await api.generateDailyReport();
  await api.getSalesByProduct();
  igual((await api.getSalesHistory()).length > 0, true, 'historial');
  igual((await api.getFinalizedOrders()).length, 2, 'finalizados');
});
await caso('administración: categorías, ingredientes, productos', async () => {
  const c = await api.createCategory({ nom: 'Ensayo' });
  await api.updateCategory(c.id, { nom: 'Ensayo 2' });
  const i = await api.createIngredient({ nom: 'Ensayo', unite: 'kg', stock_minimum: 1 });
  await api.updateIngredient(i.id, { stock_minimum: 2 });
  igual((await api.resupplyIngredient(i.id, 2, 1000)).stock_actuel, 2, 'existencias');
  const base = { nom_produit: 'Ensayo', prix_vente: 1000, categoria_id: c.id, estado: 'disponible', recipe: [{ ingredient_id: i.id, qte_utilisee: 1 }], is_best_seller: false, best_seller_rank: null };
  const p = await api.addProduct(base);
  const q = await api.createProduct({ ...base, nom_produit: 'Ensayo B' });
  igual((await api.updateProduct(p.id, { estado: 'agotado_temporal', recipe: [] })).estado, 'agotado_temporal', 'agotado');
  igual((await api.deleteIngredient(i.id)).success, false, 'ingrediente usado');
  await api.deleteProduct(p.id);
  await api.deleteProduct(q.id);
  await api.deleteCategory(c.id);
  igual((await api.deleteIngredient(i.id)).success, true, 'ingrediente libre');
  igual((await estado()).ingredients.find(x => x.id === papas) !== undefined, true, 'papas');
});
await caso('promociones (crear, leer, cambiar, usos, borrar)', async () => {
  const p = await promos.createPromotion({ name: 'Ensayo', type: 'promo_code', status: 'active', priority: 1, discount: { promo_code: 'ENSAYO', discount_type: 'fixed_amount', discount_value: 1, applies_to: 'total' }, conditions: {}, visuals: {} });
  await promos.fetchPromotions();
  await promos.fetchActivePromotions();
  igual((await promos.fetchPromotionById(p.id)).name, 'Ensayo', 'promo');
  igual((await promos.fetchPromotionByCode('ENSAYO')).id, p.id, 'código');
  await promos.updatePromotionStatus(p.id, 'inactive');
  await promos.fetchPromotionUsages(p.id);
  await promos.deletePromotion(p.id);
});
await caso('ningún error callado de la base en el recorrido normal', async () => {
  const e = (await estado())._errores;
  igual(e.map(x => `${x.metodo} ${x.ruta} ${x.message}`).join(' | '), '', 'errores');
});
await caso('api.addOrderItems: añade a un pedido abierto y se niega si ya se cobró', async () => {
  const p = await api.createOrGetOrderByTableId(mesa.id, { couverts: 1 });
  igual((await api.addOrderItems(p.id, [linea()])).items.length, 1, 'líneas');
  await falla(api.addOrderItems(cliente.id, [linea()]), /ya fue cobrado/);
});
await caso('columna desconocida rechazada en orders y order_items', async () => {
  for (const [tabla, cuerpo] of [['orders', { client_name: 'x' }], ['order_items', { produitRef: 'x' }]]) {
    const r = await fetch(`${url}/rest/v1/${tabla}`, { method: 'POST', body: JSON.stringify(cuerpo) });
    igual(r.status, 400, tabla);
    igual((await r.json()).code, 'PGRST204', tabla);
  }
});
await caso('falso Cloudinary y reinicio', async () => {
  const f = new FormData();
  f.append('file', new Blob(['x']), 'r.png');
  const r = await (await fetch(`${url}/v1_1/pruebas-ficticio/auto/upload`, { method: 'POST', body: f })).json();
  igual(r.secure_url.startsWith('https://res.cloudinary.com/'), true, 'url');
  await fetch(`${url}/__reset`, { method: 'POST' });
  igual((await estado()).orders.length, 0, 'pedidos');
});
s.close();

const sin = await escuchar({ sinSelectedExtras: true, cartaV3: true });
const otra = (await cargarApi(sin.url, 'sin-extras')).api;
await caso('carta v3: 18 productos', async () => igual((await otra.getProducts()).length, 18, 'productos'));
await caso('sin selected_extras: la lectura se repliega', async () => { await otra.getKitchenOrders(); await otra.createOrder({ items: [linea()] }); });
sin.s.close();

const nueva = await escuchar({ sinSelectedExtras: true });
const fria = (await cargarApi(nueva.url, 'sin-extras-fria')).api;
await caso('sin selected_extras y sin lectura previa: createOrder falla (comportamiento de api.ts)', async () =>
  falla(fria.createOrder({ items: [linea()] }), /selected_extras/));
nueva.s.close();

// Página del cliente: su propio módulo de red y de cuentas, si ya existe.
if (existsSync(`${raiz}cliente/base.js`)) {
  const web = await escuchar({ cartaV3: true });
  const salidaWeb = `${temporal}/cliente.mjs`;
  await build({
    stdin: { contents: "export * from './cliente/base.js'; export * from './cliente/carta-base.js'; export * from './cliente/cuentas.js';", resolveDir: raiz },
    bundle: true, format: 'esm', platform: 'node', outfile: salidaWeb, logLevel: 'error',
    define: { 'import.meta.env': JSON.stringify({ VITE_SUPABASE_URL: web.url, VITE_SUPABASE_ANON_KEY: 'x' }) },
  });
  const c = await import(`${pathToFileURL(salidaWeb).href}?${Date.now()}`);
  await caso('página del cliente: carta unida, ajustes, pedido con dúo y domicilio, relectura', async () => {
    const filas = await c.leerProductos(), platos = c.une(filas);
    igual(Object.keys(platos).length, 17, 'platos unidos');
    igual((await c.leerAjustes()).llave, 'LLAVE-DE-PRUEBA-0000', 'llave');
    const regalos = filas.map(f => ({ producto: f.id, nombre: f.nom_produit, precio: f.prix_vente }));
    const d = c.desglosa({ car: [{ id: 'duo', q: 1, sin: [], ex: [] }, { id: 'aros', q: 1, sin: [], ex: [] }], modo: 'dom', cupon: '', ahora: Date.now(), precio: id => platos[id].p, promociones: await c.leerPromociones(), regalos }, id => platos[id]);
    const pedido = { id: c.nuevoId(), nombre: 'Prueba', telefono: '3009998877', direccion: 'Calle 1', entrega: 'domicilio', formulas: ['duo'], total_visto: d.total,
      lineas: d.items.map(i => ({ produit_id: i.produit_id, quantite: i.quantite, extras: [], excluded_ingredients: [], commentaire: null })) };
    igual((await c.crearPedido(pedido)).ok, true, 'pedido');
    igual((await c.crearPedido(pedido)).repetido, true, 'repetir no duplica');
    igual((await c.leerPedido(pedido.id)).total, d.total, 'total');
    const e = await (await fetch(`${web.url}/__estado`)).json();
    igual(e.orders.length, 1, 'pedidos');
    igual(e.order_items.length, d.items.length + (d.cuenta.regalo ? 1 : 0), 'líneas');
    await fetch(`${web.url}/__reset`, { method: 'POST' });
  });
  await caso('funciones públicas: promociones sin código, validar, pedir y seguir', async () => {
    const rpc = async (f, x) => { const r = await fetch(`${web.url}/rest/v1/rpc/${f}`, { method: 'POST', body: JSON.stringify(x) }); if (!r.ok) throw new Error(`${f} ${r.status}`); return r.json(); };
    const lista = await rpc('promociones_publicas', {});
    igual(lista.length, 3, 'promociones'); igual(/BIENVENIDO|max_uses|usage/.test(JSON.stringify(lista)), false, 'código a la vista');
    igual((await rpc('validar_codigo', { codigo: 'bienvenido', telefono: '3001112233' })).ok, true, 'código');
    const pedido = { id: c.nuevoId(), nombre: 'Prueba', telefono: '3001112233', direccion: 'Calle 1', entrega: 'domicilio', codigo: 'BIENVENIDO', lineas: [{ produit_id: uid('prod:COSTEÑO'), quantite: 2, excluded_ingredients: ['Maní'] }] };
    igual((await rpc('crear_pedido', { pedido: { ...pedido, total_visto: 1 } })).motivo, 'total', 'total distinto');
    const r = await rpc('crear_pedido', { pedido: { ...pedido, total_visto: 81000 } });
    igual(`${r.ok} ${r.total} ${r.regalo?.nombre}`, 'true 81000 Papas Parisina', 'pedido');
    igual((await rpc('crear_pedido', { pedido })).repetido, true, 'repetido');
    igual((await rpc('leer_pedido', { p_id: pedido.id })).total, 81000, 'seguimiento');
    igual((await rpc('validar_codigo', { codigo: 'BIENVENIDO', telefono: '+57 300 111 2233' })).ok, false, 'segundo uso');
    igual((await rpc('crear_pedido', { pedido: { ...pedido, id: c.nuevoId(), codigo: '', pago: 'efectivo' } })).motivo, 'pago', 'efectivo');
    const e = await (await fetch(`${web.url}/__estado`)).json();
    igual(e.promotion_usages.length, 3, 'usos'); igual(e.promotions.find(p => p.name === 'Bienvenida').usage_count, 1, 'contador');
  });
  web.s.close();
}

console.log(`${bien} correctos, ${fallos.length} fallidos`);
for (const f of fallos) console.log('FALLA', f);
if (fallos.length) for (const a of avisos.slice(-8)) console.log('aviso', a.slice(0, 200));
process.exit(fallos.length ? 1 : 0);

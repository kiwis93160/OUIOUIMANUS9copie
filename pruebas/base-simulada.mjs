// Base simulada: un trozo de PostgREST y un Cloudinary falso, en memoria, solo en 127.0.0.1.
// Uso: node pruebas/base-simulada.mjs [--carta-v3] [--sin-selected-extras] [--puerto=54329] [--silencio]
import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { crearDatos } from './datos-ficticios.mjs';
import { crearFunciones } from './funciones-simuladas.mjs';

const ahora = () => new Date().toISOString();

// Columnas según services/api.ts, types/, migrations/ y lo comprobado en la base real. Valor = valor por defecto.
const ESQUEMA = {
  roles: { id: randomUUID, name: null, pin: null, permissions: null },
  categories: { id: randomUUID, nom: null },
  ingredients: { id: randomUUID, nom: null, unite: null, stock_minimum: 0, stock_actuel: 0, prix_unitaire: 0 },
  products: {
    id: randomUUID, nom_produit: null, description: null, prix_vente: 0, categoria_id: null, estado: 'disponible',
    image: null, is_best_seller: false, best_seller_rank: null, extras: null, allow_ingredient_removal_extra: false,
  },
  product_recipes: { id: randomUUID, product_id: null, ingredient_id: null, qte_utilisee: 0 },
  restaurant_tables: { id: randomUUID, nom: null, capacite: 0, statut: 'libre', commande_id: null, couverts: null },
  orders: {
    id: randomUUID, type: null, table_id: null, table_nom: null, couverts: null, statut: null, estado_cocina: 'no_enviado',
    date_creation: ahora, date_envoi_cuisine: null, date_listo_cuisine: null, date_servido: null, payment_status: 'unpaid',
    total: 0, profit: null, payment_method: null, payment_receipt_url: null, client_nom: null, client_telephone: null,
    client_adresse: null, receipt_url: null, promotions: null, subtotal: null, total_discount: null, promo_code: null,
    applied_promotions: null, domicilio: 0, paga_con: null, numero: null,
  },
  order_items: {
    id: randomUUID, order_id: null, produit_id: null, nom_produit: null, prix_unitaire: 0, quantite: 1,
    excluded_ingredients: null, commentaire: null, estado: 'en_attente', date_envoi: null, preparacion: null, selected_extras: () => [],
  },
  sales: {
    id: randomUUID, order_id: null, product_id: null, product_name: null, category_id: null, category_name: null,
    quantity: 0, unit_price: 0, total_price: 0, unit_cost: 0, total_cost: 0, profit: 0, payment_method: null, sale_date: ahora,
  },
  purchases: { id: randomUUID, ingredient_id: null, quantite_achetee: 0, prix_total: 0, date_achat: ahora },
  site_content: { id: null, content: null, updated_at: ahora },
  online_ordering_schedules: {
    id: randomUUID, day_of_week: null, start_time: null, end_time: null, closed: false, created_at: ahora, updated_at: ahora,
  },
  promotions: {
    id: randomUUID, name: null, description: null, type: null, status: 'inactive', priority: 0, discount: null,
    conditions: null, visuals: null, usage_count: 0, created_at: ahora, updated_at: ahora,
  },
  promotion_usages: { id: randomUUID, promotion_id: null, order_id: null, customer_phone: null, discount_amount: 0, applied_at: ahora },
  role_logins: { id: randomUUID, role_id: null, login_at: ahora },
};

// Relaciones que se pueden anidar en `select`.
const RELACIONES = {
  orders: { order_items: { tabla: 'order_items', propia: 'id', ajena: 'order_id', varios: true } },
  products: { product_recipes: { tabla: 'product_recipes', propia: 'id', ajena: 'product_id', varios: true } },
  role_logins: { roles: { tabla: 'roles', propia: 'role_id', ajena: 'id', varios: false } },
};

// Como en la base real (on delete cascade): se borran con su fila principal.
const CASCADA = { products: [['product_recipes', 'product_id']], ingredients: [['product_recipes', 'ingredient_id']], orders: [['order_items', 'order_id'], ['sales', 'order_id']] };

const COLUMNAS_UUID = new Set([
  'id', 'order_id', 'produit_id', 'product_id', 'ingredient_id', 'categoria_id', 'table_id', 'commande_id', 'role_id', 'promotion_id',
]);
const esUuid = v => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(v));
const esColumnaUuid = (tabla, col) => tabla !== 'site_content' && COLUMNAS_UUID.has(col);

// Copia del disparador real de `orders` (antes de insertar y de modificar).
const DISPARADORES = {
  orders: fila => {
    if (fila.subtotal !== null && fila.total_discount === null) fila.total_discount = 0;
    if (fila.subtotal !== null && fila.total_discount !== null) fila.total = fila.subtotal - fila.total_discount;
  },
};

class ErrorRest extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

/** Corta por comas sin entrar en paréntesis ni comillas. */
function cortar(texto) {
  const partes = [];
  let nivel = 0, comillas = false, actual = '';
  for (const c of texto) {
    if (c === '"') comillas = !comillas;
    if (!comillas && c === '(') nivel++;
    if (!comillas && c === ')') nivel--;
    if (c === ',' && !nivel && !comillas) { partes.push(actual); actual = ''; }
    else actual += c;
  }
  partes.push(actual);
  return partes.map(p => p.trim()).filter(Boolean);
}
const sinComillas = v => v.replace(/^"([\s\S]*)"$/, '$1');

export function crearServidor({ cartaV3 = false, sinSelectedExtras = false, silencio = true } = {}) {
  const esquema = Object.fromEntries(Object.entries(ESQUEMA).map(([t, c]) => [t, { ...c }]));
  if (sinSelectedExtras) delete esquema.order_items.selected_extras;

  let db, subidas, errores, peticiones, funciones;
  const reiniciar = () => {
    db = crearDatos({ cartaV3 });
    subidas = []; errores = []; peticiones = [];
    funciones = crearFunciones({ tablas: () => db, inserta: (tabla, datos) => { const f = nueva(tabla, datos); db[tabla].push(f); return f; } });
  };
  const columnaInexistente = (tabla, col) => new ErrorRest(400, '42703', `column ${tabla}.${col} does not exist`);

  function proyectar(tabla, fila, select) {
    const salida = {};
    for (const parte of cortar(select || '*')) {
      if (parte === '*') {
        for (const col of Object.keys(esquema[tabla])) salida[col] = fila[col] ?? null;
        continue;
      }
      const anidada = parte.match(/^(?:(\w+):)?(\w+)(?:!\w+)?\s*\(([\s\S]*)\)$/);
      if (anidada) {
        const [, alias, nombre, dentro] = anidada;
        const rel = RELACIONES[tabla]?.[nombre];
        if (!rel) throw new ErrorRest(400, 'PGRST200', `Could not find a relationship between '${tabla}' and '${nombre}' in the schema cache`);
        const hijos = db[rel.tabla].filter(h => h[rel.ajena] === fila[rel.propia]).map(h => proyectar(rel.tabla, h, dentro));
        // Sin filas hijas, se validan igualmente las columnas pedidas.
        if (!hijos.length && fila.__vacia) proyectar(rel.tabla, { __vacia: true }, dentro);
        salida[alias ?? nombre] = rel.varios ? hijos : hijos[0] ?? null;
        continue;
      }
      const [a, b] = parte.split(':');
      const col = (b ?? a).trim();
      if (!(col in esquema[tabla])) throw columnaInexistente(tabla, col);
      salida[a.trim()] = fila[col] ?? null;
    }
    return salida;
  }

  const comparable = v => {
    if (typeof v === 'number') return v;
    if (/^\d{4}-\d\d-\d\d/.test(v)) return Date.parse(v);
    return v !== '' && !Number.isNaN(Number(v)) ? Number(v) : String(v);
  };

  function condicion(tabla, col, expr) {
    if (!(col in esquema[tabla])) throw columnaInexistente(tabla, col);
    const negada = expr.startsWith('not.');
    const [op, ...resto] = (negada ? expr.slice(4) : expr).split('.');
    const valor = resto.join('.');
    const lista = op === 'in' ? cortar(valor.replace(/^\(|\)$/g, '')).map(sinComillas) : null;
    if (esColumnaUuid(tabla, col) && op !== 'is') {
      const malo = (lista ?? [valor]).find(v => !esUuid(v));
      if (malo !== undefined) throw new ErrorRest(400, '22P02', `invalid input syntax for type uuid: "${malo}"`);
    }
    const prueba = fila => {
      const v = fila[col] ?? null;
      if (op === 'is') return valor === 'null' ? v === null : String(v) === valor;
      if (v === null) return false;
      switch (op) {
        case 'eq': return String(v) === valor;
        case 'neq': return String(v) !== valor;
        case 'in': return lista.includes(String(v));
        case 'gt': return comparable(v) > comparable(valor);
        case 'gte': return comparable(v) >= comparable(valor);
        case 'lt': return comparable(v) < comparable(valor);
        case 'lte': return comparable(v) <= comparable(valor);
        case 'like':
        case 'ilike': {
          const patron = valor.split(/[*%]/).map(s => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*');
          return new RegExp(`^${patron}$`, op === 'ilike' ? 'i' : '').test(String(v));
        }
        default: throw new ErrorRest(400, 'PGRST100', `operador no simulado: ${op}`);
      }
    };
    return negada ? f => !prueba(f) : prueba;
  }

  /** Filtro compuesto: or=(a.eq.1,and(b.gte.2,c.is.null)) */
  function arbol(tabla, modo, texto) {
    const ramas = cortar(texto.slice(1, -1)).map(rama => {
      const [, dentro, resto] = rama.match(/^(and|or)(\([\s\S]*\))$/) ?? [];
      return dentro ? arbol(tabla, dentro, resto) : condicion(tabla, rama.slice(0, rama.indexOf('.')), rama.slice(rama.indexOf('.') + 1));
    });
    return modo === 'or' ? f => ramas.some(p => p(f)) : f => ramas.every(p => p(f));
  }

  const RESERVADOS = new Set(['select', 'order', 'limit', 'offset', 'on_conflict', 'columns', 'apikey']);

  function filtrar(tabla, params) {
    const filtros = [...params].filter(([k]) => !RESERVADOS.has(k)).map(([k, v]) => (k === 'or' || k === 'and' ? arbol(tabla, k, v) : condicion(tabla, k, v)));
    return db[tabla].filter(f => filtros.every(p => p(f)));
  }

  function ordenar(tabla, filas, orden) {
    if (!orden) return filas;
    const claves = orden.split(',').map(trozo => {
      const [col, ...mods] = trozo.split('.');
      if (!(col in esquema[tabla])) throw columnaInexistente(tabla, col);
      const desc = mods.includes('desc');
      const nulosPrimero = mods.includes('nullsfirst') || (desc && !mods.includes('nullslast'));
      return { col, desc, nulosPrimero };
    });
    return [...filas].sort((a, b) => {
      for (const { col, desc, nulosPrimero } of claves) {
        const x = a[col] ?? null, y = b[col] ?? null;
        if (x === y) continue;
        if (x === null) return nulosPrimero ? -1 : 1;
        if (y === null) return nulosPrimero ? 1 : -1;
        const r = typeof x === 'number' ? x - y : String(x).localeCompare(String(y), 'es');
        if (r) return desc ? -r : r;
      }
      return 0;
    });
  }

  function validarEscritura(tabla, datos, columnas = []) {
    for (const col of [...columnas, ...Object.keys(datos)]) {
      if (!(col in esquema[tabla])) {
        throw new ErrorRest(400, 'PGRST204', `Could not find the '${col}' column of '${tabla}' in the schema cache`);
      }
    }
    for (const [col, v] of Object.entries(datos)) {
      if (esColumnaUuid(tabla, col) && v !== null && !esUuid(v)) {
        throw new ErrorRest(400, '22P02', `invalid input syntax for type uuid: "${v}"`);
      }
    }
    if (tabla === 'order_items') {
      if (datos.order_id !== undefined && !db.orders.some(o => o.id === datos.order_id)) {
        throw new ErrorRest(409, '23503', 'insert or update on table "order_items" violates foreign key constraint');
      }
      if ('selected_extras' in datos && datos.selected_extras === null) {
        throw new ErrorRest(400, '23502', 'null value in column "selected_extras" violates not-null constraint');
      }
    }
  }

  const nueva = (tabla, datos) => {
    const fila = {};
    for (const [col, def] of Object.entries(esquema[tabla])) {
      fila[col] = col in datos ? datos[col] : typeof def === 'function' ? def() : def;
    }
    DISPARADORES[tabla]?.(fila);
    return fila;
  };

  const modificar = (tabla, fila, datos) => {
    Object.assign(fila, datos, 'updated_at' in esquema[tabla] ? { updated_at: ahora() } : {});
    DISPARADORES[tabla]?.(fila);
  };

  function insertar(tabla, cuerpo, { columnas, fusionar, conflicto }) {
    const lote = Array.isArray(cuerpo) ? cuerpo : [cuerpo];
    lote.forEach(d => validarEscritura(tabla, d, columnas)); // todo o nada
    const claves = conflicto ? conflicto.split(',') : 'id' in esquema[tabla] ? ['id'] : [];
    return lote.map(datos => {
      const existente = claves.length && claves.every(k => datos[k] !== undefined)
        ? db[tabla].find(f => claves.every(k => f[k] === datos[k]))
        : undefined;
      if (existente) {
        if (!fusionar) throw new ErrorRest(409, '23505', `duplicate key value violates unique constraint "${tabla}_pkey"`);
        modificar(tabla, existente, datos);
        return existente;
      }
      const fila = nueva(tabla, datos);
      db[tabla].push(fila);
      return fila;
    });
  }

  reiniciar();

  const leerCuerpo = req => new Promise((ok, mal) => {
    const trozos = [];
    req.on('data', t => trozos.push(t));
    req.on('end', () => ok(Buffer.concat(trozos)));
    req.on('error', mal);
  });

  const CORS = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET,HEAD,POST,PATCH,PUT,DELETE,OPTIONS',
    'Access-Control-Expose-Headers': 'Content-Range',
  };
  const responder = (res, status, cuerpo, extra = {}) => {
    const texto = cuerpo === undefined ? '' : JSON.stringify(cuerpo);
    res.writeHead(status, { ...CORS, 'Content-Type': 'application/json; charset=utf-8', ...extra });
    res.end(texto);
  };

  async function rest(req, res, url, tabla) {
    const prefer = String(req.headers.prefer ?? '');
    const objeto = String(req.headers.accept ?? '').includes('vnd.pgrst.object+json');
    const params = url.searchParams;
    const select = params.get('select');
    const texto = (await leerCuerpo(req)).toString('utf8');
    let cuerpo = null;
    try { cuerpo = texto ? JSON.parse(texto) : null; } catch { throw new ErrorRest(400, 'PGRST102', 'Empty or invalid json'); }

    if (tabla.startsWith('rpc/')) { // solo las funciones que la aplicación puede llamar, de migrations/v3_seguridad.sql
      const f = Object.hasOwn(funciones, tabla.slice(4)) ? funciones[tabla.slice(4)] : null;
      if (!f) throw new ErrorRest(404, 'PGRST202', `Could not find the function public.${tabla.slice(4)} in the schema cache`);
      return responder(res, 200, f(cuerpo ?? {}));
    }
    if (!esquema[tabla]) throw new ErrorRest(404, '42P01', `relation "public.${tabla}" does not exist`);
    if (select) proyectar(tabla, { __vacia: true }, select); // valida aunque no haya filas

    let filas, status = 200;
    if (req.method === 'GET' || req.method === 'HEAD') {
      filas = ordenar(tabla, filtrar(tabla, params), params.get('order'));
      const total = filas.length;
      const desde = Number(params.get('offset') ?? 0);
      filas = filas.slice(desde, params.has('limit') ? desde + Number(params.get('limit')) : undefined);
      if (prefer.includes('count=')) res.setHeader('Content-Range', `${desde}-${desde + filas.length - 1}/${total}`);
    } else if (req.method === 'POST') {
      const columnas = params.get('columns')?.split(',').map(sinComillas);
      filas = insertar(tabla, cuerpo, { columnas, fusionar: prefer.includes('merge-duplicates'), conflicto: params.get('on_conflict') });
      status = 201;
    } else if (req.method === 'PATCH') {
      validarEscritura(tabla, cuerpo);
      filas = filtrar(tabla, params);
      filas.forEach(f => modificar(tabla, f, cuerpo));
    } else if (req.method === 'DELETE') {
      filas = filtrar(tabla, params);
      db[tabla] = db[tabla].filter(f => !filas.includes(f));
      for (const [hija, col] of CASCADA[tabla] ?? []) db[hija] = db[hija].filter(h => !filas.some(f => f.id === h[col]));
    } else {
      throw new ErrorRest(405, 'PGRST105', 'método no permitido');
    }

    const devuelve = req.method === 'GET' || req.method === 'HEAD' || prefer.includes('return=representation');
    if (!devuelve) return responder(res, req.method === 'POST' ? 201 : 204);
    const salida = filas.map(f => proyectar(tabla, f, select));
    if (objeto) {
      if (salida.length !== 1) throw new ErrorRest(406, 'PGRST116', 'JSON object requested, multiple (or no) rows returned');
      return responder(res, status, salida[0]);
    }
    return responder(res, status, salida);
  }

  async function cloudinaryFalso(req, res, nube) {
    const datos = await leerCuerpo(req);
    const carpeta = datos.toString('latin1').match(/name="folder"\r\n\r\n([^\r]*)/)?.[1] ?? '';
    const n = subidas.length + 1;
    const url = `https://res.cloudinary.com/${nube}/image/upload/v1/${carpeta ? `${carpeta}/` : ''}prueba-${n}.png`;
    subidas.push({ url, carpeta, bytes: datos.length });
    responder(res, 200, { secure_url: url, url, public_id: `prueba-${n}`, resource_type: 'image', format: 'png', bytes: datos.length, created_at: ahora() });
  }

  const servidor = createServer(async (req, res) => {
    let url;
    try {
      url = new URL(req.url, 'http://127.0.0.1');
      if (req.method === 'OPTIONS') {
        return responder(res, 204, undefined, { 'Access-Control-Allow-Headers': req.headers['access-control-request-headers'] ?? '*' });
      }
      if (url.pathname === '/__reset' && req.method === 'POST') { reiniciar(); return responder(res, 200, { ok: true }); }
      if (url.pathname === '/__estado') return responder(res, 200, { ...db, _subidas: subidas, _errores: errores, _peticiones: peticiones });
      const subida = url.pathname.match(/^\/v1_1\/([^/]+)\/(?:auto|image|raw|video)\/upload$/);
      if (subida && req.method === 'POST') return await cloudinaryFalso(req, res, subida[1]);
      if (url.pathname.startsWith('/rest/v1/')) {
        peticiones.push(`${req.method} ${url.pathname.slice(9)}`);
        if (peticiones.length > 500) peticiones.shift();
        return await rest(req, res, url, decodeURIComponent(url.pathname.slice(9)));
      }
      responder(res, 404, { message: 'ruta no simulada' });
    } catch (error) {
      const status = error.status ?? 500;
      const detalle = { code: error.code ?? 'XX000', details: null, hint: null, message: error.message };
      if (status !== 406) {
        errores.push({ metodo: req.method, ruta: url?.pathname, ...detalle });
        if (!silencio) console.error(`${status} ${req.method} ${url?.pathname} : ${error.message}`);
      }
      responder(res, status, detalle);
    }
  });
  servidor.on('upgrade', (_req, socket) => socket.destroy()); // sin tiempo real
  return servidor;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const puerto = Number(args.find(a => a.startsWith('--puerto='))?.split('=')[1] ?? 54329);
  const cartaV3 = args.includes('--carta-v3');
  const sinSelectedExtras = args.includes('--sin-selected-extras');
  crearServidor({ cartaV3, sinSelectedExtras, silencio: args.includes('--silencio') }).listen(puerto, '127.0.0.1', () => {
    console.log(`Base simulada en http://127.0.0.1:${puerto}${cartaV3 ? ' (carta v3)' : ''}${sinSelectedExtras ? ' (sin selected_extras)' : ''}`);
  });
}

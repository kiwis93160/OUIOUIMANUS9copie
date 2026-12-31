// Datos para la base simulada. Nombres de productos y categorías como en la base real;
// precios de la carta actual, existencias, recetas y códigos inventados.
import { createHash } from 'node:crypto';

/** uuid estable (versión 4) a partir de un nombre, para que los ensayos sean repetibles. */
export const uid = nombre => {
  const h = createHash('sha1').update(`ouioui-pruebas:${nombre}`).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
};

// Códigos inventados, solo para la base simulada (ver LEEME.md).
export const ROLES_PRUEBA = [
  { nombre: 'Admin', pin: '100001', inicio: '/dashboard', paginas: 'todas' },
  { nombre: 'Mesero', pin: '200002', inicio: '/ventes', paginas: ['/ventes', '/para-llevar'], mira: ['/cocina'] },
  { nombre: 'Cocina', pin: '300003', inicio: '/cocina', paginas: ['/cocina'], mira: ['/ventes'] },
  { nombre: 'Caja', pin: '400004', inicio: '/para-llevar', paginas: ['/dashboard', '/para-llevar', '/ventes', '/resume-ventes'] },
];

const PAGINAS = ['/dashboard', '/para-llevar', '/ventes', '/cocina', '/site-customizer', '/produits', '/ingredients', '/promotions', '/resume-ventes'];

const INGREDIENTES = [
  // clave, nombre, unidad, existencias, mínimo, precio por unidad de existencias
  ['tortilla', 'Tortilla', 'unite', 200, 40, 900],
  ['papas', 'Papas a la francesa', 'kg', 40, 8, 9000],
  ['salsa', 'Salsa queso fondu', 'L', 15, 3, 18000],
  ['pollo', 'Pollo marinado', 'kg', 20, 4, 19000],
  ['apanado', 'Pollo apanado', 'kg', 10, 2, 22000],
  ['carne', 'Carne molida', 'kg', 12, 3, 24000],
  ['cerdo', 'Cerdo BBQ', 'kg', 10, 2, 21000],
  ['butifarra', 'Butifarra', 'kg', 5, 1, 23000],
  ['tocineta', 'Tocineta ahumada', 'kg', 6, 1, 32000],
  ['maiz', 'Maíz dulce', 'kg', 8, 2, 9000],
  ['cebolla', 'Cebolla caramelizada', 'kg', 6, 1, 8000],
  ['champinon', 'Champiñón', 'kg', 4, 1, 16000],
  ['pimenton', 'Pimentón salteado', 'kg', 4, 1, 9000],
  ['nuggets', 'Nuggets vegetarianos', 'kg', 4, 1, 30000],
  ['aros', 'Aros de cebolla', 'unite', 200, 40, 400],
  ['coca', 'Coca-Cola 400 ml', 'unite', 80, 24, 2500],
  ['zero', 'Coca-Cola Zero 400 ml', 'unite', 60, 24, 2500],
];

const BASE_TACO = [['tortilla', 1], ['papas', 150], ['salsa', 80]];
const taco = (...extra) => [...BASE_TACO, ...extra];
const OUI = 'Los OUI';

// Los 12 productos de la base actual.
const PRODUCTOS = [
  ['COSTEÑO', OUI, 40000, taco(['pollo', 80], ['butifarra', 50], ['maiz', 30])],
  ['CRISPY', OUI, 35000, taco(['pollo', 70], ['apanado', 70], ['cebolla', 20], ['champinon', 20])],
  ['BACON CHEESE', OUI, 35000, taco(['carne', 110], ['tocineta', 40], ['cebolla', 20])],
  ['CHIQUI', OUI, 25000, taco(['maiz', 30], ['pollo', 70])],
  ['EUROPEO', OUI, 36000, taco(['pollo', 140], ['pimenton', 30], ['cebolla', 20])],
  ['PORKY', OUI, 31000, taco(['cerdo', 140], ['maiz', 30])],
  ['SUGAR', OUI, 30000, taco(['pollo', 70], ['cerdo', 70], ['cebolla', 20])],
  ['VEGGIE', OUI, 36000, taco(['nuggets', 120], ['pimenton', 30], ['champinon', 30])],
  ['BOWL PARIS', OUI, 30000, [['papas', 150], ['salsa', 80], ['pollo', 90]]],
  ['AROS DE CEBOLLA x8', 'Entradas', 14000, [['aros', 8]]],
  ['COCA-COLA', 'Bebidas', 5000, [['coca', 1]]],
  ['COCA-COLA ZERO', 'Bebidas', 5000, [['zero', 1]]],
];

// Precios de la sección 4 del plan (BOWL PARIS no cambia).
const PRECIOS_V3 = {
  'COSTEÑO': 43000, 'CRISPY': 37000, 'BACON CHEESE': 37000, 'CHIQUI': 27000, 'EUROPEO': 38000, 'PORKY': 33000,
  'SUGAR': 32000, 'VEGGIE': 38000, 'AROS DE CEBOLLA x8': 15000, 'COCA-COLA': 6000, 'COCA-COLA ZERO': 6000,
};

const NUEVOS_V3 = [
  ['Papas Parisina', 'Papas', 14000, []],
  ['Papas Quilla', 'Papas', 21000, []],
  ['Papas New York', 'Papas', 23000, []],
  ['Le salchipape', 'Papas', 32000, []],
  ['Nachos ouioui', 'Entradas', 15000, []],
  ['Rollos', 'Entradas', 18000, []],
];

const EXTRAS_TACO = [{
  name: 'Ponle más',
  options: [
    ['Tocineta ahumada', 6000, 'tocineta', 40],
    ['Pollo', 5000, 'pollo', 70],
    ['Champiñones', 4000, 'champinon', 30],
    ['Cebolla caramelizada', 3000, 'cebolla', 20],
  ].map(([name, price, ing, uso]) => ({ name, price, type: 'ingredient', ingredient_id: uid(`ing:${ing}`), ingredient_usage: uso })),
}];

// Las cuatro promociones de salida (como migrations/v3_promociones_iniciales.sql) y una apagada. Solo con la carta v3.
const promocion = (nombre, type, priority, conditions, discount, visuals = null, status = 'active') => ({ id: uid(`promo:${nombre}`), name: nombre, description: null, type, status, priority, conditions, discount, visuals, usage_count: 0 });
const PROMOCIONES_V3 = [
  promocion('2x1 en Chiqui', 'buy_x_get_y', 40, { buy_quantity: 2, get_quantity: 1, hours_of_day: { start: '18:00', end: '22:00' } }, { type: 'percentage', value: 100, applies_to: 'products', product_ids: [uid('prod:CHIQUI')] }, { badge_text: '2x1', banner_text: '2x1 en Chiqui de 6 a 10 p. m.' }),
  promocion('Domicilio gratis', 'free_shipping', 30, { min_order_amount: 60000 }, { type: 'percentage', value: 100, applies_to: 'shipping' }, { badge_text: 'Domicilio gratis', banner_text: 'Domicilio gratis desde $60.000' }),
  promocion('Papas Parisina de regalo', 'free_product', 20, { min_order_amount: 80000 }, { type: 'percentage', value: 100, applies_to: 'products', product_ids: [uid('prod:Papas Parisina')] }, { badge_text: 'Regalo', banner_text: 'Papas Parisina de regalo desde $80.000' }),
  promocion('Bienvenida', 'promo_code', 10, { promo_code: 'BIENVENIDO', max_uses_per_customer: 1 }, { type: 'fixed_amount', value: 5000, applies_to: 'total' }),
  promocion('Ensayo apagado', 'percentage', 0, {}, { type: 'percentage', value: 50, applies_to: 'total' }, null, 'inactive'),
];

export function crearDatos({ cartaV3 = false } = {}) {
  const ahora = new Date().toISOString();
  const categorias = ['Bebidas', 'Entradas', OUI, ...(cartaV3 ? ['Papas'] : [])];
  const lista = cartaV3
    ? [...PRODUCTOS.map(([n, c, p, r]) => [n, c, PRECIOS_V3[n] ?? p, r]), ...NUEVOS_V3]
    : PRODUCTOS;

  const products = lista.map(([nom, cat, prix], i) => ({
    id: uid(`prod:${nom}`),
    nom_produit: nom,
    description: `${nom} (dato de prueba)`,
    prix_vente: prix,
    categoria_id: uid(`cat:${cat}`),
    estado: 'disponible',
    image: null,
    is_best_seller: i < 3,
    best_seller_rank: i < 3 ? i + 1 : null,
    extras: cat === OUI ? EXTRAS_TACO : null,
    allow_ingredient_removal_extra: false,
  }));

  const product_recipes = lista.flatMap(([nom, , , receta]) =>
    receta.map(([ing, qte]) => ({ product_id: uid(`prod:${nom}`), ingredient_id: uid(`ing:${ing}`), qte_utilisee: qte })));

  const horario = { startTime: '00:00', endTime: '23:59' };
  const dias = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];

  return {
    roles: ROLES_PRUEBA.map(r => ({
      id: uid(`rol:${r.nombre}`),
      name: r.nombre,
      pin: r.pin,
      permissions: {
        ...Object.fromEntries(PAGINAS.map(p => [p, r.paginas === 'todas' || r.paginas.includes(p) ? 'editor' : r.mira?.includes(p) ? 'readonly' : 'none'])),
        '/pagos': r.paginas === 'todas' ? 'editor' : 'none',
        __home_page: r.inicio,
      },
    })),
    categories: categorias.map(nom => ({ id: uid(`cat:${nom}`), nom })),
    ingredients: INGREDIENTES.map(([clave, nom, unite, stock, min, prix]) => ({
      id: uid(`ing:${clave}`), nom, unite, stock_minimum: min, stock_actuel: stock, prix_unitaire: prix,
    })),
    products,
    product_recipes,
    restaurant_tables: [1, 2, 3, 4, 5, 6].map(n => ({
      id: uid(`mesa:${n}`), nom: `Mesa ${n}`, capacite: n > 4 ? 6 : 4, statut: 'libre', commande_id: null, couverts: null,
    })),
    online_ordering_schedules: dias.map(d => ({
      id: uid(`dia:${d}`), day_of_week: d, start_time: horario.startTime, end_time: horario.endTime, closed: false,
      created_at: ahora, updated_at: ahora,
    })),
    site_content: [{
      id: 'default',
      updated_at: ahora,
      content: {
        onlineOrdering: {
          schedule: { ...horario, weeklySchedule: Object.fromEntries(dias.map(d => [d, { ...horario, closed: false }])) },
          closedTitle: 'Pedidos en línea cerrados',
          closedSubtitle: 'Vuelve en nuestro horario.',
          supportPhoneNumber: '+57 300 000 0000',
          confirmationWhatsappNumber: '573000000000',
          reportWhatsappNumber: '573000000000',
          paymentKey: 'LLAVE-DE-PRUEBA-0000',
          paymentHolder: 'Titular de prueba',
          cashEnabled: false,
        },
      },
    }],
    orders: [],
    order_items: [],
    sales: [],
    purchases: [],
    promotions: cartaV3 ? PROMOCIONES_V3.map(p => ({ ...structuredClone(p), created_at: ahora, updated_at: ahora })) : [],
    promotion_usages: [],
    role_logins: [],
  };
}

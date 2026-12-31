import { supabase } from './supabaseClient';
import { normalizeCloudinaryImageUrl, resolveProductImageUrl } from './cloudinary';
import { clearRoleLoginsBefore, fetchRoleLoginsSince, logRoleLogin } from './roleLogins';

import {
  Table,
  Order,
  KitchenTicket,
  Product,
  Category,
  Ingredient,
  OrderItem,
  SelectedProductExtraOption,
  RecipeItem,
  DashboardStats,
  DashboardPeriod,
  SalesDataPoint,
  NotificationCounts,
  DailyReport,
  SoldProduct,
  Sale,
  RoleLogin,
  SiteContent,
  WeeklySchedule,
  IngredientUsageStat,
} from '../types';
import { resolveSiteContent, sanitizeSiteContentInput } from '../utils/siteContent';
import { resolveDeliveryRevenue, resolveOrderTotals, sumOrderItems, type OrderTotals } from '../utils/orderTotals';
import { absorbChange, planOrderItemChanges, type OrderItemChange } from '../utils/orderMerge';
import { PLATO_EMPEZADO } from '../utils/platoEmpezado';
import { convertPriceToUsageUnit } from '../utils/ingredientUnits';
import { formatCurrencyCOP } from '../utils/formatIntegerAmount';
import { estadoMesa } from '../utils/sala';
import {
  anotarMovimientos,
  confirmarMovimientos,
  dejarEnDuda,
  descartarMovimientos,
  nuevoUuid,
  procesarExistencias,
  reanudarExistencias,
  resolverMovimientos,
} from './existencias';

type SupabaseTableRow = {
  id: string;
  nom: string;
  capacite: number;
  statut: Table['statut'];
  commande_id: string | null;
  couverts: number | null;
};

type SupabaseOrderMetaRow = {
  id: string;
  estado_cocina: Order['estado_cocina'];
  date_envoi_cuisine: string | null;
  date_creation: string | null;
};

type SupabaseRecipeRow = {
  ingredient_id: string;
  qte_utilisee: number;
};

type SupabaseProductRow = {
  id: string;
  nom_produit: string;
  description: string | null;
  prix_vente: number;
  categoria_id: string;
  estado: Product['estado'];
  image: string | null;
  is_best_seller: boolean | null | undefined;
  best_seller_rank: number | null | undefined;
  extras: Product['extras'] | null | undefined;
  allow_ingredient_removal_extra: boolean | null | undefined;
  product_recipes: SupabaseRecipeRow[] | null;
};

type SupabaseIngredientRow = {
  id: string;
  nom: string;
  unite: Ingredient['unite'];
  stock_minimum: number;
  stock_actuel: number;
  prix_unitaire: number;
};

type SupabaseCategoryRow = {
  id: string;
  nom: string;
};

type SupabaseOrderItemRow = {
  id: string;
  order_id: string;
  produit_id: string;
  nom_produit: string;
  prix_unitaire: number;
  quantite: number;
  excluded_ingredients: string[] | null;
  commentaire: string | null;
  estado: OrderItem['estado'];
  preparacion?: OrderItem['preparacion'] | null;
  date_envoi: string | null;
  selected_extras?: SelectedProductExtraOption[] | null;
};

type SupabaseOrderRow = {
  id: string;
  numero?: number | null;
  domicilio?: number | null;
  type: Order['type'];
  table_id: string | null;
  table_nom: string | null;
  couverts: number | null;
  statut: Order['statut'];
  estado_cocina: Order['estado_cocina'];
  date_creation: string;
  date_envoi_cuisine: string | null;
  date_listo_cuisine: string | null;
  date_servido: string | null;
  payment_status: Order['payment_status'];
  total: number | null;
  profit: number | null;
  payment_method: Order['payment_method'] | null;
  payment_receipt_url: string | null;
  client_nom: string | null;
  client_telephone: string | null;
  client_adresse: string | null;
  receipt_url: string | null;
  order_items: SupabaseOrderItemRow[] | null;
  promotions: any | null; // This column seems to be unused, but present in DB
  subtotal: number | null;
  total_discount: number | null;
  promo_code: string | null;
  applied_promotions: any | null;
};

type SupabaseSaleRow = {
  id: string;
  order_id: string;
  product_id: string;
  product_name: string;
  category_id: string;
  category_name: string;
  quantity: number;
  unit_price: number;
  total_price: number;
  unit_cost: number;
  total_cost: number;
  profit: number;
  payment_method: Order['payment_method'] | null;
  sale_date: string;
};

type SupabaseSiteContentRow = {
  id: string;
  content: Partial<SiteContent> | null;
  updated_at: string | null;
};

type SalesPeriod = {
  start?: Date | string;
  end?: Date | string;
};

type SupabaseResponse<T> = {
  data: T;
  error: { message: string } | null;
  status?: number;
};

type TablePayload = {
  nom: string;
  capacite: number;
  couverts?: number | null;
};

type TableUpdatePayload = Partial<TablePayload>;

type EventCallback = () => void;

const eventListeners: Record<string, EventCallback[]> = {};

const publishEvent = (event: string) => {
  if (eventListeners[event]) {
    eventListeners[event].forEach(callback => callback());
  }
};

let ordersRealtimeChannel: ReturnType<typeof supabase.channel> | null = null;

const SITE_CONTENT_TABLE = 'site_content';
const SITE_CONTENT_SINGLETON_ID = 'default';

const ensureOrdersRealtimeSubscription = () => {
  if (ordersRealtimeChannel || typeof (supabase as { channel?: unknown }).channel !== 'function') {
    return;
  }

  try {
    const canal = supabase.channel('orders-updates');
    ordersRealtimeChannel = canal;
    canal
      .on('postgres_changes', { event: '*', schema: 'public', table: 'orders' }, () => publishEvent('orders_updated'))
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'order_items' },
        () => publishEvent('orders_updated'),
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'restaurant_tables' },
        () => publishEvent('orders_updated'),
      )
      .subscribe(status => {
        if (status === 'SUBSCRIBED') {
          publishEvent('orders_updated'); // lo que cambió mientras no había canal
        }
        // CHANNEL_ERROR y TIMED_OUT: el SDK vuelve a intentar solo. CLOSED: el servidor cerró el canal, hay que abrir otro.
        if (status === 'CLOSED' && ordersRealtimeChannel === canal) {
          ordersRealtimeChannel = null;
          setTimeout(() => {
            if (eventListeners.orders_updated?.length) {
              ensureOrdersRealtimeSubscription();
            }
          }, 5_000);
        }
      });
  } catch (error) {
    console.warn('Failed to subscribe to real-time order updates', error);
  }
};

const unwrap = <T>(response: SupabaseResponse<T>): T => {
  if (response.error) {
    throw new Error(response.error.message);
  }
  return response.data;
};

const unwrapMaybe = <T>(response: SupabaseResponse<T | null>): T | null => {
  if (response.error && response.status !== 406) {
    throw new Error(response.error.message);
  }
  return response.data ?? null;
};

const unwrapOr = <T>(response: { data: unknown; error: { message: string } | null }, context: string): T => {
  if (response.error) {
    throw new Error(`${context}: ${response.error.message}`);
  }
  return response.data as T;
};

/** sales.id no acepta el identificador del plato (columna numérica o generada por la base). */
const SALES_ID_NOT_WRITABLE_CODES = new Set(['22P02', '42804', '428C9']);

const toTimestamp = (value?: string | null): number | undefined => {
  if (!value) {
    return undefined;
  }
  return new Date(value).getTime();
};

const toNumber = (value: number | string | null | undefined): number | undefined => {
  if (value === null || value === undefined) {
    return undefined;
  }

  if (typeof value === 'number') {
    return value;
  }

  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
};

const toIsoString = (value: number | undefined | null): string | null | undefined => {
  if (value === undefined) {
    return undefined;
  }
  if (value === null) {
    return null;
  }
  return new Date(value).toISOString();
};

const calculateCost = (recipe: RecipeItem[], ingredientMap: Map<string, Ingredient>): number => {
  return recipe.reduce((total, item) => {
    const ingredient = ingredientMap.get(item.ingredient_id);
    if (!ingredient) {
      return total;
    }

    const usageUnitPrice = convertPriceToUsageUnit(ingredient.unite, ingredient.prix_unitaire);

    return total + usageUnitPrice * item.qte_utilisee;
  }, 0);
};

/** Versión (fecha de guardado) de cada contenido leído: permite saber si otra persona guardó después. */
const siteContentVersions = new WeakMap<SiteContent, string>();

const mapSiteContentRow = (row: SupabaseSiteContentRow | null): SiteContent | null => {
  if (!row?.content) {
    return null;
  }

  const content = resolveSiteContent(row.content);
  if (row.id === SITE_CONTENT_SINGLETON_ID && row.updated_at) {
    siteContentVersions.set(content, row.updated_at);
  }
  return content;
};

const mapIngredientRow = (row: SupabaseIngredientRow): Ingredient => ({
  id: row.id,
  nom: row.nom,
  unite: row.unite,
  stock_minimum: row.stock_minimum,
  stock_actuel: row.stock_actuel,
  prix_unitaire: row.prix_unitaire,
});

const mapCategoryRow = (row: SupabaseCategoryRow): Category => ({
  id: row.id,
  nom: row.nom,
});

const mapRecipeRow = (row: SupabaseRecipeRow, ingredientMap?: Map<string, Ingredient>): RecipeItem => ({
  ingredient_id: row.ingredient_id,
  qte_utilisee: row.qte_utilisee,
  ingredient_name: ingredientMap?.get(row.ingredient_id)?.nom,
});

const mapProductRow = (row: SupabaseProductRow, ingredientMap?: Map<string, Ingredient>): Product => {
  const recipe = (row.product_recipes ?? []).map(recipeRow => mapRecipeRow(recipeRow, ingredientMap));
  const product: Product = {
    id: row.id,
    nom_produit: row.nom_produit,
    description: row.description ?? undefined,
    prix_vente: row.prix_vente,
    categoria_id: row.categoria_id,
    estado: row.estado,
    image: resolveProductImageUrl(row.image),
    recipe,
    is_best_seller: row.is_best_seller ?? false,
    best_seller_rank: row.best_seller_rank ?? null,
    extras: row.extras ?? undefined,
    allow_ingredient_removal_extra: row.allow_ingredient_removal_extra ?? false,
  };

  if (ingredientMap) {
    product.cout_revient = calculateCost(recipe, ingredientMap);
  }

  return product;
};

const isUuid = (value?: string | null): value is string =>
  !!value && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);

const mapOrderItemRow = (row: SupabaseOrderItemRow): OrderItem => ({
  id: row.id,
  produitRef: row.produit_id,
  nom_produit: row.nom_produit,
  prix_unitaire: toNumber(row.prix_unitaire) ?? 0,
  quantite: row.quantite,
  excluded_ingredients: row.excluded_ingredients ?? [],
  commentaire: row.commentaire ?? '',
  estado: row.estado,
  preparacion: row.preparacion ?? undefined,
  date_envoi: toTimestamp(row.date_envoi),
  selected_extras: row.selected_extras ?? undefined,
});

const mapOrderRow = (row: SupabaseOrderRow): Order => {
  const items = (row.order_items ?? []).map(mapOrderItemRow);
  const profit = toNumber(row.profit);
  const order: Order = {
    id: row.id,
    numero: row.numero ?? undefined,
    domicilio: toNumber(row.domicilio) ?? 0,
    type: row.type,
    table_id: row.table_id ?? undefined,
    table_nom: row.table_nom ?? undefined,
    couverts: row.couverts ?? 0,
    statut: row.statut,
    estado_cocina: row.estado_cocina,
    date_creation: toTimestamp(row.date_creation) ?? Date.now(),
    date_envoi_cuisine: toTimestamp(row.date_envoi_cuisine),
    date_listo_cuisine: toTimestamp(row.date_listo_cuisine),
    date_servido: toTimestamp(row.date_servido),
    payment_status: row.payment_status,
    items,
    ...resolveOrderTotals({
      type: row.type,
      items,
      subtotal: toNumber(row.subtotal),
      total_discount: toNumber(row.total_discount),
      total: toNumber(row.total),
    }),
    profit: profit,
    payment_method: row.payment_method ?? undefined,
    payment_receipt_url: row.payment_receipt_url ?? undefined,
    receipt_url: row.receipt_url ?? undefined,
  };

  if (row.client_nom || row.client_telephone || row.client_adresse) {
    order.clientInfo = {
      nom: row.client_nom ?? '',
      telephone: row.client_telephone ?? '',
      adresse: row.client_adresse ?? undefined,
    };
  }

  order.promo_code = row.promo_code ?? undefined;
  order.applied_promotions = row.applied_promotions ? (typeof row.applied_promotions === 'string' ? JSON.parse(row.applied_promotions) : row.applied_promotions) : [];

  return order;
};

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const isValidUuid = (value: unknown): value is string =>
  typeof value === 'string' && UUID_REGEX.test(value);

const computeOrderFinancialSnapshot = (order: Order) => {
  const grossPerItem = order.items.map(item => Math.max(0, item.prix_unitaire) * Math.max(0, item.quantite));
  const grossSubtotal = grossPerItem.reduce((sum, value) => sum + value, 0);
  const fallbackSubtotal = Math.max(order.subtotal ?? 0, 0);
  const subtotalBeforeDiscount = grossSubtotal > 0 ? grossSubtotal : fallbackSubtotal;
  const normalizedDiscount = Math.max(order.total_discount ?? 0, 0);
  const totalDiscount = subtotalBeforeDiscount > 0 ? Math.min(normalizedDiscount, subtotalBeforeDiscount) : 0;

  const discountPerItem = grossPerItem.map(gross => {
    if (subtotalBeforeDiscount <= 0 || gross <= 0 || totalDiscount <= 0) {
      return 0;
    }
    const share = (gross / subtotalBeforeDiscount) * totalDiscount;
    return Math.min(gross, share);
  });

  const allocatedDiscount = discountPerItem.reduce((sum, value) => sum + value, 0);
  const roundingDelta = totalDiscount - allocatedDiscount;
  if (Math.abs(roundingDelta) > 1e-6 && discountPerItem.length > 0) {
    const lastIndex = discountPerItem.length - 1;
    const lastGross = grossPerItem[lastIndex];
    const adjusted = Math.min(lastGross, Math.max(0, discountPerItem[lastIndex] + roundingDelta));
    discountPerItem[lastIndex] = adjusted;
  }

  const netPerItem = discountPerItem.map((discount, index) => {
    const net = grossPerItem[index] - discount;
    return net > 0 ? net : 0;
  });

  const netRevenueFromItems = netPerItem.reduce((sum, value) => sum + value, 0);
  const shipping = typeof order.shipping_cost === 'number' ? order.shipping_cost : 0;
  const totalRevenue = order.total ?? Math.max(netRevenueFromItems + shipping, 0);

  return {
    grossPerItem,
    discountPerItem,
    netPerItem,
    subtotalBeforeDiscount,
    totalDiscount,
    netRevenueFromItems,
    totalRevenue,
  };
};

const resolveExtraUsageFromRecipe = (extra: SelectedProductExtraOption, recipe?: RecipeItem[]): number => {
  const explicitUsage = toNumber(extra.ingredient_usage);
  if (explicitUsage !== undefined && explicitUsage > 0) {
    return explicitUsage;
  }

  const recipeMatch = recipe?.find(entry => entry.ingredient_id === extra.ingredient_id);
  if (recipeMatch && Number.isFinite(recipeMatch.qte_utilisee) && recipeMatch.qte_utilisee > 0) {
    return recipeMatch.qte_utilisee;
  }

  return 1;
};

const aggregateIngredientAdjustments = (
  orders: Order[],
  productMap: Map<string, Product>,
  ingredientMap: Map<string, Ingredient>,
): { extrasUsage: IngredientUsageStat[]; removedIngredients: IngredientUsageStat[] } => {
  const extras = new Map<string, IngredientUsageStat>();
  const removed = new Map<string, IngredientUsageStat>();

  const ensureStatEntry = (
    target: Map<string, IngredientUsageStat>,
    ingredientId: string,
    fallbackName: string,
    unit?: Ingredient['unite'],
  ) => {
    if (!target.has(ingredientId)) {
      target.set(ingredientId, {
        ingredientId,
        ingredientName: fallbackName,
        unit,
        totalQuantity: 0,
        occurrences: 0,
      });
    }
    return target.get(ingredientId)!;
  };

  orders.forEach(order => {
    order.items.forEach(item => {
      const quantity = Math.max(0, item.quantite);
      if (quantity <= 0) {
        return;
      }

      const product = productMap.get(item.produitRef);
      const recipe = product?.recipe;

      if (item.selected_extras) {
        for (const extra of item.selected_extras) {
          if (!extra.ingredient_id) {
            continue;
          }

          const ingredient = ingredientMap.get(extra.ingredient_id);
          const ingredientName = extra.ingredient_name ?? ingredient?.nom ?? extra.optionName;
          const usagePerUnit = resolveExtraUsageFromRecipe(extra, recipe);
          const stat = ensureStatEntry(extras, extra.ingredient_id, ingredientName, ingredient?.unite);
          stat.totalQuantity += usagePerUnit * quantity;
          stat.occurrences += quantity;
        }
      }

      if (item.excluded_ingredients && item.excluded_ingredients.length > 0) {
        for (const ingredientId of item.excluded_ingredients) {
          const ingredient = ingredientMap.get(ingredientId);
          const name = ingredient?.nom ?? 'Ingrediente retirado';
          const stat = ensureStatEntry(removed, ingredientId, name, ingredient?.unite);
          stat.occurrences += quantity;
        }
      }
    });
  });

  const sortByOccurrences = (stats: IngredientUsageStat[]) =>
    [...stats].sort((a, b) => b.occurrences - a.occurrences || b.totalQuantity - a.totalQuantity);

  return {
    extrasUsage: sortByOccurrences(Array.from(extras.values())),
    removedIngredients: sortByOccurrences(Array.from(removed.values())),
  };
};

const mapSaleRow = (row: SupabaseSaleRow): Sale => ({
  id: row.id,
  orderId: row.order_id,
  productId: row.product_id,
  productName: row.product_name,
  categoryId: row.category_id,
  categoryName: row.category_name,
  quantity: row.quantity,
  unitPrice: row.unit_price,
  totalPrice: row.total_price,
  unitCost: row.unit_cost,
  totalCost: row.total_cost,
  profit: row.profit,
  paymentMethod: row.payment_method ?? undefined,
  saleDate: toTimestamp(row.sale_date) ?? Date.now(),
});

const mapTableRow = (
  row: SupabaseTableRow,
  orderMeta: Map<string, { estado_cocina?: Order['estado_cocina']; date_envoi_cuisine?: number; date_creation?: number }>,
): Table => {
  const meta = row.commande_id ? orderMeta.get(row.commande_id) : undefined;

  const table: Table = {
    id: row.id,
    nom: row.nom,
    capacite: row.capacite,
    statut: estadoMesa(row, meta?.estado_cocina),
    commandeId: row.commande_id ?? undefined,
    couverts: row.commande_id ? row.couverts ?? undefined : undefined,
  };

  if (table.commandeId && meta) {
    table.estado_cocina = meta.estado_cocina;
    table.date_envoi_cuisine = meta.date_envoi_cuisine;
    table.date_creation = meta.date_creation;
  }

  return table;
};

const mapTableRowWithMeta = async (row: SupabaseTableRow): Promise<Table> => {
  if (!row.commande_id) {
    return mapTableRow(row, new Map());
  }

  const orderResponse = await supabase
    .from('orders')
    .select('id, estado_cocina, date_envoi_cuisine, date_creation')
    .eq('id', row.commande_id)
    .maybeSingle();
  const orderMetaRow = unwrapMaybe<SupabaseOrderMetaRow>(
    orderResponse as SupabaseResponse<SupabaseOrderMetaRow | null>,
  );

  const orderMeta = orderMetaRow
    ? new Map([
        [
          orderMetaRow.id,
          {
            estado_cocina: orderMetaRow.estado_cocina,
            date_envoi_cuisine: toTimestamp(orderMetaRow.date_envoi_cuisine),
            date_creation: toTimestamp(orderMetaRow.date_creation),
          },
        ],
      ])
    : new Map();

  return mapTableRow(row, orderMeta);
};

type SelectOrdersQueryOptions = {
  includeSelectedExtras?: boolean;
};

let supportsOrderItemSelectedExtrasColumn: boolean | null = null;

const shouldIncludeOrderItemSelectedExtrasColumn = (
  options?: SelectOrdersQueryOptions,
): boolean => {
  if (options?.includeSelectedExtras === false) {
    return false;
  }

  if (options?.includeSelectedExtras === true) {
    return true;
  }

  return supportsOrderItemSelectedExtrasColumn !== false;
};

const runOrderItemsMutationWithSelectedExtrasFallback = async <T>(
  executor: (includeSelectedExtras: boolean) => Promise<SupabaseResponse<T>>,
): Promise<SupabaseResponse<T>> => {
  let includeSelectedExtras = supportsOrderItemSelectedExtrasColumn !== false;
  let response = await executor(includeSelectedExtras);

  if (response.error && includeSelectedExtras && isMissingOrderItemSelectedExtrasColumnError(response.error)) {
    supportsOrderItemSelectedExtrasColumn = false;
    response = await executor(false);
  } else if (!response.error && includeSelectedExtras) {
    supportsOrderItemSelectedExtrasColumn = true;
  }

  return response;
};

const applyOrderItemSelectedExtras = <T extends { selected_extras?: SelectedProductExtraOption[] | null }>(
  payload: T,
  selectedExtras: SelectedProductExtraOption[] | null | undefined,
  includeSelectedExtras: boolean,
): T => {
  if (includeSelectedExtras) {
    payload.selected_extras = selectedExtras ?? [];
  } else if ('selected_extras' in payload) {
    delete payload.selected_extras;
  }

  return payload;
};

const selectOrdersQuery = (options?: SelectOrdersQueryOptions) => {
  const includeSelectedExtras = shouldIncludeOrderItemSelectedExtrasColumn(options);
  const selectedExtrasColumn = includeSelectedExtras
    ? `,
          selected_extras`
    : '';

  return supabase
    .from('orders')
    .select(
      `
        id,
        numero,
        domicilio,
        type,
        table_id,
        table_nom,
        couverts,
        statut,
        estado_cocina,
        date_creation,
        date_envoi_cuisine,
        date_listo_cuisine,
        date_servido,
        payment_status,
        total,
        profit,
        payment_method,
        payment_receipt_url,
        client_nom,
        client_telephone,
        client_adresse,
        receipt_url,
        order_items (
          id,
          order_id,
          produit_id,
          nom_produit,
          prix_unitaire,
          quantite,
          excluded_ingredients,
          commentaire${selectedExtrasColumn},
          estado,
          preparacion,
          date_envoi
        ),
        subtotal,
        total_discount,
        promo_code,
        applied_promotions
      `,
    )
    .order('date_creation', { ascending: false });
};

type SelectProductsQueryOptions = {
  orderBy?: { column: string; ascending?: boolean; nullsFirst?: boolean };
  includeBestSellerColumns?: boolean;
  includeRecipes?: boolean;
  includeExtras?: boolean;
  includeAllowIngredientRemovalExtraColumn?: boolean;
};

let supportsAllowIngredientRemovalExtraColumn: boolean | null = null;

const shouldIncludeAllowIngredientRemovalExtraColumn = (
  options?: SelectProductsQueryOptions,
): boolean => {
  if (options?.includeAllowIngredientRemovalExtraColumn === false) {
    return false;
  }

  if (options?.includeAllowIngredientRemovalExtraColumn === true) {
    return true;
  }

  return supportsAllowIngredientRemovalExtraColumn !== false;
};

const buildProductSelectColumns = (
  includeBestSellerColumns: boolean,
  includeRecipes: boolean,
  includeExtras: boolean,
  includeAllowIngredientRemovalColumn: boolean,
): string => {
  const bestSellerColumns = includeBestSellerColumns
    ? `,
        is_best_seller,
        best_seller_rank`
    : '';

  const extrasColumn = includeExtras
    ? `,
        extras`
    : '';

  const recipeColumns = includeRecipes
    ? `,
        product_recipes (
          ingredient_id,
          qte_utilisee
        )`
    : '';

  const allowIngredientRemovalColumn = includeAllowIngredientRemovalColumn
    ? `,
        allow_ingredient_removal_extra`
    : '';

  return `
        id,
        nom_produit,
        description,
        prix_vente,
        categoria_id,
        estado,
        image${allowIngredientRemovalColumn}${bestSellerColumns}${extrasColumn}${recipeColumns}
      `;
};

const selectProductsQuery = (options?: SelectProductsQueryOptions) => {
  const includeBestSellerColumns = options?.includeBestSellerColumns !== false;
  const includeRecipes = options?.includeRecipes !== false;
  const includeExtras = options?.includeExtras !== false;
  const includeAllowIngredientRemovalColumn =
    options?.includeAllowIngredientRemovalExtraColumn ?? shouldIncludeAllowIngredientRemovalExtraColumn(options);
  let query = supabase
    .from('products')
    .select(
      buildProductSelectColumns(
        includeBestSellerColumns,
        includeRecipes,
        includeExtras,
        includeAllowIngredientRemovalColumn,
      ),
    );

  if (options?.orderBy) {
    query = query.order(options.orderBy.column, {
      ascending: options.orderBy.ascending ?? true,
      nullsFirst: options.orderBy.nullsFirst,
    });
  } else {
    query = query.order('nom_produit');
  }

  return query;
};

const isMissingColumnError = (error: { message?: string } | null, columnName: string): boolean => {
  if (!error?.message) {
    return false;
  }

  const normalizedMessage = error.message.toLowerCase();
  return (
    normalizedMessage.includes('does not exist') &&
    normalizedMessage.includes('column') &&
    normalizedMessage.includes(columnName.toLowerCase())
  );
};

const isMissingBestSellerColumnError = (error: { message?: string } | null): boolean =>
  isMissingColumnError(error, 'is_best_seller') || isMissingColumnError(error, 'best_seller_rank');

const isMissingExtrasColumnError = (error: { message?: string } | null): boolean =>
  isMissingColumnError(error, 'extras');

const isMissingOrderItemSelectedExtrasColumnError = (error: { message?: string } | null): boolean =>
  isMissingColumnError(error, 'selected_extras');

const isMissingAllowIngredientRemovalExtraColumnError = (error: { message?: string } | null): boolean =>
  isMissingColumnError(error, 'allow_ingredient_removal_extra');

const runProductsQueryWithFallback = async <T>(
  executor: (
    query: ReturnType<typeof selectProductsQuery>,
    includeBestSellerColumns: boolean,
    includeExtrasColumn: boolean,
    includeAllowIngredientRemovalColumn: boolean,
  ) => Promise<SupabaseResponse<T>>,
  options?: Omit<SelectProductsQueryOptions, 'includeBestSellerColumns'>,
): Promise<SupabaseResponse<T>> => {
  let includeBestSellerColumns = true;
  let includeExtrasColumn = options?.includeExtras !== false;
  let includeAllowIngredientRemovalColumn = shouldIncludeAllowIngredientRemovalExtraColumn(options);
  let response = await executor(
    selectProductsQuery({
      ...options,
      includeBestSellerColumns,
      includeExtras: includeExtrasColumn,
      includeAllowIngredientRemovalExtraColumn: includeAllowIngredientRemovalColumn,
    }),
    includeBestSellerColumns,
    includeExtrasColumn,
    includeAllowIngredientRemovalColumn,
  );

  if (
    response.error &&
    includeAllowIngredientRemovalColumn &&
    isMissingAllowIngredientRemovalExtraColumnError(response.error)
  ) {
    supportsAllowIngredientRemovalExtraColumn = false;
    includeAllowIngredientRemovalColumn = false;
    response = await executor(
      selectProductsQuery({
        ...options,
        includeBestSellerColumns,
        includeExtras: includeExtrasColumn,
        includeAllowIngredientRemovalExtraColumn: includeAllowIngredientRemovalColumn,
      }),
      includeBestSellerColumns,
      includeExtrasColumn,
      includeAllowIngredientRemovalColumn,
    );
  } else if (!response.error && includeAllowIngredientRemovalColumn) {
    supportsAllowIngredientRemovalExtraColumn = true;
  }

  if (response.error && includeExtrasColumn && isMissingExtrasColumnError(response.error)) {
    includeExtrasColumn = false;
    response = await executor(
      selectProductsQuery({
        ...options,
        includeBestSellerColumns,
        includeExtras: includeExtrasColumn,
        includeAllowIngredientRemovalExtraColumn: includeAllowIngredientRemovalColumn,
      }),
      includeBestSellerColumns,
      includeExtrasColumn,
      includeAllowIngredientRemovalColumn,
    );
  }

  if (response.error && includeBestSellerColumns && isMissingBestSellerColumnError(response.error)) {
    includeBestSellerColumns = false;
    response = await executor(
      selectProductsQuery({
        ...options,
        includeBestSellerColumns,
        includeExtras: includeExtrasColumn,
        includeAllowIngredientRemovalExtraColumn: includeAllowIngredientRemovalColumn,
      }),
      includeBestSellerColumns,
      includeExtrasColumn,
      includeAllowIngredientRemovalColumn,
    );
  }

  return response;
};

const runOrdersQueryWithFallback = async <T>(
  executor: (query: ReturnType<typeof selectOrdersQuery>) => Promise<SupabaseResponse<T>>,
  options?: SelectOrdersQueryOptions,
): Promise<SupabaseResponse<T>> => {
  let includeSelectedExtras = shouldIncludeOrderItemSelectedExtrasColumn(options);
  let response = await executor(selectOrdersQuery({ ...options, includeSelectedExtras }));

  if (response.error && includeSelectedExtras && isMissingOrderItemSelectedExtrasColumnError(response.error)) {
    supportsOrderItemSelectedExtrasColumn = false;
    includeSelectedExtras = false;
    response = await executor(selectOrdersQuery({ ...options, includeSelectedExtras }));
  } else if (!response.error && includeSelectedExtras) {
    supportsOrderItemSelectedExtrasColumn = true;
  }

  return response;
};

const TAMANO_PAGINA = 1000;

/**
 * Supabase corta cada respuesta (1000 filas, o menos si así está configurado): se lee por páginas hasta recibir
 * una vacía. La consulta debe traer `id` y ordenarse de forma estable; si entra una fila entre dos páginas,
 * la repetida cuenta una sola vez.
 */
const leerTodo = async <T extends { id: string }>(
  pagina: (desde: number, hasta: number) => PromiseLike<SupabaseResponse<T[]>>,
): Promise<SupabaseResponse<T[]>> => {
  const filas = new Map<string, T>();
  let desde = 0;
  for (;;) {
    const respuesta = await pagina(desde, desde + TAMANO_PAGINA - 1);
    if (respuesta.error) {
      return respuesta;
    }
    if (!respuesta.data?.length) {
      return { ...respuesta, data: Array.from(filas.values()) };
    }
    respuesta.data.forEach(fila => filas.set(fila.id, fila));
    desde += respuesta.data.length;
  }
};

/** Todos los pedidos que cumplen el filtro, del más reciente al más antiguo. */
const leerPedidos = (filtrar: (query: ReturnType<typeof selectOrdersQuery>) => ReturnType<typeof selectOrdersQuery>) =>
  leerTodo<SupabaseOrderRow>((desde, hasta) =>
    runOrdersQueryWithFallback<SupabaseOrderRow[]>(
      query => filtrar(query).order('id').range(desde, hasta) as unknown as Promise<SupabaseResponse<SupabaseOrderRow[]>>,
    ),
  );

const resolveOrderType = (type?: string): Order['type'] => {
  if (type === 'sur_place' || type === 'a_emporter' || type === 'pedir_en_linea') {
    return type;
  }

  return 'a_emporter';
};

const resolveOrderStatut = (statut?: string): Order['statut'] => {
  if (statut === 'en_cours' || statut === 'finalisee' || statut === 'pendiente_validacion' || statut === 'rechazado') {
    return statut;
  }

  if (statut === 'pending') {
    return 'pendiente_validacion';
  }

  return 'pendiente_validacion';
};

const resolvePaymentStatus = (status?: string): Order['payment_status'] => {
  if (status === 'paid' || status === 'unpaid') {
    return status;
  }

  return 'unpaid';
};

const resolvePaymentMethod = (method?: string | null): Order['payment_method'] | null => {
  if (!method) {
    return null;
  }

  const normalized = method.trim().toLowerCase();

  if (
    normalized === 'tarjeta' ||
    normalized === 'card' ||
    normalized === 'credit_card' ||
    normalized === 'debit_card' ||
    normalized === 'carte' ||
    normalized === 'carte_bancaire' ||
    normalized === 'pago_online' ||
    normalized === 'online'
  ) {
    return 'tarjeta';
  }

  if (
    normalized === 'efectivo' ||
    normalized === 'cash' ||
    normalized === 'liquide' ||
    normalized === 'contado'
  ) {
    return 'efectivo';
  }

  if (
    normalized === 'transferencia' ||
    normalized === 'transfer' ||
    normalized === 'bank_transfer' ||
    normalized === 'transfert'
  ) {
    return 'transferencia';
  }

  return null;
};

type SavedOrder = {
  /** Fila tal como está guardada: sirve para saber si las cuentas guardadas siguen justas. */
  row: SupabaseOrderRow;
  order: Order;
};

const fetchSavedOrder = async (orderId: string): Promise<SavedOrder | null> => {
  const response = await runOrdersQueryWithFallback<SupabaseOrderRow | null>(query =>
    query.eq('id', orderId).maybeSingle(),
  );
  const row = unwrapMaybe<SupabaseOrderRow>(response as SupabaseResponse<SupabaseOrderRow | null>);
  return row ? { row, order: mapOrderRow(row) } : null;
};

const fetchOrderById = async (orderId: string): Promise<Order | null> => (await fetchSavedOrder(orderId))?.order ?? null;

const MAX_REMEMBERED_ORDERS = 50;
/** Últimos platos que esta tableta leyó de cada pedido: solo se escribe lo que cambió desde ahí. */
const lastReadItems = new Map<string, OrderItem[]>();

const rememberItems = (orderId: string, items: OrderItem[]): void => {
  lastReadItems.delete(orderId);
  lastReadItems.set(orderId, items.map(item => ({ ...item })));
  if (lastReadItems.size > MAX_REMEMBERED_ORDERS) {
    lastReadItems.delete(lastReadItems.keys().next().value as string);
  }
};

const rememberOrder = <T extends Order | null>(order: T): T => {
  if (order) {
    rememberItems(order.id, order.items);
  }
  return order;
};

const fetchIngredients = async (): Promise<Ingredient[]> => {
  const response = await supabase
    .from('ingredients')
    .select('id, nom, unite, stock_minimum, stock_actuel, prix_unitaire')
    .order('nom');
  const rows = unwrap<SupabaseIngredientRow[]>(response as SupabaseResponse<SupabaseIngredientRow[]>);
  return rows.map(mapIngredientRow);
};

const isPermissionError = (error: unknown): boolean => {
  if (!error) {
    return false;
  }

  if (typeof error === 'string') {
    return error.toLowerCase().includes('permission');
  }

  if (error instanceof Error) {
    return error.message.toLowerCase().includes('permission');
  }

  if (typeof error === 'object' && 'message' in error) {
    const message = String((error as { message?: unknown }).message ?? '');
    return message.toLowerCase().includes('permission');
  }

  return false;
};

const fetchIngredientsOrWarn = async (context: string): Promise<Ingredient[]> => {
  try {
    return await fetchIngredients();
  } catch (error) {
    if (isPermissionError(error)) {
      console.warn(
        `[api.${context}] Impossible de récupérer les ingrédients (permissions insuffisantes). Poursuite avec une liste vide.`,
        error,
      );
      return [];
    }

    throw error;
  }
};

const fetchCategories = async (): Promise<Category[]> => {
  const response = await supabase
    .from('categories')
    .select('id, nom')
    .order('nom');
  const rows = unwrap<SupabaseCategoryRow[]>(response as SupabaseResponse<SupabaseCategoryRow[]>);
  return rows.map(mapCategoryRow);
};

const fetchTablesWithMeta = async (): Promise<Table[]> => {
  const response = await supabase
    .from('restaurant_tables')
    .select('id, nom, capacite, statut, commande_id, couverts')
    .order('nom');

  const tableRows = unwrap<SupabaseTableRow[]>(response as SupabaseResponse<SupabaseTableRow[]>);
  const activeOrderIds = tableRows
    .map(row => row.commande_id)
    .filter((value): value is string => Boolean(value));

  let orderMeta = new Map<string, { estado_cocina?: Order['estado_cocina']; date_envoi_cuisine?: number; date_creation?: number }>();
  if (activeOrderIds.length > 0) {
    const ordersResponse = await supabase
      .from('orders')
      .select('id, estado_cocina, date_envoi_cuisine, date_creation')
      .in('id', activeOrderIds);
    const orderRows = unwrap<SupabaseOrderMetaRow[]>(ordersResponse as SupabaseResponse<SupabaseOrderMetaRow[]>);
    orderMeta = new Map(
      orderRows.map(order => [
        order.id,
        {
          estado_cocina: order.estado_cocina,
          date_envoi_cuisine: toTimestamp(order.date_envoi_cuisine),
          date_creation: toTimestamp(order.date_creation),
        },
      ]),
    );
  }

  return tableRows.map(row => mapTableRow(row, orderMeta));
};

export const getBusinessDayStart = (now: Date = new Date()): Date => {
  const startTime = new Date(now);
  startTime.setHours(5, 0, 0, 0);

  if (now < startTime) {
    startTime.setDate(startTime.getDate() - 1);
  }

  return startTime;
};

const DASHBOARD_PERIOD_CONFIG: Record<DashboardPeriod, { days: number; label: string }> = {
  week: { days: 7, label: 'Últimos 7 días' },
  month: { days: 30, label: 'Últimos 30 días' },
};

const resolveDashboardPeriodBounds = (period: DashboardPeriod) => {
  const config = DASHBOARD_PERIOD_CONFIG[period];
  const end = new Date(getBusinessDayStart());
  end.setDate(end.getDate() + 1);
  const start = new Date(end);
  start.setDate(start.getDate() - config.days);
  return { config, start, end };
};

type RecordedSale = { id: string; profit: number | string | null; payment_method: Order['payment_method'] | null };

const fetchRecordedSales = async (orderId: string): Promise<RecordedSale[]> => {
  const response = await supabase.from('sales').select('id, profit, payment_method').eq('order_id', orderId);
  return unwrapOr<RecordedSale[]>(response, 'No se pudieron consultar las ventas del pedido') ?? [];
};

const sumProfit = (sales: Array<{ profit: number | string | null }>): number =>
  sales.reduce((sum, sale) => sum + (toNumber(sale.profit) ?? 0), 0);

/** Registra las ventas de un pedido una sola vez y devuelve su ganancia. */
const recordSalesOnce = async (order: Order): Promise<number> => {
  if (!order.items.length) {
    return 0;
  }

  // Un plato borrado del menú ya no tiene producto: su venta se anota igual, sin él.
  const productIds = Array.from(new Set(order.items.map(item => item.produitRef).filter(isUuid)));
  const productsPromise =
    productIds.length > 0
      ? runProductsQueryWithFallback((query, _includeBestSellerColumns, _includeExtrasColumn) =>
          query.in('id', productIds),
        )
      : runProductsQueryWithFallback((query, _includeBestSellerColumns, _includeExtrasColumn) => query.limit(0));
  const [categories, ingredients, productsResponse] = await Promise.all([
    fetchCategories(),
    fetchIngredientsOrWarn('recordSalesOnce'),
    productsPromise,
  ]);

  const ingredientMap = new Map(ingredients.map(ing => [ing.id, ing]));
  const categoryMap = new Map(categories.map(category => [category.id, category.nom]));

  let productRows: SupabaseProductRow[] = [];
  if (productIds.length > 0) {
    productRows = unwrap<SupabaseProductRow[]>(productsResponse as SupabaseResponse<SupabaseProductRow[]>);
  }

  const productMap = new Map(
    productRows.map(row => {
      const product = mapProductRow(row, ingredientMap);
      return [product.id, product] as const;
    }),
  );

  const saleDateIso = toIsoString(order.date_servido) ?? new Date().toISOString();
  const snapshot = computeOrderFinancialSnapshot(order);
  const salesEntries = order.items
    .map((item, index) => {
      const product = productMap.get(item.produitRef);
      const cost = product ? calculateCost(product.recipe, ingredientMap) : 0;
      const categoryId = isUuid(product?.categoria_id) ? product.categoria_id : null;
      const categoryName = (categoryId && categoryMap.get(categoryId)) || 'Sin categoría';
      const netTotal = snapshot.netPerItem[index] ?? item.prix_unitaire * item.quantite;
      const unitRevenue = item.quantite > 0 ? netTotal / item.quantite : 0;
      const totalCost = cost * item.quantite;
      const profit = netTotal - totalCost;

      return {
        // Mismo identificador que el plato: la base rechaza una segunda venta del mismo plato.
        id: item.id,
        order_id: order.id,
        product_id: product ? item.produitRef : null,
        product_name: item.nom_produit,
        category_id: categoryId,
        category_name: categoryName,
        quantity: item.quantite,
        unit_price: unitRevenue,
        total_price: netTotal,
        unit_cost: cost,
        total_cost: totalCost,
        profit,
        payment_method: order.payment_method ?? null,
        sale_date: saleDateIso,
      };
    });

  if (salesEntries.length === 0) {
    return 0;
  }

  let { error } = await supabase.from('sales').insert(salesEntries);
  if (error && SALES_ID_NOT_WRITABLE_CODES.has(error.code)) {
    ({ error } = await supabase.from('sales').insert(salesEntries.map(({ id: _id, ...entry }) => entry)));
  }

  if (error) {
    // Otra tableta pudo registrarlas al mismo tiempo, o la respuesta anterior se perdió.
    const recorded = await fetchRecordedSales(order.id);
    if (recorded.length === 0) {
      throw new Error(`No se pudieron registrar las ventas: ${error.message}`);
    }
    return sumProfit(recorded);
  }

  return sumProfit(salesEntries);
};

const ORDER_CHARGED_MESSAGE = 'Este pedido ya fue cobrado y no se puede modificar.';

const isOrderCharged = (order: Order): boolean =>
  order.statut === 'finalisee' || (order.type === 'sur_place' && order.payment_status === 'paid');

const sameAmount = (a: number | undefined, b: number | undefined): boolean => Math.abs((a ?? 0) - (b ?? 0)) < 0.01;

type OrderAmounts = Pick<Partial<Order>, 'subtotal' | 'total_discount' | 'total'>;

/**
 * Deja guardadas las cuentas que corresponden a los platos guardados y devuelve el pedido.
 * Vuelve a leer después de escribir: si otra tableta agregó o quitó un plato entretanto, corrige.
 */
const settleOrder = async (
  orderId: string,
  options: { payload?: OrderRowUpdate; amounts?: OrderAmounts; previousItems?: OrderItem[]; context?: string } = {},
): Promise<SavedOrder | null> => {
  const context = options.context ?? 'No se pudo guardar el pedido';
  let { payload = {}, amounts = {}, previousItems } = options;

  for (let attempt = 0; attempt < 6; attempt += 1) {
    const saved = await fetchSavedOrder(orderId);
    if (!saved || isOrderCharged(saved.order)) {
      return saved;
    }

    const { row, order } = saved;
    const totals = resolveOrderTotals({
      type: order.type,
      items: order.items,
      previousItems,
      subtotal: amounts.subtotal ?? (amounts.total !== undefined ? undefined : toNumber(row.subtotal)),
      total_discount: amounts.total_discount ?? toNumber(row.total_discount),
      total: amounts.total ?? toNumber(row.total),
    });
    const upToDate =
      sameAmount(toNumber(row.subtotal), totals.subtotal) &&
      sameAmount(toNumber(row.total_discount), totals.total_discount) &&
      sameAmount(toNumber(row.total), totals.total);
    if (upToDate && Object.keys(payload).length === 0) {
      return saved;
    }

    const response = await supabase
      .from('orders')
      .update({ ...payload, ...totals })
      .eq('id', orderId)
      .neq('statut', 'finalisee')
      .select('id');
    const rows = unwrapOr<Array<{ id: string }>>(response, context) ?? [];
    if (rows.length > 0) {
      payload = {};
      amounts = {};
      previousItems = order.items;
    } else if (attempt > 0) {
      const latest = await fetchSavedOrder(orderId);
      if (!latest || isOrderCharged(latest.order)) {
        return latest;
      }
      throw new Error(`${context}: la base no guardó el cambio.`);
    }
  }

  return fetchSavedOrder(orderId);
};

/** La cocina ya preparó el plato: el ingrediente está consumido y no se devuelve. */
const isItemPrepared = (item: OrderItem, order: Order): boolean =>
  item.estado === 'listo' ||
  item.preparacion === 'hecho' ||
  (item.estado === 'enviado' &&
    item.date_envoi !== undefined &&
    order.date_listo_cuisine !== undefined &&
    item.date_envoi <= order.date_listo_cuisine);

const toOrderItemRow = (item: OrderItem): Record<string, unknown> => ({
  produit_id: item.produitRef,
  nom_produit: item.nom_produit,
  prix_unitaire: item.prix_unitaire,
  quantite: item.quantite,
  excluded_ingredients: item.excluded_ingredients ?? [],
  commentaire: item.commentaire ?? null,
});

const toItemStateRow = (item: OrderItem): Record<string, unknown> => ({
  estado: item.estado ?? 'en_attente',
  date_envoi: item.date_envoi ? new Date(item.date_envoi).toISOString() : null,
});

const insertOrderItems = (orderId: string, items: OrderItem[]) =>
  runOrderItemsMutationWithSelectedExtrasFallback(
    includeSelectedExtras =>
      supabase.from('order_items').insert(
        items.map(item =>
          applyOrderItemSelectedExtras<Record<string, unknown>>(
            { id: item.id, order_id: orderId, ...toOrderItemRow(item), ...toItemStateRow(item) },
            item.selected_extras,
            includeSelectedExtras,
          ),
        ),
      ) as unknown as Promise<SupabaseResponse<unknown>>,
  );

/** Escribe un cambio solo si el plato sigue como se leyó. Devuelve cuántos platos cambió (0: otra tableta se adelantó). */
const writeItemChange = async (
  change: OrderItemChange,
): Promise<{ count: number; error: { message: string } | null }> => {
  const { item, antes } = change;
  const before = antes as OrderItem;
  if (change.tipo === 'quitar') {
    const { data, error } = await supabase
      .from('order_items')
      .delete()
      .eq('id', item.id)
      .eq('quantite', before.quantite)
      .eq('estado', before.estado)
      .select('id');
    return { count: (data ?? []).length, error };
  }

  const response = await runOrderItemsMutationWithSelectedExtrasFallback(
    includeSelectedExtras =>
      supabase
        .from('order_items')
        .update(
          applyOrderItemSelectedExtras<Record<string, unknown>>(
            // El estado solo se escribe si cambia: la cocina puede marcar "listo" en este instante.
            { ...toOrderItemRow(item), ...(before.estado !== item.estado ? toItemStateRow(item) : {}) },
            item.selected_extras,
            includeSelectedExtras,
          ),
        )
        .eq('id', item.id)
        .eq('quantite', before.quantite)
        .eq('estado', before.estado)
        .select('id') as unknown as Promise<SupabaseResponse<Array<{ id: string }>>>,
  );
  return { count: (response.data ?? []).length, error: response.error };
};

type AppliedChange = { change: OrderItemChange; movements: string[] };

/** La base no dejó quitar el plato: la cocina ya lo había empezado y esta sesión no es del administrador. */
const isStartedItemError = (error: { message: string } | null): boolean => Boolean(error?.message.includes(PLATO_EMPEZADO));

/**
 * Escribe los cambios de una tableta. Antes de cada escritura queda anotado lo que mueve de las existencias.
 * `refused`: retiros de platos que la cocina ya empezó. No es un fallo: el plato se queda y lo demás se guarda.
 */
const writeItemChanges = async (
  order: Order,
  changes: OrderItemChange[],
): Promise<{ applied: AppliedChange[]; refused: AppliedChange[]; error: { message: string } | null }> => {
  const entries = changes.map<AppliedChange>(change => {
    const from = change.antes?.quantite ?? 0;
    const to = change.tipo === 'quitar' ? 0 : change.item.quantite;
    return {
      change,
      movements:
        from === to
          ? []
          : anotarMovimientos([
              {
                tipo: to > from ? 'tomar' : 'devolver',
                pedidoId: order.id,
                plato: change.item,
                origenId: change.origen,
                de: from,
                a: to,
                conExistencias: to > from || !isItemPrepared(change.antes as OrderItem, order),
              },
            ]),
    };
  });

  const added = entries.filter(entry => entry.change.tipo === 'agregar');
  const others = entries.filter(entry => entry.change.tipo !== 'agregar');
  const failed: AppliedChange[] = [];
  const applied: AppliedChange[] = [];
  const refused: AppliedChange[] = [];
  let error: { message: string } | null = null;

  if (added.length > 0) {
    const response = await insertOrderItems(order.id, added.map(entry => entry.change.item));
    error = response.error;
    (response.error ? failed : applied).push(...added);
  }

  const results = await Promise.all(others.map(entry => writeItemChange(entry.change)));
  results.forEach((result, index) => {
    if (isStartedItemError(result.error)) {
      descartarMovimientos(others[index].movements);
      refused.push(others[index]);
    } else if (result.error) {
      error = error ?? result.error;
      failed.push(others[index]);
    } else if (result.count > 0) {
      applied.push(others[index]);
    } else {
      descartarMovimientos(others[index].movements);
    }
  });

  if (failed.length === 0) {
    return { applied, refused, error: null };
  }

  // Una respuesta perdida no dice si el cambio se guardó: se lee de nuevo antes de decidir.
  let saved: SavedOrder | null = null;
  try {
    saved = await fetchSavedOrder(order.id);
  } catch {
    failed.forEach(entry => dejarEnDuda(entry.movements));
    return { applied, refused, error };
  }

  const savedItems = new Map((saved?.order.items ?? []).map(item => [item.id, item]));
  const missing = failed.filter(({ change }) => {
    const current = savedItems.get(change.item.id);
    return change.tipo === 'quitar'
      ? current !== undefined
      : !current || current.quantite !== change.item.quantite || current.commentaire !== (change.item.commentaire ?? '');
  });
  missing.forEach(entry => descartarMovimientos(entry.movements));
  applied.push(...failed.filter(entry => !missing.includes(entry)));
  return { applied, refused, error: missing.length > 0 ? error : null };
};

/** Deshace los platos guardados cuando el pedido se cobró en el mismo instante sin contarlos. */
const revertItemChanges = async (orderId: string, applied: AppliedChange[]): Promise<void> => {
  for (const { change, movements } of [...applied].reverse()) {
    const before = change.antes;
    const { error } =
      change.tipo === 'agregar'
        ? await supabase.from('order_items').delete().eq('id', change.item.id)
        : change.tipo === 'quitar'
          ? await insertOrderItems(orderId, [before as OrderItem])
          : await supabase
              .from('order_items')
              .update(toOrderItemRow(before as OrderItem))
              .eq('id', change.item.id);
    if (error) {
      console.error('No se pudo deshacer un plato de un pedido ya cobrado', error);
    }
    descartarMovimientos(movements);
  }
};

const temporaryItemIds = new Map<string, string>();

/** Un plato nuevo recibe un identificador fijo: si se repite el guardado, la base no lo duplica. */
const resolveItemId = (orderId: string, id: string): string => {
  const withoutPrefix = id.replace(/^tmp-/, '');
  if (isUuid(withoutPrefix)) {
    return withoutPrefix;
  }
  const key = `${orderId}|${id}`;
  const known = temporaryItemIds.get(key) ?? nuevoUuid();
  temporaryItemIds.set(key, known);
  if (temporaryItemIds.size > 500) {
    temporaryItemIds.delete(temporaryItemIds.keys().next().value as string);
  }
  return known;
};

const applyResolvedMovements = (
  base: OrderItem[],
  resolved: Array<{ origenId: string; de: number; a: number }>,
): OrderItem[] =>
  resolved.reduce(
    (items, { origenId, de, a }) =>
      items
        .map(item => (item.id === origenId ? { ...item, quantite: item.quantite + a - de } : item))
        .filter(item => item.quantite > 0),
    base,
  );

/** Guarda en un pedido solo lo que esta tableta cambió desde `baseItems`. */
const saveOrderItems = async (
  orderId: string,
  input: {
    items: OrderItem[];
    baseItems?: OrderItem[];
    removedItemIds: string[];
    payload: OrderRowUpdate;
    amounts: OrderAmounts;
  },
): Promise<{ order: Order; keptItemIds: string[] }> => {
  const initial = await fetchSavedOrder(orderId);
  if (!initial) {
    throw new Error('No se encontró el pedido.');
  }
  const resolved = resolverMovimientos(movement => movement.pedidoId === orderId, initial.order.items);
  if (isOrderCharged(initial.order)) {
    void procesarExistencias();
    throw new Error(ORDER_CHARGED_MESSAGE);
  }

  const local = input.items.map(item => ({ ...item, id: resolveItemId(orderId, item.id) }));
  let base = applyResolvedMovements(
    (input.baseItems ?? lastReadItems.get(orderId) ?? initial.order.items).map(item => ({
      ...item,
      id: resolveItemId(orderId, item.id),
    })),
    resolved,
  );
  const removedIds = new Set(input.removedItemIds);
  const unknownRemovals = initial.order.items.filter(
    item => removedIds.has(item.id) && !base.some(known => known.id === item.id) && !local.some(shown => shown.id === item.id),
  );
  base = [...base, ...unknownRemovals.filter(item => item.estado === 'en_attente')];

  const applied: AppliedChange[] = [];
  const keptItemIds = new Set<string>();
  let itemOrder: string[] = local.map(item => item.id);
  let writeError: { message: string } | null = null;
  let current: SavedOrder | null = initial;

  try {
    for (let attempt = 0; ; attempt += 1) {
      if (!current || isOrderCharged(current.order)) {
        break;
      }
      const plan = planOrderItemChanges(base, local, current.order.items, nuevoUuid);
      itemOrder = plan.resultado.map(item => item.id);
      plan.ignorados.forEach(id => {
        keptItemIds.add(id);
        base = absorbChange(base, local, id);
      });
      if (plan.cambios.length === 0) {
        break;
      }
      if (attempt >= 6) {
        writeError = { message: 'otra tableta está cambiando los mismos platos. Inténtalo de nuevo.' };
        break;
      }

      const result = await writeItemChanges(current.order, plan.cambios);
      applied.push(...result.applied);
      result.applied.forEach(({ change }) => {
        base = absorbChange(base, local, change.origen, change);
      });
      result.refused.forEach(({ change }) => {
        keptItemIds.add(change.origen);
        base = absorbChange(base, local, change.origen);
      });
      if (result.error) {
        writeError = result.error;
        break;
      }
      if (result.applied.length === plan.cambios.length) {
        break;
      }
      current = await fetchSavedOrder(orderId);
    }
  } catch (error) {
    writeError = error as Error;
  }

  const movements = applied.flatMap(entry => entry.movements);
  let final: SavedOrder | null = null;
  let settled = false;
  try {
    final = await settleOrder(orderId, {
      payload: writeError ? {} : input.payload,
      amounts: writeError ? {} : input.amounts,
      previousItems: initial.order.items,
    });
    settled = true;
  } catch (error) {
    writeError = writeError ?? (error as Error);
  }

  if (settled && !final) {
    descartarMovimientos(movements);
    throw new Error('No se encontró el pedido.');
  }

  if (final && isOrderCharged(final.order)) {
    const counted =
      applied.length > 0 &&
      !writeError &&
      final.order.type === 'sur_place' &&
      sameAmount(toNumber(final.row.subtotal), sumOrderItems(final.order.items));
    if (!counted) {
      await revertItemChanges(orderId, applied);
      void procesarExistencias();
      throw new Error(ORDER_CHARGED_MESSAGE);
    }
  }

  // Los platos ya guardados mueven existencias aunque falle un paso posterior: al repetir, dejan de ser nuevos.
  confirmarMovimientos(movements);
  await procesarExistencias();

  if (writeError || !final) {
    rememberItems(orderId, base);
    throw Object.assign(new Error(`No se pudo guardar el pedido: ${writeError?.message ?? 'sin respuesta'}`), {
      baseItems: base,
      keptItemIds: Array.from(keptItemIds),
    });
  }

  const position = new Map(itemOrder.map((id, index) => [id, index]));
  const items = [...final.order.items].sort(
    (a, b) => (position.get(a.id) ?? itemOrder.length) - (position.get(b.id) ?? itemOrder.length),
  );
  return { order: rememberOrder({ ...final.order, items }), keptItemIds: Array.from(keptItemIds) };
};

type OrderPayment = {
  method?: Order['payment_method'];
  /** true: el dinero ya se recibió. false: sigue pendiente. */
  received?: boolean;
};

type OrderRowUpdate = Record<string, unknown>;

/** Actualiza un pedido y falla si la base devuelve un error o no modifica ninguna fila. */
const updateOrderRow = async (orderId: string, payload: OrderRowUpdate, context: string): Promise<void> => {
  const response = await supabase.from('orders').update(payload).eq('id', orderId).select('id');
  const rows = unwrapOr<Array<{ id: string }>>(response, context) ?? [];
  if (rows.length === 0) {
    throw new Error(`${context}: la base no guardó el cambio.`);
  }
};

const orderTotalsPayload = (order: Order): OrderTotals => ({
  subtotal: order.subtotal ?? 0,
  total_discount: order.total_discount ?? 0,
  total: order.total,
});

/** Cambia el color de la mesa solo si sigue ocupada por este pedido. No bloquea el servicio si falla. */
const updateTableStatusForOrder = async (order: Order, statut: Table['statut']): Promise<void> => {
  if (!order.table_id) {
    return;
  }

  const { error } = await supabase
    .from('restaurant_tables')
    .update({ statut })
    .eq('id', order.table_id)
    .eq('commande_id', order.id);
  if (error) {
    console.warn('No se pudo actualizar el estado de la mesa', error);
  }
};

const releaseTableForOrder = async (order: Order): Promise<void> => {
  if (!order.table_id) {
    return;
  }

  const context = 'No se pudo liberar la mesa';
  const response = await supabase
    .from('restaurant_tables')
    .update({ statut: 'libre', commande_id: null, couverts: null })
    .eq('id', order.table_id)
    .eq('commande_id', order.id)
    .select('id');
  const released = unwrapOr<Array<{ id: string }>>(response, context) ?? [];
  if (released.length > 0) {
    return;
  }

  const check = await supabase.from('restaurant_tables').select('commande_id').eq('id', order.table_id).maybeSingle();
  const table = unwrapOr<{ commande_id: string | null } | null>(check, context);
  if (table?.commande_id === order.id) {
    throw new Error(`${context}: la base no guardó el cambio.`);
  }
};

const discardIncompleteOrder = async (orderId: string): Promise<void> => {
  const { error } = await supabase.from('orders').delete().eq('id', orderId);
  if (error) {
    console.error('No se pudo descartar el pedido incompleto', error);
  }
};

const orderChangedError = (total: number): Error =>
  new Error(`El pedido cambió: ahora son ${formatCurrencyCOP(total)}. Revisa y cobra de nuevo.`);

/** Guarda el pago solo si las cuentas siguen como se leyeron: un plato agregado en ese instante no queda sin cobrar. */
const saveOrderPayment = async (orderId: string, payload: OrderRowUpdate, readSubtotal?: number): Promise<void> => {
  const context = 'No se pudo guardar el pago';
  if (readSubtotal === undefined) {
    await updateOrderRow(orderId, payload, context);
    return;
  }

  const response = await supabase.from('orders').update(payload).eq('id', orderId).eq('subtotal', readSubtotal).select('id');
  const rows = unwrapOr<Array<{ id: string }>>(response, context) ?? [];
  if (rows.length > 0) {
    return;
  }

  const latest = await fetchSavedOrder(orderId);
  if (latest && !sameAmount(toNumber(latest.row.subtotal), readSubtotal)) {
    throw orderChangedError(latest.order.total);
  }
  throw new Error(`${context}: la base no guardó el cambio.`);
};

const closingOrders = new Map<string, Promise<Order>>();

/**
 * Cierre de un pedido (sala o para llevar). Orden: pago, ventas, pedido finalizado, mesa libre.
 * Cualquier fallo detiene el cierre con la mesa todavía ocupada, y se puede repetir sin duplicar ventas.
 */
const closeOrder = (
  orderId: string,
  payment: OrderPayment & { receiptUrl?: string | null; expectedTotal?: number },
  finalUpdate: OrderRowUpdate = {},
): Promise<Order> => {
  const running = closingOrders.get(orderId);
  if (running) {
    return running;
  }

  const run = async (): Promise<Order> => {
    const saved = await fetchSavedOrder(orderId);
    if (!saved) {
      throw new Error('No se encontró el pedido.');
    }
    const { order, row } = saved;

    const recordedSales = await fetchRecordedSales(orderId);
    const alreadyClosed = order.statut === 'finalisee';
    let profit = sumProfit(recordedSales);

    if (recordedSales.length === 0 && !alreadyClosed) {
      if (payment.expectedTotal !== undefined && Math.abs(order.total - payment.expectedTotal) >= 0.5) {
        throw orderChangedError(order.total);
      }

      const paymentUpdate: OrderRowUpdate = { ...orderTotalsPayload(order) };
      if (payment.method) {
        paymentUpdate.payment_method = payment.method;
        order.payment_method = payment.method;
      }
      if (payment.received !== undefined) {
        paymentUpdate.payment_status = payment.received ? 'paid' : 'unpaid';
      }
      if (payment.receiptUrl !== undefined) {
        paymentUpdate.payment_receipt_url = payment.receiptUrl;
      }
      await saveOrderPayment(orderId, paymentUpdate, toNumber(row.subtotal));

      order.date_servido = Date.now();
      profit = await recordSalesOnce(order);
    }

    if (!alreadyClosed) {
      await updateOrderRow(
        orderId,
        {
          ...finalUpdate,
          statut: 'finalisee',
          date_servido: new Date(order.date_servido ?? Date.now()).toISOString(),
          profit,
          ...orderTotalsPayload(order),
        },
        'No se pudo cerrar el pedido',
      );
    }

    await releaseTableForOrder(order);

    publishOrderChange();
    const closedOrder = await fetchOrderById(orderId);
    if (!closedOrder) {
      throw new Error('No se encontró el pedido después del cobro.');
    }
    return closedOrder;
  };

  const promise = run().finally(() => closingOrders.delete(orderId));
  closingOrders.set(orderId, promise);
  return promise;
};

const notificationsService = {
  subscribe: (event: string, callback: EventCallback): (() => void) => {
    if (!eventListeners[event]) {
      eventListeners[event] = [];
    }
    eventListeners[event].push(callback);

    if (event === 'orders_updated') {
      ensureOrdersRealtimeSubscription();
    }

    return () => {
      eventListeners[event] = (eventListeners[event] ?? []).filter(cb => cb !== callback);

      if (event === 'orders_updated' && eventListeners[event]?.length === 0 && ordersRealtimeChannel) {
        if (typeof (supabase as { removeChannel?: (channel: unknown) => void }).removeChannel === 'function') {
          supabase.removeChannel(ordersRealtimeChannel);
        }
        ordersRealtimeChannel = null;
      }
    };
  },
  publish: (event: string) => {
    publishEvent(event);
  },
};

type PublishOrderChangeOptions = {
  includeNotifications?: boolean;
};

const publishOrderChange = (options?: PublishOrderChangeOptions) => {
  if (options?.includeNotifications !== false) {
    notificationsService.publish('notifications_updated');
  }
  notificationsService.publish('orders_updated');
};

export const SITE_CONTENT_CONFLICT_MESSAGE =
  'Otra persona guardó cambios en el sitio mientras editabas. Los tuyos no se guardaron: recarga para ver los suyos y vuelve a hacer los tuyos.';

export const api = {
  notifications: notificationsService,

  /** Termina los movimientos de existencias que quedaron a medias (corte de red, página recargada). */
  resumePendingStock: (): Promise<void> => reanudarExistencias(),

  getSiteContent: async (): Promise<SiteContent | null> => {
    const response = await supabase
      .from(SITE_CONTENT_TABLE)
      .select('id, content, updated_at')
      .order('updated_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    const row = unwrapMaybe<SupabaseSiteContentRow>(
      response as SupabaseResponse<SupabaseSiteContentRow | null>,
    );

    return mapSiteContentRow(row);
  },

  /** Fecha de guardado de un contenido devuelto por getSiteContent o updateSiteContent. */
  getSiteContentVersion: (content: SiteContent | null | undefined): string | undefined =>
    content ? siteContentVersions.get(content) : undefined,

  /** Con `expectedVersion`, solo guarda si nadie más guardó desde esa versión. */
  updateSiteContent: async (content: SiteContent, options?: { expectedVersion?: string }): Promise<SiteContent> => {
    const sanitized = sanitizeSiteContentInput(content);

    if (options?.expectedVersion) {
      const conditional = await supabase
        .from(SITE_CONTENT_TABLE)
        .update({ content: sanitized, updated_at: new Date().toISOString() })
        .eq('id', SITE_CONTENT_SINGLETON_ID)
        .eq('updated_at', options.expectedVersion)
        .select('id, content, updated_at');
      const [updatedRow] = unwrap<SupabaseSiteContentRow[]>(conditional as SupabaseResponse<SupabaseSiteContentRow[]>) ?? [];
      const updatedContent = mapSiteContentRow(updatedRow ?? null);
      if (!updatedContent) {
        throw new Error(SITE_CONTENT_CONFLICT_MESSAGE);
      }
      return updatedContent;
    }

    const response = await supabase
      .from(SITE_CONTENT_TABLE)
      .upsert(
        {
          id: SITE_CONTENT_SINGLETON_ID,
          content: sanitized,
        },
        { onConflict: 'id' },
      )
      .select('id, content, updated_at')
      .single();

    const row = unwrap<SupabaseSiteContentRow>(response as SupabaseResponse<SupabaseSiteContentRow>);
    const mapped = mapSiteContentRow(row);

    if (!mapped) {
      throw new Error('No se encontró el contenido del sitio después de actualizarlo.');
    }

    return mapped;
  },

  getDashboardStats: async (period: DashboardPeriod = 'week'): Promise<DashboardStats> => {
    const { config, start, end } = resolveDashboardPeriodBounds(period);
    const startIso = start.toISOString();
    const endIso = end.toISOString();
    const previousStart = new Date(start);
    previousStart.setDate(previousStart.getDate() - config.days);
    const previousStartIso = previousStart.toISOString();

    const businessDayStart = getBusinessDayStart();
    const businessDayIso = businessDayStart.toISOString();

    const [tables, ingredients, categories, productRowsResponse, todaysOrdersResponse, periodOrdersResponse] =
      await Promise.all([
        fetchTablesWithMeta(),
        fetchIngredients(),
        fetchCategories(),
        runProductsQueryWithFallback((query, _includeBestSellerColumns, _includeExtrasColumn) => query),
        leerPedidos(query => query.eq('statut', 'finalisee').gte('date_creation', businessDayIso)),
        leerPedidos(query =>
          query.eq('statut', 'finalisee').gte('date_creation', previousStartIso).lt('date_creation', endIso),
        ),
      ]);

    const todaysOrderRows = unwrap<SupabaseOrderRow[]>(todaysOrdersResponse as SupabaseResponse<SupabaseOrderRow[]>);
    const todaysOrders = todaysOrderRows.map(mapOrderRow);

    const periodOrderRows = unwrap<SupabaseOrderRow[]>(periodOrdersResponse as SupabaseResponse<SupabaseOrderRow[]>);
    const mappedPeriodOrders = periodOrderRows.map(mapOrderRow);

    const currentPeriodOrders = mappedPeriodOrders.filter(order => order.date_creation >= start.getTime());
    const previousPeriodOrders = mappedPeriodOrders.filter(order => order.date_creation < start.getTime());

    const ingredientMap = new Map(ingredients.map(ing => [ing.id, ing]));
    const productRows = unwrap<SupabaseProductRow[]>(productRowsResponse as SupabaseResponse<SupabaseProductRow[]>);
    const productMap = new Map(
      productRows.map(row => {
        const product = mapProductRow(row, ingredientMap);
        return [product.id, product] as const;
      }),
    );

    const categoryMap = new Map(categories.map(category => [category.id, category.nom]));

    const financialSnapshotCache = new Map<string, ReturnType<typeof computeOrderFinancialSnapshot>>();
    const getSnapshotForOrder = (order: Order) => {
      const cached = financialSnapshotCache.get(order.id);
      if (cached) {
        return cached;
      }
      const snapshot = computeOrderFinancialSnapshot(order);
      financialSnapshotCache.set(order.id, snapshot);
      return snapshot;
    };

    const computePeriodProfit = (orders: Order[]) =>
      orders.reduce((profit, order) => {
        const snapshot = getSnapshotForOrder(order);
        return (
          profit +
          order.items.reduce((acc, item, index) => {
            const product = productMap.get(item.produitRef);
            const cost = product ? calculateCost(product.recipe, ingredientMap) : 0;
            const netTotal = snapshot.netPerItem[index] ?? item.prix_unitaire * item.quantite;
            return acc + (netTotal - cost * item.quantite);
          }, 0)
        );
      }, 0);

    const saleDateIso = toIsoString(todaysOrders[0]?.date_servido) ?? new Date().toISOString();
    const salesEntries = todaysOrders.flatMap(order => {
      const snapshot = getSnapshotForOrder(order);
      return order.items.map((item, index) => {
        const product = productMap.get(item.produitRef);
        const cost = product ? calculateCost(product.recipe, ingredientMap) : 0;
        const categoryId = product?.categoria_id ?? 'unknown';
        const categoryName = product ? categoryMap.get(categoryId) ?? 'Sin categoría' : 'Sin categoría';
        const netTotal = snapshot.netPerItem[index] ?? item.prix_unitaire * item.quantite;
        const unitRevenue = item.quantite > 0 ? netTotal / item.quantite : 0;
        const totalCost = cost * item.quantite;
        const profit = netTotal - totalCost;

        return {
          order_id: order.id,
          product_id: item.produitRef,
          product_name: item.nom_produit,
          category_id: categoryId,
          category_name: categoryName,
          quantity: item.quantite,
          unit_price: unitRevenue,
          total_price: netTotal,
          unit_cost: cost,
          total_cost: totalCost,
          profit,
          payment_method: order.payment_method ?? null,
          sale_date: saleDateIso,
        };
      });
    });

    const ventesDuJour = todaysOrders.reduce((sum, order) => sum + getSnapshotForOrder(order).totalRevenue, 0);
    const beneficeDuJour = salesEntries.reduce((sum, entry) => sum + entry.profit, 0);

    const clientsDuJour = todaysOrders.reduce((sum, order) => sum + (order.couverts ?? 0), 0);
    const panierMoyenDuJour = todaysOrders.length > 0 ? ventesDuJour / todaysOrders.length : 0;

    const ventesPeriode = currentPeriodOrders.reduce((sum, order) => sum + getSnapshotForOrder(order).totalRevenue, 0);
    const ventesPeriodePrecedente = previousPeriodOrders.reduce(
      (sum, order) => sum + getSnapshotForOrder(order).totalRevenue,
      0,
    );
    const beneficePeriode = computePeriodProfit(currentPeriodOrders);
    const beneficePeriodePrecedente = computePeriodProfit(previousPeriodOrders);

    const clientsPeriode = currentPeriodOrders.reduce((sum, order) => sum + (order.couverts ?? 0), 0);
    const clientsPeriodePrecedente = previousPeriodOrders.reduce((sum, order) => sum + (order.couverts ?? 0), 0);
    const panierMoyen = currentPeriodOrders.length > 0 ? ventesPeriode / currentPeriodOrders.length : 0;
    const commandesPeriode = currentPeriodOrders.length;
    const commandesPeriodePrecedente = previousPeriodOrders.length;

    const ventesParCategorieMap = new Map<string, number>();
    currentPeriodOrders.forEach(order => {
      const snapshot = getSnapshotForOrder(order);
      order.items.forEach((item, index) => {
        const product = productMap.get(item.produitRef);
        const categoryName = product ? categoryMap.get(product.categoria_id) ?? 'Sin categoría' : 'Sin categoría';
        const netTotal = snapshot.netPerItem[index] ?? item.prix_unitaire * item.quantite;
        ventesParCategorieMap.set(
          categoryName,
          (ventesParCategorieMap.get(categoryName) ?? 0) + netTotal,
        );
      });
    });

    const domiciliosPeriode = currentPeriodOrders.reduce((sum, order) => sum + resolveDeliveryRevenue(order), 0);
    if (domiciliosPeriode > 0) {
      ventesParCategorieMap.set('Domicilios', (ventesParCategorieMap.get('Domicilios') ?? 0) + domiciliosPeriode);
    }

    const ventesParCategorie: SalesDataPoint[] = Array.from(ventesParCategorieMap.entries()).map(([name, value]) => ({
      name,
      value,
    }));

    const recentOrders = [...currentPeriodOrders]
      .sort((a, b) => b.date_creation - a.date_creation)
      .slice(0, 5);

    const bestSellerProducts = Array.from(productMap.values())
      .filter(product => product.is_best_seller)
      .sort((a, b) => {
        const rankA = a.best_seller_rank ?? Number.POSITIVE_INFINITY;
        const rankB = b.best_seller_rank ?? Number.POSITIVE_INFINITY;
        if (rankA === rankB) {
          return a.nom_produit.localeCompare(b.nom_produit);
        }
        return rankA - rankB;
      })
      .slice(0, 4);

    const tablesOccupees = tables.filter(table => table.statut !== 'libre').length;
    const clientsActuels = tables.reduce((sum, table) => sum + (table.couverts ?? 0), 0);
    const commandesEnCuisine = todaysOrders.filter(order => order.estado_cocina === 'recibido').length;
    const ingredientsStockBas = ingredients.filter(ingredient => ingredient.stock_actuel <= ingredient.stock_minimum);

    const sumOrdersBetween = (orders: Order[], rangeStart: Date, rangeEnd: Date) => {
      const startTimestamp = rangeStart.getTime();
      const endTimestamp = rangeEnd.getTime();
      return orders.reduce((sum, order) => {
        if (order.date_creation >= startTimestamp && order.date_creation < endTimestamp) {
          return sum + getSnapshotForOrder(order).totalRevenue;
        }
        return sum;
      }, 0);
    };

    const ventesPeriodeSeries = Array.from({ length: config.days }).map((_, index) => {
      const dayStart = new Date(start);
      dayStart.setDate(dayStart.getDate() + index);
      const dayEnd = new Date(dayStart);
      dayEnd.setDate(dayEnd.getDate() + 1);

      const previousDayStart = new Date(previousStart);
      previousDayStart.setDate(previousDayStart.getDate() + index);
      const previousDayEnd = new Date(previousDayStart);
      previousDayEnd.setDate(previousDayEnd.getDate() + 1);

      const name =
        config.days === 7
          ? index === config.days - 1
            ? 'Hoy'
            : `D-${config.days - 1 - index}`
          : dayStart.toLocaleDateString('es-ES', { day: '2-digit', month: '2-digit' });

      return {
        name,
        ventes: sumOrdersBetween(currentPeriodOrders, dayStart, dayEnd),
        ventesPeriodePrecedente: sumOrdersBetween(previousPeriodOrders, previousDayStart, previousDayEnd),
      };
    });

    const { extrasUsage, removedIngredients } = aggregateIngredientAdjustments(
      currentPeriodOrders,
      productMap,
      ingredientMap,
    );

    return {
      period,
      periodLabel: config.label,
      periodStart: startIso,
      periodEnd: endIso,
      ventesPeriode,
      ventesPeriodePrecedente,
      domiciliosPeriode,
      beneficePeriode,
      beneficePeriodePrecedente,
      clientsPeriode,
      clientsPeriodePrecedente,
      panierMoyen,
      commandesPeriode,
      commandesPeriodePrecedente,
      tablesOccupees,
      clientsActuels,
      commandesEnCuisine,
      ingredientsStockBas,
      ventesPeriodeSeries,
      ventesParCategorie,
      recentOrders,
      bestSellerProducts,
      extraIngredientsUsage: extrasUsage,
      removedIngredients,
    };
  },

  getSalesByProduct: async (period?: SalesPeriod): Promise<SalesDataPoint[]> => {
    const resolveIso = (value?: Date | string): string | undefined => {
      if (!value) {
        return undefined;
      }
      return typeof value === 'string' ? value : value.toISOString();
    };

    const startIso = resolveIso(period?.start) ?? getBusinessDayStart().toISOString();
    const endIso = resolveIso(period?.end);

    type FilaVenta = { id: string; product_id: string | null; product_name: string; total_price: number };
    const response = await leerTodo<FilaVenta>((desde, hasta) => {
      let query = supabase
        .from('sales')
        .select('id, product_id, product_name, total_price')
        .gte('sale_date', startIso);

      if (endIso) {
        query = query.lt('sale_date', endIso);
      }

      return query.order('sale_date').order('id').range(desde, hasta) as unknown as Promise<SupabaseResponse<FilaVenta[]>>;
    });
    const rows = unwrap(response);

    const totals = new Map<string, { name: string; value: number }>();
    rows.forEach(row => {
      const clave = row.product_id ?? row.product_name; // plato borrado del menú: por su nombre
      const current = totals.get(clave) ?? { name: row.product_name, value: 0 };
      current.value += row.total_price;
      totals.set(clave, current);
    });

    const sorted = Array.from(totals.values()).sort((a, b) => b.value - a.value);
    if (sorted.length > 6) {
      const top6 = sorted.slice(0, 6);
      const others = sorted.slice(6).reduce((sum, item) => sum + item.value, 0);
      return [...top6, { name: 'Otros', value: others }];
    }
    return sorted;
  },

  getTables: async (): Promise<Table[]> => {
    return fetchTablesWithMeta();
  },

  createTable: async (payload: TablePayload): Promise<Table> => {
    const response = await supabase
      .from('restaurant_tables')
      .insert({
        nom: payload.nom,
        capacite: payload.capacite,
        couverts: payload.couverts ?? null,
      })
      .select('id, nom, capacite, statut, commande_id, couverts')
      .single();

    const row = unwrap<SupabaseTableRow>(response as SupabaseResponse<SupabaseTableRow>);
    publishOrderChange();
    return mapTableRowWithMeta(row);
  },

  updateTable: async (tableId: string, updates: TableUpdatePayload): Promise<Table> => {
    const payload: Record<string, unknown> = {};

    if (updates.nom !== undefined) {
      payload.nom = updates.nom;
    }
    if (updates.capacite !== undefined) {
      payload.capacite = updates.capacite;
    }
    if (updates.couverts !== undefined) {
      payload.couverts = updates.couverts ?? null;
    }

    const response = await supabase
      .from('restaurant_tables')
      .update(payload)
      .eq('id', tableId)
      .select('id, nom, capacite, statut, commande_id, couverts')
      .single();

    const row = unwrap<SupabaseTableRow>(response as SupabaseResponse<SupabaseTableRow>);
    publishOrderChange();
    return mapTableRowWithMeta(row);
  },

  deleteTable: async (tableId: string): Promise<void> => {
    const response = await supabase.from('restaurant_tables').delete().eq('id', tableId);
    unwrap(response as SupabaseResponse<unknown>);
    publishOrderChange();
  },

  getIngredients: async (): Promise<Ingredient[]> => {
    return fetchIngredients();
  },

  getProducts: async (): Promise<Product[]> => {
    const [productRows, ingredients] = await Promise.all([
      runProductsQueryWithFallback((query, _includeBestSellerColumns, _includeExtrasColumn) =>
        query.neq('estado', 'archive'),
      ),
      fetchIngredientsOrWarn('getProducts'),
    ]);
    const rows = unwrap<SupabaseProductRow[]>(productRows as SupabaseResponse<SupabaseProductRow[]>);
    const ingredientMap = ingredients.length > 0
      ? new Map(ingredients.map(ingredient => [ingredient.id, ingredient]))
      : undefined;
    return rows.map(row => mapProductRow(row, ingredientMap));
  },

  getProductById: async (productId: string): Promise<Product | null> => {
    const [productResponse, ingredients] = await Promise.all([
      runProductsQueryWithFallback((query, _includeBestSellerColumns, _includeExtrasColumn) =>
        query.eq('id', productId).maybeSingle(),
      ),
      fetchIngredientsOrWarn('getProductById'),
    ]);

    const productRow = unwrapMaybe<SupabaseProductRow>(productResponse as SupabaseResponse<SupabaseProductRow | null>);
    if (!productRow) {
      return null;
    }

    const ingredientMap = ingredients.length > 0
      ? new Map(ingredients.map(ingredient => [ingredient.id, ingredient]))
      : undefined;

    return mapProductRow(productRow, ingredientMap);
  },

  getBestSellerProducts: async (): Promise<Product[]> => {
    const [productsResponse, ingredients] = await Promise.all([
      runProductsQueryWithFallback((query, includeBestSellerColumns, _includeExtrasColumn) => {
        if (!includeBestSellerColumns) {
          return query.limit(0);
        }

        return query.eq('is_best_seller', true).neq('estado', 'archive').order('best_seller_rank', { ascending: true, nullsFirst: false }).limit(4);
      }, { includeRecipes: false }),
      fetchIngredientsOrWarn('getBestSellerProducts'),
    ]);

    const productRows = unwrap<SupabaseProductRow[]>(productsResponse as SupabaseResponse<SupabaseProductRow[]>);
    const ingredientMap = ingredients.length > 0
      ? new Map(ingredients.map(ingredient => [ingredient.id, ingredient]))
      : undefined;

    return productRows
      .filter(row => row.estado !== 'archive')
      .sort((a, b) => {
        const rankA = a.best_seller_rank ?? Number.POSITIVE_INFINITY;
        const rankB = b.best_seller_rank ?? Number.POSITIVE_INFINITY;
        return rankA - rankB;
      })
      .map(row => mapProductRow(row, ingredientMap))
      .filter(product => product.is_best_seller)
      .slice(0, 4);
  },

  getCategories: async (): Promise<Category[]> => {
    return fetchCategories();
  },

  addProduct: async (product: Omit<Product, 'id'>): Promise<Product> => {
    const normalizedImage = normalizeCloudinaryImageUrl(product.image);
    const extrasPayload = product.extras ? (product.extras.length > 0 ? product.extras : null) : product.extras;
    const buildBaseInsertPayload = (includeAllowIngredientRemovalColumn: boolean) => ({
      nom_produit: product.nom_produit,
      description: product.description ?? null,
      prix_vente: product.prix_vente,
      categoria_id: product.categoria_id,
      estado: product.estado,
      image: normalizedImage,
      is_best_seller: product.is_best_seller ?? false,
      best_seller_rank: product.is_best_seller ? product.best_seller_rank : null,
      ...(includeAllowIngredientRemovalColumn
        ? { allow_ingredient_removal_extra: product.allow_ingredient_removal_extra ?? false }
        : {}),
    });

    const buildInsertPayload = (includeExtras: boolean, includeAllowIngredientRemovalColumn: boolean) => {
      const payload = buildBaseInsertPayload(includeAllowIngredientRemovalColumn);
      return includeExtras && extrasPayload !== undefined ? { ...payload, extras: extrasPayload } : payload;
    };

    const buildInsertSelectColumns = (includeExtras: boolean, includeAllowIngredientRemovalColumn: boolean) =>
      buildProductSelectColumns(true, false, includeExtras, includeAllowIngredientRemovalColumn);

    let includeAllowIngredientRemovalColumn = supportsAllowIngredientRemovalExtraColumn !== false;
    let response = await supabase
      .from('products')
      .insert(buildInsertPayload(true, includeAllowIngredientRemovalColumn))
      .select(buildInsertSelectColumns(true, includeAllowIngredientRemovalColumn))
      .single();

    if (
      response.error &&
      includeAllowIngredientRemovalColumn &&
      isMissingAllowIngredientRemovalExtraColumnError(response.error)
    ) {
      supportsAllowIngredientRemovalExtraColumn = false;
      includeAllowIngredientRemovalColumn = false;
      response = await supabase
        .from('products')
        .insert(buildInsertPayload(true, includeAllowIngredientRemovalColumn))
        .select(buildInsertSelectColumns(true, includeAllowIngredientRemovalColumn))
        .single();
    }

    if (response.error && extrasPayload !== undefined && isMissingExtrasColumnError(response.error)) {
      response = await supabase
        .from('products')
        .insert(buildInsertPayload(false, includeAllowIngredientRemovalColumn))
        .select(buildInsertSelectColumns(false, includeAllowIngredientRemovalColumn))
        .single();
    }

    if (!response.error && includeAllowIngredientRemovalColumn) {
      supportsAllowIngredientRemovalExtraColumn = true;
    }

    const productRow = unwrap<SupabaseProductRow>(response as SupabaseResponse<SupabaseProductRow>);

    if (product.recipe.length > 0) {
      const recipeResponse = await supabase.from('product_recipes').insert(
        product.recipe.map(item => ({
          product_id: productRow.id,
          ingredient_id: item.ingredient_id,
          qte_utilisee: item.qte_utilisee,
        })),
      );
      if (recipeResponse.error) {
        // Sin receta no se descuentan existencias: se quita el producto para poder guardarlo otra vez entero.
        await supabase.from('products').delete().eq('id', productRow.id);
        throw new Error(recipeResponse.error.message);
      }
    }

    publishOrderChange();

    return mapProductRow({
      ...productRow,
      product_recipes: product.recipe.map(item => ({
        ingredient_id: item.ingredient_id,
        qte_utilisee: item.qte_utilisee,
      })),
    });
  },

  createProduct: async (product: Omit<Product, 'id' | 'image'>, imageFile?: File): Promise<Product> => {
    let imageUrl: string | undefined;
    if (imageFile) {
      imageUrl = await supabase.storage
        .from('product-images')
        .upload(`${product.nom_produit}-${Date.now()}`, imageFile)
        .then(response => {
          if (response.error) {
            throw response.error;
          }
          return response.data?.path;
        });
    }

    const extrasPayload = product.extras ? (product.extras.length > 0 ? product.extras : null) : product.extras;
    const buildBasePayload = (includeAllowIngredientRemovalColumn: boolean) => ({
      nom_produit: product.nom_produit,
      description: product.description ?? null,
      prix_vente: product.prix_vente,
      categoria_id: product.categoria_id,
      estado: product.estado,
      image: imageUrl ?? null,
      ...(includeAllowIngredientRemovalColumn
        ? { allow_ingredient_removal_extra: product.allow_ingredient_removal_extra ?? false }
        : {}),
    });

    const buildPayload = (includeExtras: boolean, includeAllowIngredientRemovalColumn: boolean) => {
      const payload = buildBasePayload(includeAllowIngredientRemovalColumn);
      return includeExtras && extrasPayload !== undefined ? { ...payload, extras: extrasPayload } : payload;
    };

    const buildSelectColumns = (includeExtras: boolean, includeAllowIngredientRemovalColumn: boolean) =>
      buildProductSelectColumns(false, false, includeExtras, includeAllowIngredientRemovalColumn);

    let includeAllowIngredientRemovalColumn = supportsAllowIngredientRemovalExtraColumn !== false;
    let response = await supabase
      .from('products')
      .insert(buildPayload(true, includeAllowIngredientRemovalColumn))
      .select(buildSelectColumns(true, includeAllowIngredientRemovalColumn))
      .single();

    if (
      response.error &&
      includeAllowIngredientRemovalColumn &&
      isMissingAllowIngredientRemovalExtraColumnError(response.error)
    ) {
      supportsAllowIngredientRemovalExtraColumn = false;
      includeAllowIngredientRemovalColumn = false;
      response = await supabase
        .from('products')
        .insert(buildPayload(true, includeAllowIngredientRemovalColumn))
        .select(buildSelectColumns(true, includeAllowIngredientRemovalColumn))
        .single();
    }

    if (response.error && extrasPayload !== undefined && isMissingExtrasColumnError(response.error)) {
      response = await supabase
        .from('products')
        .insert(buildPayload(false, includeAllowIngredientRemovalColumn))
        .select(buildSelectColumns(false, includeAllowIngredientRemovalColumn))
        .single();
    }

    if (!response.error && includeAllowIngredientRemovalColumn) {
      supportsAllowIngredientRemovalExtraColumn = true;
    }

    const productRow = unwrap<SupabaseProductRow>(response as SupabaseResponse<SupabaseProductRow>);

    if (product.recipe.length > 0) {
      await supabase.from('product_recipes').insert(
        product.recipe.map(item => ({
          product_id: productRow.id,
          ingredient_id: item.ingredient_id,
          qte_utilisee: item.qte_utilisee,
        })),
      );
    }

    publishOrderChange();
    return mapProductRow({ ...productRow, product_recipes: product.recipe.map(item => ({ ...item, product_id: productRow.id })) });
  },

  updateProduct: async (
    productId: string,
    updates: Partial<Omit<Product, 'id'>>,
    imageFile?: File,
  ): Promise<Product> => {
    let imageUrl: string | undefined | null = undefined;
    if (imageFile) {
      imageUrl = await supabase.storage
        .from('product-images')
        .upload(`${updates.nom_produit ?? productId}-${Date.now()}`, imageFile)
        .then(response => {
          if (response.error) {
            throw response.error;
          }
          return response.data?.path;
        });
    } else if ('image' in updates) {
      if (updates.image === null) {
        imageUrl = null; // Explicitly remove image
      } else if (typeof updates.image === 'string') {
        imageUrl = normalizeCloudinaryImageUrl(updates.image);
      }
    }

    let payload: Record<string, unknown> = {};
    const shouldUpdateExtras = updates.extras !== undefined;
    const includeAllowIngredientRemovalColumn = supportsAllowIngredientRemovalExtraColumn !== false;
    const shouldUpdateAllowIngredientRemoval =
      includeAllowIngredientRemovalColumn && updates.allow_ingredient_removal_extra !== undefined;
    if (updates.nom_produit !== undefined) payload.nom_produit = updates.nom_produit;
    if (updates.description !== undefined) payload.description = updates.description;
    if (updates.prix_vente !== undefined) payload.prix_vente = updates.prix_vente;
    if (updates.categoria_id !== undefined) payload.categoria_id = updates.categoria_id;
    if (updates.estado !== undefined) payload.estado = updates.estado;
    if (updates.is_best_seller !== undefined) {
      payload.is_best_seller = updates.is_best_seller;
      payload.best_seller_rank = updates.is_best_seller ? updates.best_seller_rank ?? null : null;
    }
    if (shouldUpdateAllowIngredientRemoval) {
      payload.allow_ingredient_removal_extra = updates.allow_ingredient_removal_extra;
    }
    if (shouldUpdateExtras) {
      payload.extras = updates.extras && updates.extras.length > 0 ? updates.extras : null;
    }
    if (imageUrl !== undefined) payload.image = imageUrl;

    if (Object.keys(payload).length > 0) {
      const performUpdate = (updatePayload: Record<string, unknown>) =>
        supabase.from('products').update(updatePayload).eq('id', productId);

      let currentPayload = { ...payload };
      let updateResponse = await performUpdate(currentPayload);
      let updateError = updateResponse.error;

      if (
        updateError &&
        shouldUpdateAllowIngredientRemoval &&
        'allow_ingredient_removal_extra' in currentPayload &&
        isMissingAllowIngredientRemovalExtraColumnError(updateError)
      ) {
        supportsAllowIngredientRemovalExtraColumn = false;
        const { allow_ingredient_removal_extra, ...fallbackPayload } = currentPayload;
        currentPayload = fallbackPayload;
        if (Object.keys(currentPayload).length > 0) {
          updateResponse = await performUpdate(currentPayload);
          updateError = updateResponse.error;
        } else {
          updateError = null;
        }
      } else if (!updateError && shouldUpdateAllowIngredientRemoval) {
        supportsAllowIngredientRemovalExtraColumn = true;
      }

      if (updateError && shouldUpdateExtras && isMissingExtrasColumnError(updateError)) {
        const { extras, ...fallbackPayload } = currentPayload;
        currentPayload = fallbackPayload;
        if (Object.keys(currentPayload).length > 0) {
          updateResponse = await performUpdate(currentPayload);
          updateError = updateResponse.error;
        } else {
          updateError = null;
        }
      }

      if (updateError) {
        throw new Error(updateError.message);
      }
    }

    if (updates.recipe) {
      // Primero entra la receta nueva y después sale la vieja: un corte no deja el plato sin receta.
      const context = 'No se pudo guardar la receta. Guárdala de nuevo';
      const previous = unwrapOr<Array<{ id: string }> | null>(
        await supabase.from('product_recipes').select('id').eq('product_id', productId),
        context,
      );
      if (updates.recipe.length > 0) {
        unwrapOr(
          await supabase.from('product_recipes').insert(
            updates.recipe.map(item => ({
              product_id: productId,
              ingredient_id: item.ingredient_id,
              qte_utilisee: item.qte_utilisee,
            })),
          ),
          context,
        );
      }
      if (previous?.length) {
        unwrapOr(await supabase.from('product_recipes').delete().in('id', previous.map(row => row.id)), context);
      }
    }

    publishOrderChange();
    const updatedProduct = await api.getProductById(productId);
    if (!updatedProduct) {
      throw new Error('Product not found after update');
    }
    return updatedProduct;
  },

  deleteProduct: async (productId: string): Promise<void> => {
    const product = await api.getProductById(productId);
    if (product?.image) {
      const imagePath = product.image.split('/').pop();
      if (imagePath) {
        await supabase.storage.from('product-images').remove([imagePath]);
      }
    }
    // La receta se borra con el producto (on delete cascade).
    unwrapOr(await supabase.from('products').delete().eq('id', productId), 'No se pudo eliminar el producto');
    publishOrderChange();
  },

  createCategory: async (payload: Omit<Category, 'id'>): Promise<Category> => {
    const response = await supabase
      .from('categories')
      .insert(payload)
      .select('id, nom')
      .single();
    const row = unwrap<SupabaseCategoryRow>(response as SupabaseResponse<SupabaseCategoryRow>);
    publishOrderChange();
    return mapCategoryRow(row);
  },

  updateCategory: async (categoryId: string, updates: Partial<Omit<Category, 'id'>>): Promise<Category> => {
    const response = await supabase
      .from('categories')
      .update(updates)
      .eq('id', categoryId)
      .select('id, nom')
      .single();
    const row = unwrap<SupabaseCategoryRow>(response as SupabaseResponse<SupabaseCategoryRow>);
    publishOrderChange();
    return mapCategoryRow(row);
  },

  deleteCategory: async (categoryId: string): Promise<void> => {
    unwrapOr(await supabase.from('categories').delete().eq('id', categoryId), 'No se pudo eliminar la categoría');
    publishOrderChange();
  },

  createIngredient: async (
    newIngredientData: Omit<Ingredient, 'id' | 'stock_actuel' | 'prix_unitaire'>,
  ): Promise<Ingredient> => {
    const response = await supabase
      .from('ingredients')
      .insert({
        nom: newIngredientData.nom,
        unite: newIngredientData.unite,
        stock_minimum: newIngredientData.stock_minimum,
        stock_actuel: 0,
        prix_unitaire: 0,
      })
      .select('id, nom, unite, stock_minimum, stock_actuel, prix_unitaire')
      .single();
    const row = unwrap<SupabaseIngredientRow>(response as SupabaseResponse<SupabaseIngredientRow>);
    notificationsService.publish('notifications_updated');
    return mapIngredientRow(row);
  },

  updateIngredient: async (
    ingredientId: string,
    updates: Partial<Omit<Ingredient, 'id'>>,
  ): Promise<Ingredient> => {
    const response = await supabase
      .from('ingredients')
      .update(updates)
      .eq('id', ingredientId)
      .select('id, nom, unite, stock_minimum, stock_actuel, prix_unitaire')
      .single();
    const row = unwrap<SupabaseIngredientRow>(response as SupabaseResponse<SupabaseIngredientRow>);
    notificationsService.publish('notifications_updated');
    return mapIngredientRow(row);
  },

  resupplyIngredient: async (
    ingredientId: string,
    quantity: number,
    unitPrice: number,
  ): Promise<Ingredient> => {
    if (!Number.isFinite(quantity) || quantity <= 0) {
      throw new Error('Quantity must be a positive number');
    }

    if (!Number.isFinite(unitPrice) || unitPrice < 0) {
      throw new Error('Unit price must be a non-negative number');
    }

    const purchaseQuantity = Number(quantity);
    let updatedRow: SupabaseIngredientRow | undefined;
    // Una venta puede descontar este ingrediente entre la lectura y la escritura: entonces se vuelve a leer.
    for (let vuelta = 0; !updatedRow && vuelta < 8; vuelta += 1) {
      const ingredientResponse = await supabase
        .from('ingredients')
        .select('id, nom, unite, stock_minimum, stock_actuel, prix_unitaire')
        .eq('id', ingredientId)
        .single();
      const ingredientRow = unwrap<SupabaseIngredientRow>(
        ingredientResponse as SupabaseResponse<SupabaseIngredientRow>,
      );

      const currentStock = toNumber(ingredientRow.stock_actuel) ?? 0;
      const currentPrice = toNumber(ingredientRow.prix_unitaire) ?? 0;
      const totalStock = currentStock + purchaseQuantity;
      const totalCost = currentStock * currentPrice + purchaseQuantity * unitPrice;

      const updateResponse = await supabase
        .from('ingredients')
        .update({
          stock_actuel: totalStock,
          prix_unitaire: totalStock > 0 ? totalCost / totalStock : 0,
        })
        .eq('id', ingredientId)
        .gte('stock_actuel', currentStock - 0.000001)
        .lte('stock_actuel', currentStock + 0.000001)
        .select('id, nom, unite, stock_minimum, stock_actuel, prix_unitaire');
      [updatedRow] = unwrap<SupabaseIngredientRow[]>(updateResponse as SupabaseResponse<SupabaseIngredientRow[]>);
    }
    if (!updatedRow) {
      throw new Error('No se pudo agregar la compra. Inténtalo de nuevo.');
    }

    const purchaseResponse = await supabase.from('purchases').insert({
      ingredient_id: ingredientId,
      quantite_achetee: purchaseQuantity,
      prix_total: purchaseQuantity * unitPrice,
      date_achat: new Date().toISOString(),
    });

    if (purchaseResponse.error) {
      throw new Error('El stock ya subió, pero la compra no quedó anotada en el historial. No la agregues otra vez.');
    }

    notificationsService.publish('notifications_updated');
    return mapIngredientRow(updatedRow);
  },

  deleteIngredient: async (ingredientId: string): Promise<{ success: boolean }> => {
    const relatedRecipesResponse = await supabase
      .from('product_recipes')
      .select('ingredient_id, product_id, qte_utilisee')
      .eq('ingredient_id', ingredientId)
      .limit(1);

    // Borrar un ingrediente también borraría sus líneas de receta: si no se pudo comprobar, no se borra.
    const relatedRecipes = unwrapOr<unknown[] | null>(relatedRecipesResponse, 'No se pudo comprobar si está en una receta');

    if (relatedRecipes && relatedRecipes.length > 0) {
      return { success: false };
    }

    unwrapOr(await supabase.from('ingredients').delete().eq('id', ingredientId), 'No se pudo eliminar el ingrediente');
    notificationsService.publish('notifications_updated');
    return { success: true };
  },

  getKitchenOrders: async (): Promise<KitchenTicket[]> => {
    const response = await runOrdersQueryWithFallback(query => query.eq('estado_cocina', 'recibido'));
    const rows = unwrap<SupabaseOrderRow[]>(response as SupabaseResponse<SupabaseOrderRow[]>);
    const orders = rows.map(mapOrderRow);

    const tickets: KitchenTicket[] = [];

    orders.forEach(order => {
      const sentItems = order.items.filter(item => item.estado === 'enviado');
      if (sentItems.length === 0) {
        return;
      }

      const groups = sentItems.reduce((acc, item) => {
        const key = item.date_envoi ?? order.date_envoi_cuisine ?? order.date_creation;
        const group = acc.get(key) ?? [];
        group.push(item);
        acc.set(key, group);
        return acc;
      }, new Map<number, OrderItem[]>());

      groups.forEach((items, key) => {
        tickets.push({
          ...order,
          items,
          date_envoi_cuisine: key,
          ticketKey: `${order.id}-${key}`,
        });
      });
    });

    return tickets.sort((a, b) => {
      const aTime = a.date_envoi_cuisine ?? a.date_creation;
      const bTime = b.date_envoi_cuisine ?? b.date_creation;
      return aTime - bTime;
    });
  },

  getTakeawayOrders: async (): Promise<{ pending: Order[]; ready: Order[] }> => {
    // Se filtra en la base: esta lista se relee cada 10 segundos y el historial no hace falta.
    const [pending, ready] = await Promise.all(
      [
        (query: ReturnType<typeof selectOrdersQuery>) => query.eq('statut', 'pendiente_validacion').eq('estado_cocina', 'no_enviado'),
        (query: ReturnType<typeof selectOrdersQuery>) => query.eq('estado_cocina', 'listo'),
      ].map(async filtrar => {
        const response = await runOrdersQueryWithFallback(query => filtrar(query.in('type', ['a_emporter', 'pedir_en_linea'])));
        return unwrap<SupabaseOrderRow[]>(response as SupabaseResponse<SupabaseOrderRow[]>).map(mapOrderRow);
      }),
    );
    return { pending: pending!, ready: ready! };
  },

  getOrderById: async (orderId: string): Promise<Order | undefined> => {
    const order = await fetchOrderById(orderId);
    if (order && resolverMovimientos(movement => movement.pedidoId === orderId, order.items).length > 0) {
      void procesarExistencias();
    }
    return rememberOrder(order) ?? undefined;
  },

  createOrGetOrderByTableId: async (tableId: string, options?: { couverts?: number }): Promise<Order> => {
    const tableResponse = await supabase
      .from('restaurant_tables')
      .select('id, nom, capacite, statut, commande_id, couverts')
      .eq('id', tableId)
      .maybeSingle();
    const tableRow = unwrapMaybe<SupabaseTableRow>(tableResponse as SupabaseResponse<SupabaseTableRow | null>);

    if (!tableRow) {
      throw new Error('Table not found');
    }

    if (tableRow.commande_id) {
      const existingOrder = await fetchOrderById(tableRow.commande_id);
      // Un pedido ya cerrado no debe seguir ocupando la mesa: se abre uno nuevo.
      if (existingOrder && existingOrder.statut !== 'finalisee') {
        return rememberOrder(existingOrder);
      }
    }

    const couvertsCandidate =
      options?.couverts ??
      tableRow.couverts ??
      (Number.isInteger(tableRow.capacite) && tableRow.capacite > 0 ? tableRow.capacite : null);
    if (!Number.isInteger(couvertsCandidate) || couvertsCandidate <= 0) {
      throw new Error('Elige el número de cubiertos para abrir la mesa.');
    }
    const couvertsForOrder = couvertsCandidate;
    const nowIso = new Date().toISOString();
    const insertResponse = await supabase
      .from('orders')
      .insert({
        type: 'sur_place',
        table_id: tableRow.id,
        table_nom: tableRow.nom,
        couverts: couvertsForOrder,
        statut: 'en_cours',
        estado_cocina: 'no_enviado',
        date_creation: nowIso,
        payment_status: 'unpaid',
        subtotal: 0,
        total_discount: 0,
        total: 0,
      })
      .select('*')
      .single();
    const insertedRow = unwrap<SupabaseOrderRow>(insertResponse as SupabaseResponse<SupabaseOrderRow>);

    const linkQuery = supabase
      .from('restaurant_tables')
      .update({
        statut: 'en_cuisine',
        commande_id: insertedRow.id,
        couverts: couvertsForOrder,
      })
      .eq('id', tableId);
    const linkResponse = await (tableRow.commande_id
      ? linkQuery.eq('commande_id', tableRow.commande_id)
      : linkQuery.is('commande_id', null)
    ).select('id');

    if (linkResponse.error) {
      await discardIncompleteOrder(insertedRow.id);
      throw new Error(`No se pudo abrir la mesa: ${linkResponse.error.message}`);
    }

    if (!linkResponse.data || linkResponse.data.length === 0) {
      // Otra tableta abrió la mesa en el mismo instante: se usa su pedido.
      await discardIncompleteOrder(insertedRow.id);
      const currentTable = await supabase.from('restaurant_tables').select('commande_id').eq('id', tableId).maybeSingle();
      const currentOrderId = unwrapOr<{ commande_id: string | null } | null>(currentTable, 'No se pudo abrir la mesa')?.commande_id;
      const currentOrder = currentOrderId ? await fetchOrderById(currentOrderId) : null;
      if (!currentOrder || currentOrder.statut === 'finalisee') {
        throw new Error('No se pudo abrir la mesa. Inténtalo de nuevo.');
      }
      return rememberOrder(currentOrder);
    }

    publishOrderChange();
    return rememberOrder(mapOrderRow(insertedRow));
  },

  /**
   * Cierra una mesa sin nada enviado a cocina y devuelve las existencias.
   * Con `knownItemIds` solo retira esos platos: si otra tableta agregó otros, el pedido y la mesa se quedan.
   */
  cancelUnsentTableOrder: async (orderId: string, options?: { knownItemIds?: string[] }): Promise<void> => {
    let order = await fetchOrderById(orderId);
    if (!order) {
      resolverMovimientos(movement => movement.pedidoId === orderId, []);
      await procesarExistencias();
      return;
    }

    const hasBeenSent = (current: Order) =>
      current.estado_cocina !== 'no_enviado' || current.items.some(item => item.estado !== 'en_attente');
    if (hasBeenSent(order)) {
      return;
    }

    const known = options?.knownItemIds
      ? new Set(options.knownItemIds.map(id => resolveItemId(orderId, id)))
      : null;
    const isRemoved = (item: OrderItem) => !known || known.has(item.id);
    if (order.items.some(isRemoved)) {
      ({ order } = await saveOrderItems(orderId, {
        items: order.items.filter(item => !isRemoved(item)),
        baseItems: order.items,
        removedItemIds: [],
        payload: {},
        amounts: {},
      }));
    }

    if (order.items.length > 0 || hasBeenSent(order)) {
      publishOrderChange();
      return;
    }

    await releaseTableForOrder(order);
    unwrapOr(
      await supabase.from('orders').delete().eq('id', orderId).eq('estado_cocina', 'no_enviado'),
      'No se pudo cancelar el pedido',
    );
    publishOrderChange();
  },

  // Las dos pasan por updateOrder: mismas columnas, mismos controles de error, mismas cuentas y existencias.
  addOrderItems: async (orderId: string, items: Omit<OrderItem, 'id'>[]): Promise<Order> => {
    const order = await fetchOrderById(orderId);
    if (!order) {
      throw new Error('No se encontró el pedido.');
    }

    const newItems = items.map<OrderItem>(item => ({ ...item, id: nuevoUuid(), estado: 'en_attente' }));
    return api.updateOrder(orderId, { items: [...order.items, ...newItems], baseItems: order.items });
  },

  updateOrderItems: async (orderId: string, items: OrderItem[]): Promise<Order> =>
    api.updateOrder(orderId, { items }),

  /**
   * Con `items`, guarda solo lo que esta tableta cambió desde `baseItems` (o desde su última lectura):
   * los platos que otra tableta agregó, cambió o retiró entretanto se respetan.
   */
  updateOrder: async (
    orderId: string,
    updates: Partial<Order> & { removedItemIds?: string[]; baseItems?: OrderItem[] },
    options?: PublishOrderChangeOptions & {
      /** Platos que no se retiraron porque la cocina ya los tiene. */
      onKeptItems?: (itemIds: string[]) => void;
    },
  ): Promise<Order> => {
    const { items: incomingItems, baseItems, clientInfo, removedItemIds = [], ...rest } = updates;

    const payload: Record<string, unknown> = {};

    if (rest.type) payload.type = rest.type;
    if (rest.table_id !== undefined) payload.table_id = rest.table_id;
    if (rest.table_nom !== undefined) payload.table_nom = rest.table_nom;
    if (rest.couverts !== undefined) payload.couverts = rest.couverts;
    if (rest.statut) payload.statut = rest.statut;
    if (rest.estado_cocina) payload.estado_cocina = rest.estado_cocina;
    if (rest.payment_status) payload.payment_status = rest.payment_status;
    if (rest.payment_method !== undefined) payload.payment_method = rest.payment_method;
    if (rest.payment_receipt_url !== undefined) payload.payment_receipt_url = rest.payment_receipt_url;
    if (rest.receipt_url !== undefined) payload.receipt_url = rest.receipt_url;
    if (rest.promo_code !== undefined) payload.promo_code = rest.promo_code;
    if (rest.profit !== undefined) payload.profit = rest.profit;

    if (rest.date_creation !== undefined) payload.date_creation = toIsoString(rest.date_creation);
    if (rest.date_envoi_cuisine !== undefined) payload.date_envoi_cuisine = toIsoString(rest.date_envoi_cuisine);
    if (rest.date_listo_cuisine !== undefined) payload.date_listo_cuisine = toIsoString(rest.date_listo_cuisine);
    if (rest.date_servido !== undefined) payload.date_servido = toIsoString(rest.date_servido);

    if (clientInfo) {
      payload.client_nom = clientInfo?.nom ?? null;
      payload.client_telephone = clientInfo?.telephone ?? null;
      payload.client_adresse = clientInfo?.adresse ?? null;
    }

    if (incomingItems) {
      const { order, keptItemIds } = await saveOrderItems(orderId, {
        items: incomingItems,
        baseItems,
        removedItemIds,
        payload,
        amounts: { subtotal: rest.subtotal, total_discount: rest.total_discount, total: rest.total },
      });
      publishOrderChange({ includeNotifications: options?.includeNotifications ?? true });
      if (keptItemIds.length > 0) {
        options?.onKeptItems?.(keptItemIds);
      }
      return order;
    }

    if (rest.subtotal !== undefined || rest.total_discount !== undefined || rest.total !== undefined) {
      const existingOrder = await fetchOrderById(orderId);
      if (!existingOrder) {
        throw new Error('No se encontró el pedido.');
      }
      Object.assign(
        payload,
        resolveOrderTotals({
          type: rest.type ?? existingOrder.type,
          items: existingOrder.items,
          subtotal: rest.subtotal ?? (rest.total !== undefined ? undefined : existingOrder.subtotal),
          total_discount: rest.total_discount ?? existingOrder.total_discount,
          total: rest.total ?? existingOrder.total,
        }),
      );
    }

    if (Object.keys(payload).length > 0) {
      await updateOrderRow(orderId, payload, 'No se pudo guardar el pedido');
    }

    publishOrderChange({ includeNotifications: options?.includeNotifications ?? true });
    const updatedOrder = await fetchOrderById(orderId);
    if (!updatedOrder) {
      throw new Error('Order not found after update');
    }
    return rememberOrder(updatedOrder);
  },

  sendOrderToKitchen: async (orderId: string, itemIds?: string[]): Promise<Order> => {
    const order = await fetchOrderById(orderId);
    if (!order) {
      throw new Error('Order not found');
    }

    const pendingItems = order.items.filter(item => item.estado === 'en_attente');

    const itemsToSend = (() => {
      if (!itemIds || itemIds.length === 0) {
        return pendingItems;
      }

      const idsToSend = new Set(itemIds);
      return pendingItems.filter(item => idsToSend.has(item.id));
    })();

    if (itemsToSend.length === 0) {
      return order;
    }

    const persistedIds = itemsToSend.filter(item => isUuid(item.id)).map(item => item.id);
    if (persistedIds.length === 0) {
      return order;
    }

    const nowIso = new Date().toISOString();
    const context = 'No se pudo enviar a cocina';
    // Solo los que siguen pendientes: otra tableta pudo enviarlos ya, y la cocina marcarlos como listos.
    const sentRows =
      unwrapOr<Array<{ id: string }>>(
        await supabase
          .from('order_items')
          .update({ estado: 'enviado', date_envoi: nowIso })
          .in('id', persistedIds)
          .eq('estado', 'en_attente')
          .select('id'),
        context,
      ) ?? [];
    if (sentRows.length === 0) {
      return rememberOrder((await fetchOrderById(orderId)) ?? order);
    }

    try {
      await updateOrderRow(
        orderId,
        { estado_cocina: 'recibido', date_envoi_cuisine: nowIso, ...orderTotalsPayload(order) },
        context,
      );
    } catch (error) {
      // Sin esto los platos quedarían como enviados sin que la cocina los vea.
      const revert = await supabase
        .from('order_items')
        .update({ estado: 'en_attente', date_envoi: null })
        .in('id', sentRows.map(row => row.id))
        .eq('estado', 'enviado');
      if (revert.error) {
        console.error('No se pudieron devolver los platos a pendiente', revert.error);
      }
      throw error;
    }

    await updateTableStatusForOrder(order, 'en_cuisine');

    publishOrderChange();
    // Si otra tableta cambió platos en este instante, las cuentas se corrigen aquí.
    const updatedOrder = (await settleOrder(orderId))?.order;
    if (!updatedOrder) {
      throw new Error('Order not found after sending to kitchen');
    }
    return rememberOrder(updatedOrder);
  },

  markOrderAsReady: async (orderId: string): Promise<Order> => {
    const order = await fetchOrderById(orderId);
    if (!order) {
      throw new Error('No se encontró el pedido.');
    }
    if (order.statut === 'finalisee') {
      return order;
    }

    await updateOrderRow(
      orderId,
      { estado_cocina: 'listo', date_listo_cuisine: new Date().toISOString(), ...orderTotalsPayload(order) },
      'No se pudo marcar el pedido como listo',
    );
    await updateTableStatusForOrder(order, 'para_entregar');

    publishOrderChange();
    // Si otra tableta cambió platos en este instante, las cuentas se corrigen aquí.
    const updatedOrder = (await settleOrder(orderId))?.order;
    if (!updatedOrder) {
      throw new Error('Order not found after ready update');
    }
    return rememberOrder(updatedOrder);
  },

  markOrderAsServed: async (orderId: string): Promise<Order> => {
    const order = await fetchOrderById(orderId);
    if (!order) {
      throw new Error('No se encontró el pedido.');
    }
    if (order.statut === 'finalisee') {
      return order;
    }

    await updateOrderRow(
      orderId,
      { estado_cocina: 'servido', date_servido: new Date().toISOString(), ...orderTotalsPayload(order) },
      'No se pudo marcar el pedido como entregado',
    );
    await updateTableStatusForOrder(order, 'para_pagar');

    publishOrderChange();
    // Si otra tableta cambió platos en este instante, las cuentas se corrigen aquí.
    const updatedOrder = (await settleOrder(orderId))?.order;
    if (!updatedOrder) {
      throw new Error('Order not found after serve update');
    }
    return rememberOrder(updatedOrder);
  },

  /** `expectedTotal`: total que ve el mesero. Si otra tableta cambió la cuenta, no se cobra y se avisa. */
  finalizeOrder: async (
    orderId: string,
    paymentMethod: Order['payment_method'],
    receiptUrl?: string,
    options?: { expectedTotal?: number },
  ): Promise<Order> =>
    closeOrder(orderId, {
      method: paymentMethod,
      received: true,
      receiptUrl: receiptUrl ?? null,
      expectedTotal: options?.expectedTotal,
    }),

  submitCustomerOrder: async (orderData: {
    items: OrderItem[];
    clientInfo?: { nom: string; telephone: string; adresse?: string };
    receipt_url?: string;
    total?: number;
    subtotal?: number;
    total_discount?: number;
    promo_code?: string;
    applied_promotions?: any;
  }): Promise<Order> => {
    const now = new Date();
    const nowIso = now.toISOString();

    const insertResponse = await supabase
      .from('orders')
      .insert({
        type: 'a_emporter',
        couverts: 1,
        statut: 'pendiente_validacion',
        estado_cocina: 'no_enviado',
        date_creation: nowIso,
        payment_status: 'unpaid',
        ...resolveOrderTotals({ ...orderData, type: 'a_emporter' }),
        client_nom: orderData.clientInfo?.nom ?? null,
        client_telephone: orderData.clientInfo?.telephone ?? null,
        client_adresse: orderData.clientInfo?.adresse ?? null,
        receipt_url: orderData.receipt_url ?? null,
        promo_code: orderData.promo_code ?? null,
        applied_promotions: orderData.applied_promotions ? JSON.stringify(orderData.applied_promotions) : null,
      })
      .select("*")
      .single();
    const orderRow = unwrap<SupabaseOrderRow>(insertResponse as SupabaseResponse<SupabaseOrderRow>);

    if (orderData.items.length > 0) {
      const insertResult = await runOrderItemsMutationWithSelectedExtrasFallback(includeSelectedExtras =>
        supabase
          .from('order_items')
          .insert(
            orderData.items.map(item => {
              const isValidUUID =
                item.produitRef &&
                /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(item.produitRef);

              return applyOrderItemSelectedExtras(
                {
                  order_id: orderRow.id,
                  produit_id: isValidUUID ? item.produitRef : null,
                  nom_produit: item.nom_produit,
                  prix_unitaire: item.prix_unitaire,
                  quantite: item.quantite,
                  excluded_ingredients: item.excluded_ingredients ?? [],
                  commentaire: item.commentaire,
                  estado: item.estado ?? 'en_attente',
                  date_envoi: item.date_envoi ? new Date(item.date_envoi).toISOString() : null,
                },
                item.selected_extras,
                includeSelectedExtras,
              );
            }),
          ) as Promise<SupabaseResponse<OrderItem[]>>,
      );
      if (insertResult.error) {
        console.error('Error inserting order items:', insertResult.error);
        await discardIncompleteOrder(orderRow.id);
        throw new Error(`Failed to insert order items: ${insertResult.error.message}`);
      }
    }

    publishOrderChange();
    const enrichedOrder = await fetchOrderById(orderRow.id);
    if (!enrichedOrder) {
      throw new Error('Order not found after creation');
    }
    return enrichedOrder;
  },

  getCustomerOrderStatus: async (orderId: string): Promise<Order | null> => {
    return fetchOrderById(orderId);
  },

  /** Validar es confirmar que el pago llegó: sin pago recibido y medio de pago, el pedido no va a cocina. */
  validateTakeawayOrder: async (orderId: string, payment: OrderPayment = {}): Promise<Order> => {
    const order = await fetchOrderById(orderId);
    if (!order) {
      throw new Error('No se encontró el pedido.');
    }
    if (order.statut === 'rechazado') {
      throw new Error('Este pedido ya se rechazó en otra pantalla.');
    }
    if (order.statut !== 'pendiente_validacion') {
      return order;
    }
    const method = payment.method ?? order.payment_method;
    if (payment.received !== true || !method) {
      throw new Error('Confirma el pago recibido y el medio de pago antes de enviar el pedido a cocina.');
    }

    const nowIso = new Date().toISOString();
    const context = 'No se pudo validar el pedido';
    // Los platos primero: la cocina solo lee pedidos « recibido », así nunca recibe un pedido pagado con platos sin
    // enviar, y si algo falla sigue en la lista. Solo los que esperan: una segunda validación no los reescribe.
    unwrapOr(
      await supabase
        .from('order_items')
        .update({ estado: 'enviado', date_envoi: nowIso })
        .eq('order_id', orderId)
        .eq('estado', 'en_attente'),
      context,
    );

    const payload: OrderRowUpdate = {
      statut: 'en_cours',
      estado_cocina: 'recibido',
      date_envoi_cuisine: nowIso,
      payment_method: method,
      payment_status: 'paid',
      ...orderTotalsPayload(order),
    };
    // Solo si sigue por validar: otra pantalla pudo validarlo mientras tanto.
    const response = await supabase
      .from('orders')
      .update(payload)
      .eq('id', orderId)
      .eq('statut', 'pendiente_validacion')
      .select('id');
    const rows = unwrapOr<Array<{ id: string }>>(response, context) ?? [];

    publishOrderChange();
    const updatedOrder = await fetchOrderById(orderId);
    if (!updatedOrder) {
      throw new Error(`${context}: ya no existe.`);
    }
    if (updatedOrder.statut === 'rechazado') {
      throw new Error('Este pedido ya se rechazó en otra pantalla.');
    }
    if (rows.length === 0 && updatedOrder.statut === 'pendiente_validacion') {
      throw new Error(`${context}: la base no guardó el cambio.`);
    }
    return updatedOrder;
  },

  /** La base lo hace todo de una vez: saca el pedido de la lista y devuelve sus existencias y sus promociones. */
  rejectTakeawayOrder: async (orderId: string): Promise<void> => {
    const response = await supabase.rpc('rechazar_pedido', { p_id: orderId });
    publishOrderChange();
    unwrapOr(response, 'No se pudo rechazar el pedido');
  },

  /** Sin `payment`, se conservan el medio y el estado de pago del pedido. */
  markTakeawayAsDelivered: async (orderId: string, payment: OrderPayment = {}): Promise<Order> =>
    closeOrder(orderId, payment, { estado_cocina: 'entregada' }),

  /** `conExistencias: false`: el perfil no ve los ingredientes y no hace falta leerlos. */
  getNotificationCounts: async ({ conExistencias = true }: { conExistencias?: boolean } = {}): Promise<NotificationCounts> => {
    // Solo los pedidos que algún aviso cuenta.
    const response = await runOrdersQueryWithFallback(query =>
      query.or('estado_cocina.in.(recibido,listo),and(statut.eq.pendiente_validacion,estado_cocina.eq.no_enviado)'),
    );
    const rows = unwrap<SupabaseOrderRow[]>(response as SupabaseResponse<SupabaseOrderRow[]>);
    const orders = rows.map(mapOrderRow);

    const isTakeawayOrder = (order: Order) => order.type === 'a_emporter' || order.type === 'pedir_en_linea';

    return {
      pendingTakeaway: orders.filter(order => isTakeawayOrder(order) && order.statut === 'pendiente_validacion' && order.estado_cocina === 'no_enviado').length,
      readyTakeaway: orders.filter(order => isTakeawayOrder(order) && order.estado_cocina === 'listo').length,
      kitchenOrders: orders.filter(order => order.estado_cocina === 'recibido').length,
      lowStockIngredients: conExistencias
        ? (await fetchIngredients()).filter(ingredient => ingredient.stock_actuel <= ingredient.stock_minimum).length
        : 0,
      readyForService: orders.filter(order => order.type === 'sur_place' && order.estado_cocina === 'listo').length,
    };
  },

  generateDailyReport: async (): Promise<DailyReport> => {
    const now = new Date();
    const start = getBusinessDayStart(now);
    const startIso = start.toISOString();

    clearRoleLoginsBefore(startIso);

    const [ordersResponse, categories, ingredients, productRowsResponse] = await Promise.all([
      // La fecha de referencia (abajo) es una de estas tres: nada anterior puede entrar en el informe.
      leerPedidos(query =>
        query
          .eq('statut', 'finalisee')
          .or(`date_servido.gte.${startIso},date_listo_cuisine.gte.${startIso},date_creation.gte.${startIso}`),
      ),
      fetchCategories(),
      fetchIngredients(),
      runProductsQueryWithFallback((query, _includeBestSellerColumns, _includeExtrasColumn) => query),
    ]);
    let roleLoginsResult: RoleLogin[] = [];
    let roleLoginsUnavailable = false;
    try {
      roleLoginsResult = await fetchRoleLoginsSince(startIso);
    } catch (error) {
      console.warn('Failed to fetch role logins for daily report', error);
      roleLoginsUnavailable = true;
    }
    const rows = unwrap<SupabaseOrderRow[]>(ordersResponse as SupabaseResponse<SupabaseOrderRow[]>);
    const allOrders = rows.map(mapOrderRow);
    const startTime = start.getTime();
    const endTime = now.getTime();
    const orders = allOrders.filter(order => {
      const referenceDate = order.date_servido ?? order.date_listo_cuisine ?? order.date_creation;
      return referenceDate >= startTime && referenceDate <= endTime;
    });

    const financialSnapshotCache = new Map<string, ReturnType<typeof computeOrderFinancialSnapshot>>();
    const getSnapshotForOrder = (order: Order) => {
      const cached = financialSnapshotCache.get(order.id);
      if (cached) {
        return cached;
      }
      const snapshot = computeOrderFinancialSnapshot(order);
      financialSnapshotCache.set(order.id, snapshot);
      return snapshot;
    };

    const clientsSurPlace = orders.reduce(
      (sum, order) => sum + (order.type === 'sur_place' ? Math.max(order.couverts ?? 0, 0) : 0),
      0,
    );
    const clientsEnLigne = orders.filter(order => order.type === 'pedir_en_linea').length;
    const clientsDuJour = clientsSurPlace + clientsEnLigne;

    let ventesDuJour = 0;
    let totalDomicilios = 0;
    let totalPromotionsApplied = 0;

    const ingredientMap = new Map(ingredients.map(ingredient => [ingredient.id, ingredient]));
    const productRows = unwrap<SupabaseProductRow[]>(productRowsResponse as SupabaseResponse<SupabaseProductRow[]>);
    const productMap = new Map(
      productRows.map(row => {
        const product = mapProductRow(row, ingredientMap);
        return [product.id, product] as const;
      }),
    );

    const categoryMap = new Map(categories.map(category => [category.id, category.nom]));

    const soldProductsByCategory = new Map<string, { categoryName: string; products: SoldProduct[] }>();
    orders.forEach(order => {
      const snapshot = getSnapshotForOrder(order);
      ventesDuJour += snapshot.totalRevenue;
      totalDomicilios += resolveDeliveryRevenue(order);
      totalPromotionsApplied += snapshot.totalDiscount;
      order.items.forEach((item, index) => {
        const product = productMap.get(item.produitRef);
        const categoryName = product ? categoryMap.get(product.categoria_id) ?? 'Sin categoría' : 'Sin categoría';
        const categoryId = product ? product.categoria_id : 'unknown';
        const entry = soldProductsByCategory.get(categoryId) ?? { categoryName, products: [] };
        const existingProduct = entry.products.find(productItem =>
          item.produitRef ? productItem.id === item.produitRef : !productItem.id && productItem.name === item.nom_produit,
        );
        const netTotal = snapshot.netPerItem[index] ?? item.prix_unitaire * item.quantite;
        if (existingProduct) {
          existingProduct.quantity += item.quantite;
          existingProduct.totalSales += netTotal;
        } else {
          entry.products.push({
            id: item.produitRef,
            name: item.nom_produit,
            quantity: item.quantite,
            totalSales: netTotal,
          });
        }
        soldProductsByCategory.set(categoryId, entry);
      });
    });

    soldProductsByCategory.forEach(category => {
      category.products.sort((a, b) => b.quantity - a.quantity);
    });

    const { extrasUsage, removedIngredients } = aggregateIngredientAdjustments(
      orders,
      productMap,
      ingredientMap,
    );

    const ingredientsStockBas = ingredients.filter(
      ingredient => ingredient.stock_actuel <= ingredient.stock_minimum,
    );

    const panierMoyen = orders.length > 0 ? ventesDuJour / orders.length : 0;

    return {
      generatedAt: now.toISOString(),
      startDate: start.toISOString(),
      clientsDuJour,
      clientsSurPlace,
      clientsEnLigne,
      panierMoyen,
      ventesDuJour,
      totalDomicilios,
      totalPromotionsApplied,
      soldProducts: Array.from(soldProductsByCategory.values()),
      extraIngredientsUsage: extrasUsage,
      removedIngredients,
      lowStockIngredients: ingredientsStockBas,
      roleLogins: roleLoginsResult,
      roleLoginsUnavailable,
    };
  },

  getSalesHistory: async (): Promise<Sale[]> => {
    const response = await leerTodo<SupabaseSaleRow>(
      (desde, hasta) =>
        supabase
          .from('sales')
          .select('*')
          .order('sale_date', { ascending: false })
          .order('id')
          .range(desde, hasta) as unknown as Promise<SupabaseResponse<SupabaseSaleRow[]>>,
    );
    return unwrap(response).map(mapSaleRow);
  },

  getFinalizedOrders: async (): Promise<Order[]> => {
    const response = await leerPedidos(query => query.eq('statut', 'finalisee'));
    return unwrap(response).map(mapOrderRow);
  },

  createOrder: async (order: Partial<Order>): Promise<Order> => {
    const normalizedType = resolveOrderType((order.order_type as string | undefined) ?? (order.type as string | undefined));
    const normalizedStatut = resolveOrderStatut((order.status as string | undefined) ?? (order.statut as string | undefined));
    const normalizedPaymentStatus = resolvePaymentStatus(order.payment_status as string | undefined);

    // Préparer les données de la commande
    const normalizedPaymentMethod = resolvePaymentMethod(order.payment_method as string | undefined);

    const orderPayload: Record<string, unknown> = {
      type: normalizedType,
      statut: normalizedStatut,
      estado_cocina: 'no_enviado',
      payment_status: normalizedPaymentStatus,
      date_creation: new Date().toISOString(),
      ...resolveOrderTotals({
        type: normalizedType,
        items: order.items ?? [],
        subtotal: order.subtotal,
        total_discount: order.total_discount,
        total: order.total,
      }),
      promo_code: order.promo_code || null,
      applied_promotions: order.applied_promotions ? JSON.stringify(order.applied_promotions) : null,
      payment_method: normalizedPaymentMethod,
      payment_receipt_url: order.receipt_url || null,
      receipt_url: order.receipt_url || null,
      client_nom: order.client_name || order.clientInfo?.nom || null,
      client_telephone: order.client_phone || order.clientInfo?.telephone || null,
      client_adresse: order.client_address || order.clientInfo?.adresse || null,
    };

    // Insérer la commande dans la base de données
    const orderResponse = await supabase
      .from('orders')
      .insert(orderPayload)
      .select(`
        id,
        numero,
        domicilio,
        type,
        table_id,
        table_nom,
        couverts,
        statut,
        estado_cocina,
        date_creation,
        date_envoi_cuisine,
        date_listo_cuisine,
        date_servido,
        payment_status,
        total,
        profit,
        payment_method,
        payment_receipt_url,
        client_nom,
        client_telephone,
        client_adresse,
        receipt_url,
        subtotal,
        total_discount,
        promo_code,
        applied_promotions
      `)
      .single();

    const insertedOrder = unwrap<SupabaseOrderRow>(orderResponse as SupabaseResponse<SupabaseOrderRow>);

    // Insérer les items de la commande
    const insertedItems: OrderItem[] = [];
    const orderItems = Array.isArray(order.items) ? order.items : [];
    const itemsWithValidProduct = orderItems.filter(item => isValidUuid(item.produitRef));
    if (itemsWithValidProduct.length > 0) {
      const itemsResponse = await runOrderItemsMutationWithSelectedExtrasFallback(includeSelectedExtras => {
        const payload = itemsWithValidProduct.map(item =>
          applyOrderItemSelectedExtras(
            {
              order_id: insertedOrder.id,
              produit_id: item.produitRef,
              nom_produit: item.nom_produit,
              prix_unitaire: item.prix_unitaire,
              quantite: item.quantite,
              excluded_ingredients: item.excluded_ingredients || [],
              commentaire: item.commentaire || null,
              estado: 'en_attente',
            },
            item.selected_extras,
            includeSelectedExtras,
          ),
        );

        return supabase
          .from('order_items')
          .insert(payload)
          .select('*') as Promise<SupabaseResponse<SupabaseOrderItemRow[]>>;
      });
      if (itemsResponse.error) {
        await discardIncompleteOrder(insertedOrder.id);
      }
      const items = unwrap<SupabaseOrderItemRow[]>(itemsResponse as SupabaseResponse<SupabaseOrderItemRow[]>);
      insertedItems.push(...items.map(mapOrderItemRow));
    }

    const supplementalItems = orderItems
      .filter(item => !isValidUuid(item.produitRef))
      .map<OrderItem>(item => ({
        id: item.id ?? `local-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        produitRef: item.produitRef,
        nom_produit: item.nom_produit,
        prix_unitaire: item.prix_unitaire,
        quantite: item.quantite,
        excluded_ingredients: item.excluded_ingredients ?? [],
        commentaire: item.commentaire ?? '',
        estado: item.estado ?? 'en_attente',
        date_envoi: item.date_envoi,
        selected_extras: item.selected_extras ?? [],
      }));

    const orderedItems: OrderItem[] = [];
    const insertedQueue = [...insertedItems];
    for (const originalItem of orderItems) {
      if (isValidUuid(originalItem.produitRef)) {
        const nextInserted = insertedQueue.shift();
        if (nextInserted) {
          const mergedSelectedExtras =
            nextInserted.selected_extras && nextInserted.selected_extras.length > 0
              ? nextInserted.selected_extras
              : originalItem.selected_extras ?? [];

          orderedItems.push({
            ...nextInserted,
            selected_extras: mergedSelectedExtras,
          });
        }
      } else {
        const supplemental = supplementalItems.shift();
        if (supplemental) {
          orderedItems.push(supplemental);
        }
      }
    }

    if (orderedItems.length === 0 && insertedItems.length > 0) {
      orderedItems.push(...insertedItems);
    }

    // Construire l'objet Order final directement à partir des données insérées
    const finalItems = orderedItems.length > 0 ? orderedItems : insertedItems;

    const finalOrder: Order = {
      id: insertedOrder.id,
      type: insertedOrder.type,
      table_id: insertedOrder.table_id ?? undefined,
      table_nom: insertedOrder.table_nom ?? undefined,
      couverts: insertedOrder.couverts ?? 0,
      statut: insertedOrder.statut,
      estado_cocina: insertedOrder.estado_cocina,
      date_creation: toTimestamp(insertedOrder.date_creation) ?? Date.now(),
      date_envoi_cuisine: toTimestamp(insertedOrder.date_envoi_cuisine),
      date_listo_cuisine: toTimestamp(insertedOrder.date_listo_cuisine),
      date_servido: toTimestamp(insertedOrder.date_servido),
      payment_status: insertedOrder.payment_status,
      items: finalItems,
      total: toNumber(insertedOrder.total) ?? 0,
      profit: toNumber(insertedOrder.profit),
      payment_method: insertedOrder.payment_method ?? undefined,
      payment_receipt_url: insertedOrder.payment_receipt_url ?? undefined,
      receipt_url: insertedOrder.receipt_url ?? undefined,
      subtotal: toNumber(insertedOrder.subtotal),
      total_discount: toNumber(insertedOrder.total_discount),
      promo_code: insertedOrder.promo_code ?? undefined,
      applied_promotions: insertedOrder.applied_promotions ? (typeof insertedOrder.applied_promotions === 'string' ? JSON.parse(insertedOrder.applied_promotions) : insertedOrder.applied_promotions) : undefined,
      shipping_cost: typeof order.shipping_cost === 'number' ? order.shipping_cost : undefined,
    };

    if (insertedOrder.client_nom || insertedOrder.client_telephone || insertedOrder.client_adresse) {
      finalOrder.clientInfo = {
        nom: insertedOrder.client_nom ?? '',
        telephone: insertedOrder.client_telephone ?? '',
        adresse: insertedOrder.client_adresse ?? undefined,
      };
    }

    confirmarMovimientos(
      anotarMovimientos(
        finalItems
          .filter(item => isUuid(item.id) && isUuid(item.produitRef) && item.quantite > 0)
          .map(item => ({ tipo: 'tomar', pedidoId: finalOrder.id, plato: item, origenId: item.id, de: 0, a: item.quantite })),
      ),
    );
    await procesarExistencias();

    publishOrderChange({ includeNotifications: true });
    return finalOrder;
  },

  logins: {
    fetchSince: fetchRoleLoginsSince,
    clearBefore: clearRoleLoginsBefore,
    log: logRoleLogin,
  },

  getOnlineOrderingSchedules: async (): Promise<WeeklySchedule | null> => {
    const response = await supabase
      .from('online_ordering_schedules')
      .select('day_of_week, start_time, end_time, closed')
      .order('day_of_week');

    const rows = unwrap<Array<{
      day_of_week: keyof WeeklySchedule;
      start_time: string;
      end_time: string;
      closed: boolean;
    }>>(response as SupabaseResponse<Array<{
      day_of_week: keyof WeeklySchedule;
      start_time: string;
      end_time: string;
      closed: boolean;
    }>>);

    if (rows.length === 0) {
      return null;
    }

    const schedule: Partial<WeeklySchedule> = {};
    for (const row of rows) {
      schedule[row.day_of_week] = {
        startTime: row.start_time,
        endTime: row.end_time,
        closed: row.closed,
      };
    }

    return schedule as WeeklySchedule;
  },

  updateOnlineOrderingSchedules: async (weeklySchedule: WeeklySchedule): Promise<WeeklySchedule> => {
    const days: Array<keyof WeeklySchedule> = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];
    
    const upsertData = days.map(day => ({
      day_of_week: day,
      start_time: weeklySchedule[day].startTime,
      end_time: weeklySchedule[day].endTime,
      closed: weeklySchedule[day].closed,
    }));

    const response = await supabase
      .from('online_ordering_schedules')
      .upsert(upsertData, { onConflict: 'day_of_week' })
      .select('day_of_week, start_time, end_time, closed');

    const rows = unwrap<Array<{
      day_of_week: keyof WeeklySchedule;
      start_time: string;
      end_time: string;
      closed: boolean;
    }>>(response as SupabaseResponse<Array<{
      day_of_week: keyof WeeklySchedule;
      start_time: string;
      end_time: string;
      closed: boolean;
    }>>);

    const schedule: Partial<WeeklySchedule> = {};
    for (const row of rows) {
      schedule[row.day_of_week] = {
        startTime: row.start_time,
        endTime: row.end_time,
        closed: row.closed,
      };
    }

    return schedule as WeeklySchedule;
  },
};

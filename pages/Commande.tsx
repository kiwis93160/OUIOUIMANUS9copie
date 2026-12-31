import React, { useEffect, useState, useCallback, useMemo, useRef } from 'react';
import type { MutableRefObject } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { api } from '../services/api';
import { useAuth } from '../contexts/AuthContext';
import { PAYMENTS_PERMISSION_KEY } from '../constants';
import { uploadPaymentReceipt } from '../services/cloudinary';
import { Order, Product, Category, OrderItem, Ingredient, SelectedProductExtraOption } from '../types';
import PaymentModal from '../components/PaymentModal';
import Modal from '../components/Modal';
import { createOrderItemsSnapshot, areOrderItemSnapshotsEqual, type OrderItemsSnapshot } from '../utils/orderSync';
import ProductGrid, { ProductStockStatus, ProductStockStatusMap } from '../components/commande/ProductGrid';
import OrderSummary from '../components/commande/OrderSummary';
import ItemCustomizationModal, { type ItemCustomizationResult } from '../components/commande/ItemCustomizationModal';
import { resolveOrderTotals } from '../utils/orderTotals';
import { planOrderItemChanges } from '../utils/orderMerge';
import { PLATO_EMPEZADO, cocinaYaEmpezo } from '../utils/platoEmpezado';
import { nuevoUuid } from '../services/existencias';
import { createIngredientNameMap } from '../utils/ingredientNames';
import { sortCategoriesForMenu, sortProductsForMenu } from '../utils/menuCategoryOrder';

/** Cada cuánto se leen los cambios de las otras tabletas si no llega ningún aviso. */
const REFRESH_INTERVAL_MS = 8000;

const errorMessage = (error: unknown, fallback: string) =>
    error instanceof Error && error.message ? error.message : fallback;

/** Pedido abierto de una mesa, sin crear nada: lo usa el perfil de solo lectura. */
const findOpenOrderByTableId = async (tableId: string): Promise<Order | null> => {
    const table = (await api.getTables()).find(candidate => candidate.id === tableId);
    return table?.commandeId ? (await api.getOrderById(table.commandeId)) ?? null : null;
};

const cloneOrder = (order: Order): Order => JSON.parse(JSON.stringify(order));

const normalizeComment = (value?: string | null) => (value ?? '').trim();

const haveSameExcludedIngredients = (a: string[] = [], b: string[] = []) => {
    if (a.length !== b.length) {
        return false;
    }

    const sortedA = [...a].sort();
    const sortedB = [...b].sort();

    return sortedA.every((value, index) => value === sortedB[index]);
};

const normalizeSelectedExtras = (extras?: SelectedProductExtraOption[]) => {
    if (!extras || extras.length === 0) {
        return [] as string[];
    }

    return extras
        .map(extra => `${extra.extraName}:::${extra.optionName}:::${extra.price}:::${extra.ingredient_id ?? ''}`)
        .sort();
};

const haveSameSelectedExtras = (
    a?: SelectedProductExtraOption[],
    b?: SelectedProductExtraOption[],
) => {
    const normalizedA = normalizeSelectedExtras(a);
    const normalizedB = normalizeSelectedExtras(b);

    if (normalizedA.length !== normalizedB.length) {
        return false;
    }

    return normalizedA.every((value, index) => value === normalizedB[index]);
};

const calculateExtrasTotal = (extras?: SelectedProductExtraOption[]) => {
    if (!extras || extras.length === 0) {
        return 0;
    }

    return extras.reduce((sum, extra) => sum + extra.price, 0);
};

export const mergeProductIntoPendingItems = (
    items: OrderItem[],
    product: Product,
    result: ItemCustomizationResult,
    generateId: () => string,
    defaultExcludedIngredients: string[] = [],
): OrderItem[] => {
    const trimmedComment = normalizeComment(result.comment);
    const isCommentBlank = trimmedComment.length === 0;
    const sanitizedQuantity = Number.isFinite(result.quantity)
        ? Math.max(1, Math.floor(result.quantity))
        : 1;
    const selectedExtras = result.selectedExtras ?? [];
    const extrasTotal = calculateExtrasTotal(selectedExtras);
    const unitPrice = product.prix_vente + extrasTotal;
    const resolvedExcludedIngredients = result.excludedIngredientIds?.length
        ? [...result.excludedIngredientIds]
        : [...defaultExcludedIngredients];

    // Ne fusionner que les items sans commentaire pour éviter d'écraser un message existant
    const existingIndex = isCommentBlank
        ? items.findIndex(
            item => item.produitRef === product.id
                && item.estado === 'en_attente'
                && normalizeComment(item.commentaire) === ''
                && haveSameExcludedIngredients(item.excluded_ingredients ?? [], resolvedExcludedIngredients)
                && haveSameSelectedExtras(item.selected_extras, selectedExtras),
        )
        : -1;

    if (existingIndex > -1) {
        return items.map((item, index) => (
            index === existingIndex
                ? { ...item, quantite: item.quantite + sanitizedQuantity }
                : item
        ));
    }

    const newItem: OrderItem = {
        id: generateId(),
        produitRef: product.id,
        nom_produit: product.nom_produit,
        prix_unitaire: unitPrice,
        quantite: sanitizedQuantity,
        excluded_ingredients: resolvedExcludedIngredients,
        commentaire: trimmedComment,
        estado: 'en_attente',
        selected_extras: selectedExtras.length > 0 ? [...selectedExtras] : undefined,
    };

    return [...items, newItem];
};

type OrderItemsSnapshotCache = {
    source: OrderItem[];
    snapshot: OrderItemsSnapshot;
};

const EMPTY_ORDER_ITEMS_SNAPSHOT = createOrderItemsSnapshot([]);

const Commande: React.FC = () => {
    const { tableId } = useParams<{ tableId: string }>();
    const navigate = useNavigate();
    
    const [order, setOrder] = useState<Order | null>(null);
    const [originalOrder, setOriginalOrder] = useState<Order | null>(null);
    const [products, setProducts] = useState<Product[]>([]);
    const [categories, setCategories] = useState<Category[]>([]);
    const [ingredients, setIngredients] = useState<Ingredient[]>([]);
    const [activeCategoryId, setActiveCategoryId] = useState<string>('all');
    const [loading, setLoading] = useState(true);
    const [isPaymentModalOpen, setIsPaymentModalOpen] = useState(false);
    const { role } = useAuth();
    const canEdit = role?.permissions?.['/ventes'] === 'editor';
    // Como en la base: administra quien valida los pagos.
    const isAdmin = role?.permissions?.[PAYMENTS_PERMISSION_KEY] === 'editor';
    const [sentItemToRemove, setSentItemToRemove] = useState<OrderItem | null>(null);
    const [isExitConfirmOpen, setExitConfirmOpen] = useState(false);
    const [editingCommentId, setEditingCommentId] = useState<string | null>(null);
    const [isSendingToKitchen, setIsSendingToKitchen] = useState(false);
    const [selectedProductForCustomization, setSelectedProductForCustomization] = useState<Product | null>(null);
    const ingredientNameMap = useMemo(() => createIngredientNameMap(ingredients), [ingredients]);

    const orderRef = useRef<Order | null>(order);
    const originalOrderRef = useRef<Order | null>(originalOrder);
    const serverOrderRef = useRef<Order | null>(null);
    const itemsSyncTimeoutRef = useRef<number | null>(null);
    const syncQueueRef = useRef<Promise<void>>(Promise.resolve());
    const ignoreRealtimeRefreshUntilRef = useRef<number>(0);
    const editingCommentIdRef = useRef<string | null>(null);
    // Un cobro que quedó a medias se termina desde la ventana de pago: no se sale de la pantalla antes.
    const paymentUnfinishedRef = useRef(false);
    const uploadedReceiptRef = useRef<{ file: File; url: string } | null>(null);
    const currentItemsSnapshotCacheRef = useRef<OrderItemsSnapshotCache | null>(null);
    const originalItemsSnapshotCacheRef = useRef<OrderItemsSnapshotCache | null>(null);
    const quantityUpdateTimeouts = useRef<Map<string, NodeJS.Timeout>>(new Map());

    const updateSnapshotCache = useCallback((
        cacheRef: MutableRefObject<OrderItemsSnapshotCache | null>,
        items: OrderItem[] | undefined,
        snapshot?: OrderItemsSnapshot,
    ): OrderItemsSnapshot => {
        if (!items || items.length === 0) {
            cacheRef.current = null;
            return EMPTY_ORDER_ITEMS_SNAPSHOT;
        }

        const computedSnapshot = snapshot ?? createOrderItemsSnapshot(items);
        cacheRef.current = { source: items, snapshot: computedSnapshot };
        return computedSnapshot;
    }, []);

    const getCachedSnapshot = useCallback((
        items: OrderItem[] | undefined,
        cacheRef: MutableRefObject<OrderItemsSnapshotCache | null>,
    ): OrderItemsSnapshot => {
        if (!items || items.length === 0) {
            cacheRef.current = null;
            return EMPTY_ORDER_ITEMS_SNAPSHOT;
        }

        const cachedSnapshot = cacheRef.current;
        if (cachedSnapshot && cachedSnapshot.source === items) {
            return cachedSnapshot.snapshot;
        }

        return updateSnapshotCache(cacheRef, items);
    }, [updateSnapshotCache]);

    useEffect(() => {
        orderRef.current = order;
    }, [order]);

    useEffect(() => {
        originalOrderRef.current = originalOrder;
    }, [originalOrder]);

    useEffect(() => {
        editingCommentIdRef.current = editingCommentId;
    }, [editingCommentId]);

    const isOrderSynced = useCallback((comparisonOrder?: Order | null) => {
        const currentOrder = orderRef.current;
        if (!currentOrder) {
            return true;
        }

        const referenceOrder = comparisonOrder ?? originalOrderRef.current;
        if (!referenceOrder) {
            return true;
        }

        const currentSnapshot = getCachedSnapshot(currentOrder.items, currentItemsSnapshotCacheRef);
        const referenceSnapshot = comparisonOrder
            ? createOrderItemsSnapshot(referenceOrder.items)
            : getCachedSnapshot(referenceOrder.items, originalItemsSnapshotCacheRef);

        return areOrderItemSnapshotsEqual(referenceSnapshot, currentSnapshot);
    }, [getCachedSnapshot]);

    /**
     * Muestra el pedido guardado. Lo que se tocó en la pantalla desde `referenceItems` se conserva encima:
     * todavía no está guardado.
     */
    const applyServerOrder = useCallback((serverOrder: Order, referenceItems?: OrderItem[]) => {
        const current = orderRef.current;
        let nextOrder = serverOrder;
        if (
            current
            && referenceItems
            && !areOrderItemSnapshotsEqual(createOrderItemsSnapshot(current.items), createOrderItemsSnapshot(referenceItems))
        ) {
            const items = planOrderItemChanges(referenceItems, current.items, serverOrder.items, nuevoUuid).resultado;
            nextOrder = {
                ...serverOrder,
                items,
                ...resolveOrderTotals({ ...serverOrder, items, previousItems: serverOrder.items }),
            };
        }

        orderRef.current = nextOrder;
        setOrder(nextOrder);
        updateSnapshotCache(currentItemsSnapshotCacheRef, nextOrder.items);

        serverOrderRef.current = cloneOrder(serverOrder);
        const originalSnapshot = cloneOrder(serverOrder);
        originalOrderRef.current = originalSnapshot;
        setOriginalOrder(originalSnapshot);
        updateSnapshotCache(originalItemsSnapshotCacheRef, originalSnapshot.items);
    }, [updateSnapshotCache]);

    /** Lee los cambios de las otras tabletas. Espera su turno: nunca lee a mitad de un guardado. */
    const refreshOrder = useCallback((): Promise<void> => {
        const run = async () => {
            const currentOrderId = orderRef.current?.id;
            if (!currentOrderId) return;

            try {
                // Leer el mismo pedido: abrir la mesa aquí crearía un pedido vacío después de cobrar o cancelar.
                const orderData = await api.getOrderById(currentOrderId);
                if (!orderData || orderData.statut === 'finalisee') {
                    if (!paymentUnfinishedRef.current) navigate('/ventes');
                    return;
                }

                // Con cambios sin guardar no se toca la pantalla: el próximo guardado los une con los de la otra tableta.
                if (isOrderSynced() || (orderData.type === 'sur_place' && orderData.payment_status === 'paid')) {
                    applyServerOrder(orderData);
                }
            } catch (error) {
                // Un corte de red durante un refresco no debe sacar al mesero ni perder lo que está anotando.
                console.error('Failed to refresh order', error);
            }
        };

        syncQueueRef.current = syncQueueRef.current.then(run, run);
        return syncQueueRef.current;
    }, [applyServerOrder, isOrderSynced, navigate]);

    const fetchOrderData = useCallback(async () => {
        if (!tableId) return;

        try {
            setLoading(true);

            const [orderData, productsData, categoriesData, ingredientsData] = await Promise.all([
                canEdit ? api.createOrGetOrderByTableId(tableId) : findOpenOrderByTableId(tableId),
                api.getProducts(),
                api.getCategories(),
                api.getIngredients(),
            ]);
            if (!orderData) {
                return;
            }
            applyServerOrder(orderData);
            setProducts(productsData);
            setCategories(categoriesData);
            setIngredients(ingredientsData);
        } catch (error) {
            console.error("Failed to load order data", error);
            alert(errorMessage(error, 'No se pudo abrir el pedido.'));
            navigate('/ventes');
        } finally {
            setLoading(false);
        }
    }, [applyServerOrder, canEdit, navigate, tableId]);

    useEffect(() => {
        fetchOrderData();
    }, [fetchOrderData]);

    useEffect(() => {
        const unsubscribe = api.notifications.subscribe('orders_updated', () => {
            if (Date.now() < ignoreRealtimeRefreshUntilRef.current) {
                return;
            }

            void refreshOrder();
        });
        return () => unsubscribe();
    }, [refreshOrder]);

    const hasUnsentChanges = useMemo(() => !isOrderSynced(), [isOrderSynced, order, originalOrder]);

    const productQuantitiesInCart = useMemo(() => {
        if (!order) return {};
        return order.items.reduce((acc, item) => {
            if (item.estado !== 'en_attente') {
                return acc;
            }

            acc[item.produitRef] = (acc[item.produitRef] || 0) + item.quantite;
            return acc;
        }, {} as { [key: string]: number });
    }, [order]);

    const orderedCategories = useMemo(() => sortCategoriesForMenu(categories), [categories]);

    const filteredProducts = useMemo(() => {
        const sortedProducts = sortProductsForMenu(products, orderedCategories);

        if (activeCategoryId === 'all') {
            return sortedProducts;
        }

        return sortedProducts.filter(product => product.categoria_id === activeCategoryId);
    }, [activeCategoryId, orderedCategories, products]);

    const productStockStatuses = useMemo<ProductStockStatusMap>(() => {
        if (products.length === 0) {
            return {};
        }

        const ingredientMap = new Map(ingredients.map(ingredient => [ingredient.id, ingredient]));
        const statusMap: ProductStockStatusMap = {};

        products.forEach(product => {
            if (!product.recipe || product.recipe.length === 0) {
                return;
            }

            const affected: ProductStockStatus['affectedIngredients'] = [];

            product.recipe.forEach(recipeItem => {
                const ingredient = ingredientMap.get(recipeItem.ingredient_id);
                if (!ingredient) {
                    affected.push({
                        id: recipeItem.ingredient_id,
                        name: 'Ingrediente no disponible',
                        currentStock: 0,
                        minimumStock: 0,
                        unit: 'unite',
                        status: 'out',
                    });
                    return;
                }

                if (ingredient.stock_actuel <= ingredient.stock_minimum) {
                    affected.push({
                        id: ingredient.id,
                        name: ingredient.nom,
                        currentStock: ingredient.stock_actuel,
                        minimumStock: ingredient.stock_minimum,
                        unit: ingredient.unite,
                        status: ingredient.stock_actuel <= 0 ? 'out' : 'low',
                    });
                }
            });

            if (affected.length > 0) {
                const hasOutOfStock = affected.some(item => item.status === 'out');
                statusMap[product.id] = {
                    hasLowStock: true,
                    hasOutOfStock,
                    affectedIngredients: affected,
                };
            }
        });

        return statusMap;
    }, [ingredients, products]);

    
    type OrderItemsUpdater = OrderItem[] | ((items: OrderItem[]) => OrderItem[]);

    const updateLocalItems = useCallback((updater: OrderItemsUpdater) => {
        const currentOrder = orderRef.current;
        if (!currentOrder || !canEdit) return;

        const items = typeof updater === 'function'
            ? updater(currentOrder.items.map(item => ({ ...item })))
            : updater;
        const nextOrder: Order = {
            ...currentOrder,
            items,
            ...resolveOrderTotals({ ...currentOrder, items, previousItems: currentOrder.items }),
        };

        orderRef.current = nextOrder;
        setOrder(nextOrder);
        updateSnapshotCache(currentItemsSnapshotCacheRef, nextOrder.items);
    }, [canEdit, updateSnapshotCache]);

    /** Guarda lo que cambió en esta pantalla. Los platos de las otras tabletas se conservan. */
    const syncItems = useCallback((options?: { silent?: boolean }): Promise<void> => {
        const run = async () => {
            const currentOrder = orderRef.current;
            const serverOrder = serverOrderRef.current;
            if (!canEdit || !currentOrder || !serverOrder || isOrderSynced()) return;

            const sentItems = currentOrder.items.map(item => ({ ...item }));
            const sentIds = new Set(sentItems.map(item => item.id));
            const removedItemIds = serverOrder.items.filter(item => !sentIds.has(item.id)).map(item => item.id);

            try {
                ignoreRealtimeRefreshUntilRef.current = Date.now() + 2000;
                let keptItems: string[] = [];
                const updatedOrder = await api.updateOrder(
                    currentOrder.id,
                    { items: sentItems, baseItems: serverOrder.items, removedItemIds },
                    { includeNotifications: false, onKeptItems: ids => { keptItems = ids; } },
                );
                applyServerOrder(updatedOrder, sentItems);
                if (keptItems.length > 0) {
                    const started = updatedOrder.items.some(item => keptItems.includes(item.id) && cocinaYaEmpezo(item, updatedOrder));
                    alert(started ? `${PLATO_EMPEZADO}.` : 'Un plato ya estaba en cocina y no se retiró. Revisa el pedido.');
                }
            } catch (error) {
                console.error("Failed to update order:", error);
                // Lo que sí quedó guardado deja de estar pendiente: al repetir no se guarda dos veces.
                const { baseItems: savedItems, keptItemIds = [] } = error as { baseItems?: OrderItem[]; keptItemIds?: string[] };
                const keptMessage = keptItemIds.length > 0 ? 'Un plato que ya estaba en cocina no se retiró. ' : '';
                if (savedItems) {
                    const partialOrder = { ...serverOrder, items: savedItems };
                    serverOrderRef.current = cloneOrder(partialOrder);
                    originalOrderRef.current = cloneOrder(partialOrder);
                    setOriginalOrder(originalOrderRef.current);
                    updateSnapshotCache(originalItemsSnapshotCacheRef, originalOrderRef.current.items);
                }
                if (!options?.silent) {
                    alert(`${errorMessage(error, 'No se pudo guardar el pedido.')}\n${keptMessage}Revisa el pedido antes de continuar.`);
                } else if (keptMessage) {
                    // El reintento ya no lo vuelve a decir.
                    alert(`${keptMessage}Revisa el pedido.`);
                }
                void refreshOrder();
            }
        };

        syncQueueRef.current = syncQueueRef.current.then(run, run);
        return syncQueueRef.current;
    }, [applyServerOrder, canEdit, isOrderSynced, refreshOrder, updateSnapshotCache]);

    const cancelScheduledSync = useCallback((): boolean => {
        if (itemsSyncTimeoutRef.current === null) return false;
        window.clearTimeout(itemsSyncTimeoutRef.current);
        itemsSyncTimeoutRef.current = null;
        return true;
    }, []);

    /** Guarda ya los cambios pendientes. Devuelve false si algo quedó sin guardar. */
    const flushItemsSync = useCallback(async (): Promise<boolean> => {
        cancelScheduledSync();
        await syncItems();
        return isOrderSynced();
    }, [cancelScheduledSync, isOrderSynced, syncItems]);

    const scheduleItemsSync = useCallback((delay = 300) => {
        cancelScheduledSync();
        itemsSyncTimeoutRef.current = window.setTimeout(() => {
            itemsSyncTimeoutRef.current = null;
            void syncItems();
        }, delay);
    }, [cancelScheduledSync, syncItems]);

    const syncItemsRef = useRef(syncItems);
    useEffect(() => {
        syncItemsRef.current = syncItems;
    }, [syncItems]);

    // Al salir de la pantalla, lo último que se tocó se guarda de una vez.
    useEffect(() => () => {
        if (cancelScheduledSync()) void syncItemsRef.current({ silent: true });
    }, [cancelScheduledSync]);

    // Los cambios de las otras tabletas llegan aunque falle el aviso en vivo, y lo que no se pudo guardar se reintenta.
    useEffect(() => {
        const interval = window.setInterval(() => {
            if (document.hidden || editingCommentIdRef.current !== null || itemsSyncTimeoutRef.current !== null) return;
            void (isOrderSynced() ? refreshOrder() : syncItemsRef.current({ silent: true }));
        }, REFRESH_INTERVAL_MS);
        return () => window.clearInterval(interval);
    }, [isOrderSynced, refreshOrder]);

    useEffect(() => {
        if (canEdit) void api.resumePendingStock();
    }, [canEdit]);

    const applyLocalItemsUpdate = useCallback((updater: OrderItemsUpdater) => {
        if (!orderRef.current || !canEdit) return;

        updateLocalItems(updater);
        scheduleItemsSync();
    }, [canEdit, scheduleItemsSync, updateLocalItems]);

    const handleProductSelection = useCallback((product: Product) => {
        if (!canEdit) return;
        setSelectedProductForCustomization(product);
    }, [canEdit]);

    const handleQuickAddProduct = useCallback((product: Product) => {
        const defaultSelection: ItemCustomizationResult = {
            quantity: 1,
            comment: '',
            selectedExtras: [],
            excludedIngredientIds: [],
        };

        applyLocalItemsUpdate(items =>
            mergeProductIntoPendingItems(items, product, defaultSelection, nuevoUuid),
        );
    }, [applyLocalItemsUpdate]);

    const closeCustomizationModal = useCallback(() => {
        setSelectedProductForCustomization(null);
    }, []);

    const handleSaveCustomizedProduct = useCallback((result: ItemCustomizationResult) => {
        if (!selectedProductForCustomization) {
            return;
        }

        applyLocalItemsUpdate(items =>
            mergeProductIntoPendingItems(items, selectedProductForCustomization, result, nuevoUuid),
        );
        setSelectedProductForCustomization(null);
    }, [applyLocalItemsUpdate, selectedProductForCustomization]);

    const handleQuantityChange = useCallback((itemIndex: number, change: number) => {
        const currentOrder = orderRef.current;
        if (!currentOrder || !currentOrder.items[itemIndex]) return;
        
        const targetItemId = currentOrder.items[itemIndex].id;
        
        // Nettoyer tout délai existant pour cet item
        const existingTimeout = quantityUpdateTimeouts.current.get(targetItemId);
        if (existingTimeout) {
            clearTimeout(existingTimeout);
            quantityUpdateTimeouts.current.delete(targetItemId);
        }

        // Mise à jour immédiate
        applyLocalItemsUpdate(items => {
            const actualIndex = items.findIndex(item => item.id === targetItemId);
            if (actualIndex === -1) return items;

            const currentQuantity = items[actualIndex].quantite;
            const newQuantity = Math.max(0, currentQuantity + change);

            const updatedItems = items.map(item =>
                item.id === targetItemId
                    ? { ...item, quantite: newQuantity }
                    : item
            );

            if (newQuantity === 0) {
                return updatedItems.filter(item => item.id !== targetItemId);
            }

            return updatedItems;
        });
    }, [applyLocalItemsUpdate]);

    const handleConfirmRemoveSent = useCallback(() => {
        const itemIndex = orderRef.current?.items.findIndex(item => item.id === sentItemToRemove?.id) ?? -1;
        setSentItemToRemove(null);
        if (itemIndex >= 0) handleQuantityChange(itemIndex, -1);
    }, [handleQuantityChange, sentItemToRemove]);

    const removeSentMessage = (item: OrderItem): string => {
        const unit = `1 ${item.nom_produit}`;
        if (item.estado === 'enviado' && item.preparacion) {
            return `La cocina ya está preparando este plato. Se quita ${unit} del pedido y la cocina verá el aviso «ANULADO».`;
        }
        if (order && cocinaYaEmpezo(item, order)) return `La cocina ya terminó este plato. Se quita ${unit} del pedido.`;
        return `Se quita ${unit} del pedido y de la pantalla de la cocina.`;
    };

    const handleCommentChange = useCallback((itemIndex: number, newComment: string) => {
        const currentOrder = orderRef.current;
        if (!currentOrder || !currentOrder.items[itemIndex]) return;
        
        const targetItemId = currentOrder.items[itemIndex].id;
        
        updateLocalItems(items => {
            const actualIndex = items.findIndex(item => item.id === targetItemId);
            if (actualIndex === -1) return items;
            
            const updatedItems = items.map(item => ({ ...item }));
            const itemToUpdate = updatedItems[actualIndex];

            if (itemToUpdate.quantite > 1 && !itemToUpdate.commentaire && newComment) {
                itemToUpdate.quantite -= 1;
                const newItemWithComment = {
                    ...itemToUpdate,
                    id: nuevoUuid(),
                    quantite: 1,
                    commentaire: newComment,
                };
                updatedItems.push(newItemWithComment);
                setEditingCommentId(newItemWithComment.id);
            } else {
                itemToUpdate.commentaire = newComment;
            }

            return updatedItems;
        });
    }, [updateLocalItems]);

    const persistCommentChange = useCallback((_itemIndex: number) => {
        setEditingCommentId(null);
        void flushItemsSync();
    }, [flushItemsSync]);

    const handleSendToKitchen = useCallback(async () => {
        if (!orderRef.current) return;

        setIsSendingToKitchen(true);

        try {
            if (!(await flushItemsSync())) {
                throw new Error('Hay cambios sin guardar. Revisa la conexión e inténtalo de nuevo.');
            }

            const latestOrder = orderRef.current;
            if (!latestOrder) return;

            const pendingItems = latestOrder.items.filter(item => item.estado === 'en_attente');
            if (pendingItems.length === 0) return;

            const itemsToSend = pendingItems.map(item => item.id);

            const updatedOrder = await api.sendOrderToKitchen(latestOrder.id, itemsToSend);
            applyServerOrder(updatedOrder);
            navigate('/ventes');
        } catch (error) {
            console.error("Failed to send order to kitchen", error);
            alert(errorMessage(error, 'Error al enviar a cocina.'));
        } finally {
            setIsSendingToKitchen(false);
        }
    }, [applyServerOrder, flushItemsSync, navigate]);

    const handleServeOrder = useCallback(async () => {
        if (!order) return;
        try {
            await flushItemsSync();
            applyServerOrder(await api.markOrderAsServed(order.id), serverOrderRef.current?.items);
        } catch (error) {
            console.error("Failed to mark order as served", error);
            alert(errorMessage(error, 'No se pudo marcar el pedido como entregado.'));
        }
    }, [applyServerOrder, flushItemsSync, order]);
    
    const handleFinalizeOrder = async (paymentMethod: Order['payment_method'], receiptFile?: File | null) => {
        if (!order) return;
        // El total que está viendo el mesero: si otra tableta cambió la cuenta, no se cobra otro valor sin avisar.
        const expectedTotal = order.total;
        paymentUnfinishedRef.current = true;
        try {
            if (!(await flushItemsSync())) {
                throw new Error('Hay cambios sin guardar.');
            }

            let receiptUrl = order.payment_receipt_url ?? undefined;
            
            // Only upload receipt if a file is provided
            if (receiptFile && receiptFile instanceof File) {
                try {
                    // Al repetir el cobro no se sube otra vez el mismo comprobante.
                    if (uploadedReceiptRef.current?.file !== receiptFile) {
                        const url = await uploadPaymentReceipt(receiptFile, { orderId: order.id });
                        uploadedReceiptRef.current = { file: receiptFile, url };
                    }
                    receiptUrl = uploadedReceiptRef.current.url;
                } catch (uploadError) {
                    console.error("Failed to upload receipt", uploadError);
                    // Continue with finalization even if upload fails
                    // The receipt can be added later if needed
                }
            }
            
            await api.finalizeOrder(order.id, paymentMethod, receiptUrl, { expectedTotal });
            navigate('/ventes');
        } catch (error) {
            console.error("Failed to finalize order", error);
            await refreshOrder();
            // La ventana de pago se queda abierta y muestra el mensaje.
            throw new Error(`${errorMessage(error, 'Error al finalizar el pedido.')}\nLa mesa sigue ocupada. Inténtalo de nuevo: la venta no se duplica.`);
        }
    };
    
    const handleExitAttempt = () => {
        if (!canEdit) {
            navigate('/ventes');
            return;
        }

        if (order && order.estado_cocina === 'no_enviado' && order.items.length > 0) {
            setExitConfirmOpen(true);
            return;
        }

        if (hasUnsentChanges) {
            setExitConfirmOpen(true);
        } else {
            navigate('/ventes');
        }
    };

    const handleConfirmExit = async () => {
        try {
            cancelScheduledSync();
            await syncQueueRef.current;

            if (order && order.estado_cocina === 'no_enviado') {
                // Solo los platos que se ven aquí: los que otra tableta acaba de agregar se quedan en la mesa.
                const knownItems = [...(orderRef.current?.items ?? []), ...(serverOrderRef.current?.items ?? [])];
                await api.cancelUnsentTableOrder(order.id, { knownItemIds: knownItems.map(item => item.id) });
            }
            navigate('/ventes');
        } catch (error) {
            console.error('Failed to cancel unsent order before exiting', error);
            alert(errorMessage(error, 'No se pudo cancelar el pedido.'));
        } finally {
            setExitConfirmOpen(false);
        }
    };

    const orderItems = order?.items ?? [];

    const categorizedItems = useMemo(() => {
        return orderItems.reduce<{ pending: { item: OrderItem; index: number }[]; sent: { item: OrderItem; index: number }[] }>((acc, item, index) => {
            if (item.estado === 'en_attente') {
                acc.pending.push({ item, index });
            } else {
                acc.sent.push({ item, index });
            }
            return acc;
        }, { pending: [], sent: [] });
    }, [orderItems]);

    const handleProductPointerDown = useCallback(
        (_product: Product) => (event: React.PointerEvent<HTMLDivElement>) => {
            event.preventDefault();
            event.currentTarget.focus();
        },
        [],
    );

    const handleProductKeyDown = useCallback((product: Product) => (event: React.KeyboardEvent<HTMLDivElement>) => {
        if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            handleProductSelection(product);
        }
    }, [handleProductSelection]);

    const handleOpenPaymentModal = useCallback(() => {
        setIsPaymentModalOpen(true);
    }, []);

    const startEditingComment = useCallback((itemId: string) => {
        setEditingCommentId(itemId);
    }, []);

    const hasPendingItems = useMemo(() => categorizedItems.pending.length > 0, [categorizedItems]);

    if (loading) return <div className="text-center p-10 text-gray-800">Cargando el pedido...</div>;
    if (!order) return (
        <div className="text-center p-10 text-gray-800">
            <p>{canEdit ? 'Pedido no encontrado.' : 'Esta mesa no tiene un pedido abierto.'}</p>
            <button type="button" onClick={() => navigate('/ventes')} className="mt-4 ui-btn-secondary">Volver a las mesas</button>
        </div>
    );

    return (
        <>
        {!canEdit && (
            <p className="mb-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm font-medium text-amber-800">
                Solo lectura: tu perfil puede ver este pedido, pero no modificarlo.
            </p>
        )}
        <div className="grid grid-cols-1 gap-2 lg:grid-cols-[minmax(0,2.4fr)_minmax(0,1fr)] lg:items-start min-h-screen">
            {/* Menu Section */}
            <div className="flex h-full flex-col overflow-hidden">
                <ProductGrid
                    filteredProducts={filteredProducts}
                    quantities={productQuantitiesInCart}
                    onAdd={handleProductSelection}
                    onQuickAdd={handleQuickAddProduct}
                    activeCategoryId={activeCategoryId}
                    categories={orderedCategories}
                    onSelectCategory={setActiveCategoryId}
                    handleProductPointerDown={handleProductPointerDown}
                    handleProductKeyDown={handleProductKeyDown}
                    productStockStatuses={productStockStatuses}
                    onNavigateToPlan={handleExitAttempt}
                />
            </div>

            {/* Order Summary Section */}
            <div className="flex flex-col h-full">
                <fieldset disabled={!canEdit} className={`min-w-0 lg:sticky lg:top-2 ${canEdit ? '' : 'opacity-75'}`}>
                    <OrderSummary
                        className="lg:h-full w-full"
                        categorizedItems={categorizedItems}
                        order={order}
                        total={order.total}
                        onQuantityChange={handleQuantityChange}
                        onRemoveSentItem={canEdit && order.payment_status !== 'paid' ? setSentItemToRemove : undefined}
                        canRemoveStarted={isAdmin}
                        onCommentChange={handleCommentChange}
                        onPersistComment={persistCommentChange}
                        onStartEditingComment={startEditingComment}
                        onSendToKitchen={handleSendToKitchen}
                        onServeOrder={handleServeOrder}
                        onOpenPayment={handleOpenPaymentModal}
                        isSending={isSendingToKitchen}
                        hasPending={hasPendingItems}
                        orderStatus={order.estado_cocina}
                        editingCommentId={editingCommentId}
                        ingredientNameMap={ingredientNameMap}
                    />
                </fieldset>
            </div>
        </div>
        <ItemCustomizationModal
            isOpen={selectedProductForCustomization !== null}
            product={selectedProductForCustomization}
            onClose={closeCustomizationModal}
            onSave={handleSaveCustomizedProduct}
        />
        <PaymentModal
            isOpen={isPaymentModalOpen}
            onClose={() => {
                paymentUnfinishedRef.current = false;
                setIsPaymentModalOpen(false);
            }}
            order={order}
            onFinalize={handleFinalizeOrder}
        />
        <Modal
            isOpen={sentItemToRemove !== null}
            onClose={() => setSentItemToRemove(null)}
            title="¿Quitar este plato?"
        >
            <p className="text-gray-700">{sentItemToRemove && removeSentMessage(sentItemToRemove)}</p>
            <div className="flex justify-end gap-4 mt-6">
                <button onClick={() => setSentItemToRemove(null)} className="ui-btn-secondary">
                    No, dejarlo
                </button>
                <button onClick={handleConfirmRemoveSent} className="ui-btn-danger">
                    Sí, quitar
                </button>
            </div>
        </Modal>
        <Modal
            isOpen={isExitConfirmOpen}
            onClose={() => setExitConfirmOpen(false)}
            title="¿Salir sin enviar?"
        >
            <p className="text-gray-700">Tienes artículos sin enviar a cocina. Si sales ahora se cancelarán. ¿Deseas continuar?</p>
            <div className="flex justify-end gap-4 mt-6">
                <button onClick={() => setExitConfirmOpen(false)} className="ui-btn-secondary">
                    No, quedarme
                </button>
                <button onClick={handleConfirmExit} className="ui-btn-danger">
                    Sí, salir
                </button>
            </div>
        </Modal>
        </>
    );
};

export default Commande;

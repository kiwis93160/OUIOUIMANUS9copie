import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../services/api';
import { Category, Order, Product, Sale } from '../types';
import {
    Download,
    FilterX,
    ChevronDown,
    ChevronRight,
    User,
    ShoppingBag,
    TrendingUp,
    PiggyBank,
    Package,
    Layers,
    BarChart3,
} from 'lucide-react';
import { formatCurrencyCOP } from '../utils/formatIntegerAmount';
import { resolveDeliveryRevenue } from '../utils/orderTotals';

const decimalFormatter = new Intl.NumberFormat('es-CO', { maximumFractionDigits: 2 });
const integerFormatter = new Intl.NumberFormat('es-CO', { maximumFractionDigits: 0 });

const formatDecimal = (value: number): string => decimalFormatter.format(Number.isFinite(value) ? value : 0);
const formatInteger = (value: number): string => integerFormatter.format(Number.isFinite(value) ? Math.round(value) : 0);

type Filters = {
    startDate: string;
    endDate: string;
    paymentMethod: 'all' | 'efectivo' | 'transferencia' | 'tarjeta';
    orderType: 'all' | Order['type'];
    categoryId: string;
    productId: string;
};

type OrderAggregate = {
    revenue: number;
    profit: number;
    quantity: number;
    paymentMethod?: Order['payment_method'];
    items: {
        productId: string;
        productName: string;
        categoryName: string;
        quantity: number;
        revenue: number;
        profit: number;
    }[];
};

const paymentMethodLabels: Record<Filters['paymentMethod'] | Order['payment_method'] | 'unknown', string> = {
    all: 'Todos',
    efectivo: 'Efectivo',
    transferencia: 'Transferencia',
    tarjeta: 'Tarjeta',
    unknown: 'Sin especificar',
};

const orderTypeLabels: Record<Order['type'], string> = {
    sur_place: 'En el local',
    a_emporter: 'Para llevar',
    pedir_en_linea: 'Pedido en línea',
};

const ResumeVentes: React.FC = () => {
    const [orders, setOrders] = useState<Order[]>([]);
    const [sales, setSales] = useState<Sale[]>([]);
    const [products, setProducts] = useState<Product[]>([]);
    const [categories, setCategories] = useState<Category[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [expandedOrderId, setExpandedOrderId] = useState<string | null>(null);
    const [filters, setFilters] = useState<Filters>({
        startDate: '',
        endDate: '',
        paymentMethod: 'all',
        orderType: 'all',
        categoryId: '',
        productId: '',
    });

    const fetchData = useCallback(async () => {
        // Al actualizar se conserva la pantalla: solo la primera carga muestra «Cargando».
        try {
            const [ordersData, salesData, productsData, categoriesData] = await Promise.all([
                api.getFinalizedOrders(),
                api.getSalesHistory(),
                api.getProducts(),
                api.getCategories(),
            ]);

            setOrders([...ordersData].sort((a, b) => b.date_creation - a.date_creation));
            setSales(salesData);
            setProducts(productsData);
            setCategories(categoriesData);
            setError(null);
        } catch (err) {
            console.error('Failed to fetch sales summary', err);
            setError('No se pudieron cargar los datos de ventas. Inténtalo de nuevo.');
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        fetchData();
    }, [fetchData]);

    useEffect(() => {
        const unsubscribe = api.notifications.subscribe('orders_updated', () => {
            fetchData();
        });

        return () => {
            unsubscribe();
        };
    }, [fetchData]);

    const orderMap = useMemo(() => new Map(orders.map(order => [order.id, order])), [orders]);

    const startTimestamp = useMemo(() => {
        if (!filters.startDate) {
            return null;
        }
        const start = new Date(filters.startDate);
        start.setHours(0, 0, 0, 0);
        return start.getTime();
    }, [filters.startDate]);

    const endTimestamp = useMemo(() => {
        if (!filters.endDate) {
            return null;
        }
        const end = new Date(filters.endDate);
        end.setHours(23, 59, 59, 999);
        return end.getTime();
    }, [filters.endDate]);

    const filteredSales = useMemo(() => {
        return sales.filter((sale) => {
            if (startTimestamp !== null && sale.saleDate < startTimestamp) {
                return false;
            }

            if (endTimestamp !== null && sale.saleDate > endTimestamp) {
                return false;
            }

            if (filters.paymentMethod !== 'all' && sale.paymentMethod !== filters.paymentMethod) {
                return false;
            }

            if (filters.categoryId && sale.categoryId !== filters.categoryId) {
                return false;
            }

            if (filters.productId && sale.productId !== filters.productId) {
                return false;
            }

            const order = orderMap.get(sale.orderId);
            if (!order) {
                return false;
            }

            if (filters.orderType !== 'all' && order.type !== filters.orderType) {
                return false;
            }

            if (filters.paymentMethod !== 'all' && order.payment_method && order.payment_method !== filters.paymentMethod) {
                return false;
            }

            return true;
        });
    }, [sales, startTimestamp, endTimestamp, filters.paymentMethod, filters.categoryId, filters.productId, filters.orderType, orderMap]);

    const orderAggregates = useMemo(() => {
        const aggregates = new Map<string, OrderAggregate>();

        filteredSales.forEach((sale) => {
            const existing = aggregates.get(sale.orderId);
            const revenueIncrement = sale.totalPrice ?? 0;
            const profitIncrement = sale.profit ?? 0;
            const quantityIncrement = sale.quantity ?? 0;

            if (!existing) {
                aggregates.set(sale.orderId, {
                    revenue: revenueIncrement,
                    profit: profitIncrement,
                    quantity: quantityIncrement,
                    paymentMethod: sale.paymentMethod,
                    items: [{
                        productId: sale.productId,
                        productName: sale.productName,
                        categoryName: sale.categoryName,
                        quantity: sale.quantity,
                        revenue: revenueIncrement,
                        profit: profitIncrement,
                    }],
                });
                return;
            }

            existing.revenue += revenueIncrement;
            existing.profit += profitIncrement;
            existing.quantity += quantityIncrement;
            if (!existing.paymentMethod && sale.paymentMethod) {
                existing.paymentMethod = sale.paymentMethod;
            }

            const itemIndex = existing.items.findIndex(item => item.productId === sale.productId && (item.productId || item.productName === sale.productName));
            if (itemIndex > -1) {
                existing.items[itemIndex] = {
                    ...existing.items[itemIndex],
                    quantity: existing.items[itemIndex].quantity + sale.quantity,
                    revenue: existing.items[itemIndex].revenue + revenueIncrement,
                    profit: existing.items[itemIndex].profit + profitIncrement,
                };
            } else {
                existing.items.push({
                    productId: sale.productId,
                    productName: sale.productName,
                    categoryName: sale.categoryName,
                    quantity: sale.quantity,
                    revenue: revenueIncrement,
                    profit: profitIncrement,
                });
            }
        });

        aggregates.forEach((aggregate) => {
            aggregate.items.sort((a, b) => b.revenue - a.revenue);
        });

        return aggregates;
    }, [filteredSales]);

    const filteredOrders = useMemo(() => {
        return orders
            .filter(order => orderAggregates.has(order.id))
            .sort((a, b) => b.date_creation - a.date_creation);
    }, [orders, orderAggregates]);

    // El domicilio es del pedido, no de un producto: no cuenta si se filtra por producto o categoría.
    const deliveryByOrder = useMemo(() => {
        const showsWholeOrders = !filters.categoryId && !filters.productId;
        return new Map(filteredOrders.map(order => [order.id, showsWholeOrders ? resolveDeliveryRevenue(order) : 0]));
    }, [filteredOrders, filters.categoryId, filters.productId]);

    const totals = useMemo(() => {
        const productRevenue = filteredSales.reduce((sum, sale) => sum + (sale.totalPrice ?? 0), 0);
        const deliveryRevenue = Array.from(deliveryByOrder.values()).reduce((sum, value) => sum + value, 0);
        const totalRevenue = productRevenue + deliveryRevenue;
        const totalCost = filteredSales.reduce((sum, sale) => sum + (sale.totalCost ?? 0), 0);
        const totalProfit = filteredSales.reduce((sum, sale) => sum + (sale.profit ?? 0), 0);
        const totalQuantity = filteredSales.reduce((sum, sale) => sum + (sale.quantity ?? 0), 0);
        const orderCount = filteredOrders.length;

        return {
            totalRevenue,
            deliveryRevenue,
            totalCost,
            totalProfit,
            totalQuantity,
            orderCount,
            averageOrderValue: orderCount > 0 ? totalRevenue / orderCount : 0,
            averageItemsPerOrder: orderCount > 0 ? totalQuantity / orderCount : 0,
            profitMargin: productRevenue > 0 ? (totalProfit / productRevenue) * 100 : 0,
        };
    }, [filteredSales, filteredOrders, deliveryByOrder]);

    const salesByProduct = useMemo(() => {
        const productMap = new Map<string, {
            productId: string;
            productName: string;
            categoryName: string;
            quantity: number;
            revenue: number;
            profit: number;
        }>();

        filteredSales.forEach((sale) => {
            const key = sale.productId || sale.productName; // plato borrado del menú: por su nombre
            const existing = productMap.get(key);
            if (!existing) {
                productMap.set(key, {
                    productId: sale.productId,
                    productName: sale.productName,
                    categoryName: sale.categoryName,
                    quantity: sale.quantity,
                    revenue: sale.totalPrice ?? 0,
                    profit: sale.profit ?? 0,
                });
                return;
            }

            existing.quantity += sale.quantity;
            existing.revenue += sale.totalPrice ?? 0;
            existing.profit += sale.profit ?? 0;
        });

        return Array.from(productMap.values()).sort((a, b) => b.revenue - a.revenue);
    }, [filteredSales]);

    const salesByCategory = useMemo(() => {
        const categoryMap = new Map<string, {
            categoryName: string;
            quantity: number;
            revenue: number;
            profit: number;
        }>();

        filteredSales.forEach((sale) => {
            const key = sale.categoryId || 'unknown';
            const existing = categoryMap.get(key);
            if (!existing) {
                categoryMap.set(key, {
                    categoryName: sale.categoryName || 'Sin categoría',
                    quantity: sale.quantity,
                    revenue: sale.totalPrice ?? 0,
                    profit: sale.profit ?? 0,
                });
                return;
            }

            existing.quantity += sale.quantity;
            existing.revenue += sale.totalPrice ?? 0;
            existing.profit += sale.profit ?? 0;
        });

        const rows = Array.from(categoryMap.values()).sort((a, b) => b.revenue - a.revenue);
        if (totals.deliveryRevenue > 0) {
            const deliveries = Array.from(deliveryByOrder.values()).filter(value => value > 0).length;
            rows.push({ categoryName: 'Domicilios', quantity: deliveries, revenue: totals.deliveryRevenue, profit: 0 });
        }
        return rows;
    }, [filteredSales, deliveryByOrder, totals.deliveryRevenue]);

    const paymentBreakdown = useMemo(() => {
        const map = new Map<string, { revenue: number; profit: number; orders: Set<string> }>();

        filteredSales.forEach((sale) => {
            const key = sale.paymentMethod ?? 'unknown';
            const existing = map.get(key);
            if (!existing) {
                map.set(key, {
                    revenue: sale.totalPrice ?? 0,
                    profit: sale.profit ?? 0,
                    orders: new Set([sale.orderId]),
                });
                return;
            }

            existing.revenue += sale.totalPrice ?? 0;
            existing.profit += sale.profit ?? 0;
            existing.orders.add(sale.orderId);
        });

        filteredOrders.forEach((order) => {
            const row = map.get(orderAggregates.get(order.id)?.paymentMethod ?? 'unknown');
            if (row) {
                row.revenue += deliveryByOrder.get(order.id) ?? 0;
            }
        });

        return Array.from(map.entries()).map(([method, data]) => ({
            method,
            label: paymentMethodLabels[method as keyof typeof paymentMethodLabels] ?? paymentMethodLabels.unknown,
            revenue: data.revenue,
            profit: data.profit,
            orders: data.orders.size,
        })).sort((a, b) => b.revenue - a.revenue);
    }, [filteredSales, filteredOrders, orderAggregates, deliveryByOrder]);

    const categoryOptions = useMemo(() => {
        return [...categories].sort((a, b) => a.nom.localeCompare(b.nom, 'es'));
    }, [categories]);

    const productOptions = useMemo(() => {
        const { categoryId } = filters;
        const filtered = categoryId
            ? products.filter(product => product.categoria_id === categoryId)
            : products;

        return [...filtered].sort((a, b) => a.nom_produit.localeCompare(b.nom_produit, 'es'));
    }, [products, filters.categoryId]);

    const handleFilterChange = (event: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
        const { name, value } = event.target;

        setFilters((prev) => {
            if (name === 'categoryId') {
                const nextFilters = { ...prev, categoryId: value, productId: prev.productId };
                if (value && prev.productId) {
                    const selectedProduct = products.find(product => product.id === prev.productId);
                    if (!selectedProduct || selectedProduct.categoria_id !== value) {
                        nextFilters.productId = '';
                    }
                }
                return nextFilters;
            }

            if (name === 'productId') {
                if (!value) {
                    return { ...prev, productId: '' };
                }

                const product = products.find(p => p.id === value);
                return {
                    ...prev,
                    productId: value,
                    categoryId: product ? product.categoria_id : prev.categoryId,
                };
            }

            if (name === 'paymentMethod' && (value === 'all' || value === 'efectivo' || value === 'transferencia' || value === 'tarjeta')) {
                return { ...prev, paymentMethod: value };
            }

            if (name === 'orderType' && (value === 'all' || value === 'sur_place' || value === 'a_emporter' || value === 'pedir_en_linea')) {
                return { ...prev, orderType: value as Filters['orderType'] };
            }

            return { ...prev, [name]: value };
        });
        setExpandedOrderId(null);
    };

    const resetFilters = () => {
        setFilters({
            startDate: '',
            endDate: '',
            paymentMethod: 'all',
            orderType: 'all',
            categoryId: '',
            productId: '',
        });
        setExpandedOrderId(null);
    };

    const exportToCSV = () => {
        if (filteredSales.length === 0) {
            return;
        }

        const headers = [
            'Fecha',
            'Pedido',
            'Tipo',
            'Mesa/Cliente',
            'Producto',
            'Categoría',
            'Cantidad',
            'Precio unitario',
            'Ingresos',
            'Costo',
            'Beneficio',
            'Método de pago',
        ];

        const labelCustomer = (order?: Order) => (order
            ? order.type === 'sur_place'
                ? (order.table_nom || 'N/A')
                : (order.client_name || order.client_address || 'N/A')
            : 'N/A');

        const rows = filteredSales.map((sale) => {
            const order = orderMap.get(sale.orderId);
            const orderTypeLabel = order ? orderTypeLabels[order.type] : 'N/A';
            const customerLabel = labelCustomer(order);

            return [
                new Date(sale.saleDate).toLocaleString('es-CO'),
                sale.orderId,
                orderTypeLabel,
                `"${customerLabel}"`,
                `"${sale.productName}"`,
                sale.categoryName || 'N/A',
                sale.quantity,
                formatCurrencyCOP(sale.unitPrice ?? 0),
                formatCurrencyCOP(sale.totalPrice ?? 0),
                formatCurrencyCOP(sale.totalCost ?? 0),
                formatCurrencyCOP(sale.profit ?? 0),
                paymentMethodLabels[sale.paymentMethod ?? 'unknown'] ?? paymentMethodLabels.unknown,
            ].join(',');
        });

        const deliveryRows = filteredOrders
            .filter(order => (deliveryByOrder.get(order.id) ?? 0) > 0)
            .map((order) => {
                const amount = formatCurrencyCOP(deliveryByOrder.get(order.id) ?? 0);
                return [
                    new Date(order.date_servido ?? order.date_creation).toLocaleString('es-CO'),
                    order.id,
                    orderTypeLabels[order.type],
                    `"${labelCustomer(order)}"`,
                    '"Domicilio"',
                    'Domicilios',
                    1,
                    amount,
                    amount,
                    formatCurrencyCOP(0),
                    formatCurrencyCOP(0),
                    paymentMethodLabels[orderAggregates.get(order.id)?.paymentMethod ?? 'unknown'] ?? paymentMethodLabels.unknown,
                ].join(',');
            });

        const csvString = [headers.join(','), ...rows, ...deliveryRows].join('\n');
        const blob = new Blob([`\uFEFF${csvString}`], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = `resumen_ventas_${new Date().toISOString().slice(0, 10)}.csv`;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(url);
    };

    if (loading) {
        return <div className="text-gray-800">Cargando el resumen de ventas...</div>;
    }

    return (
        <div className="space-y-6">
            {error && (
                <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">
                    {error}
                </div>
            )}

            <section className="rounded-xl bg-white p-4 shadow-md">
                <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                    <h2 className="text-lg font-semibold text-gray-800">Filtros de análisis</h2>
                    <div className="flex flex-wrap items-center gap-2">
                        <button
                            type="button"
                            onClick={resetFilters}
                            className="inline-flex items-center gap-2 rounded-lg border border-gray-300 px-3 py-2 text-sm font-medium text-gray-700 transition hover:bg-gray-100"
                        >
                            <FilterX size={16} />
                            Reiniciar
                        </button>
                        <button
                            type="button"
                            onClick={exportToCSV}
                            className="inline-flex items-center gap-2 rounded-lg bg-green-600 px-3 py-2 text-sm font-semibold text-white transition hover:bg-green-700"
                        >
                            <Download size={16} />
                            Exportar CSV
                        </button>
                    </div>
                </div>

                <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
                    <div className="flex flex-col">
                        <label className="text-sm font-medium text-gray-700">Fecha inicial</label>
                        <input
                            type="date"
                            name="startDate"
                            value={filters.startDate}
                            onChange={handleFilterChange}
                            className="mt-1 rounded-md border border-gray-300 px-3 py-2 text-gray-900 shadow-sm focus:border-brand-primary focus:outline-none focus:ring-brand-primary"
                        />
                    </div>
                    <div className="flex flex-col">
                        <label className="text-sm font-medium text-gray-700">Fecha final</label>
                        <input
                            type="date"
                            name="endDate"
                            value={filters.endDate}
                            onChange={handleFilterChange}
                            className="mt-1 rounded-md border border-gray-300 px-3 py-2 text-gray-900 shadow-sm focus:border-brand-primary focus:outline-none focus:ring-brand-primary"
                        />
                    </div>
                    <div className="flex flex-col">
                        <label className="text-sm font-medium text-gray-700">Tipo de pedido</label>
                        <select
                            name="orderType"
                            value={filters.orderType}
                            onChange={handleFilterChange}
                            className="mt-1 rounded-md border border-gray-300 px-3 py-2 text-gray-900 shadow-sm focus:border-brand-primary focus:outline-none focus:ring-brand-primary"
                        >
                            <option value="all">Todos los tipos</option>
                            <option value="sur_place">En el local</option>
                            <option value="a_emporter">Para llevar</option>
                            <option value="pedir_en_linea">Pedido en línea</option>
                        </select>
                    </div>
                    <div className="flex flex-col">
                        <label className="text-sm font-medium text-gray-700">Método de pago</label>
                        <select
                            name="paymentMethod"
                            value={filters.paymentMethod}
                            onChange={handleFilterChange}
                            className="mt-1 rounded-md border border-gray-300 px-3 py-2 text-gray-900 shadow-sm focus:border-brand-primary focus:outline-none focus:ring-brand-primary"
                        >
                            <option value="all">Todas</option>
                            <option value="efectivo">Efectivo</option>
                            <option value="transferencia">Transferencia</option>
                            <option value="tarjeta">Tarjeta</option>
                        </select>
                    </div>
                    <div className="flex flex-col">
                        <label className="text-sm font-medium text-gray-700">Categoría</label>
                        <select
                            name="categoryId"
                            value={filters.categoryId}
                            onChange={handleFilterChange}
                            className="mt-1 rounded-md border border-gray-300 px-3 py-2 text-gray-900 shadow-sm focus:border-brand-primary focus:outline-none focus:ring-brand-primary"
                        >
                            <option value="">Todas</option>
                            {categoryOptions.map((category) => (
                                <option key={category.id} value={category.id}>
                                    {category.nom}
                                </option>
                            ))}
                        </select>
                    </div>
                    <div className="flex flex-col">
                        <label className="text-sm font-medium text-gray-700">Producto</label>
                        <select
                            name="productId"
                            value={filters.productId}
                            onChange={handleFilterChange}
                            className="mt-1 rounded-md border border-gray-300 px-3 py-2 text-gray-900 shadow-sm focus:border-brand-primary focus:outline-none focus:ring-brand-primary"
                        >
                            <option value="">Todos los productos</option>
                            {productOptions.map((product) => (
                                <option key={product.id} value={product.id}>
                                    {product.nom_produit}
                                </option>
                            ))}
                        </select>
                    </div>
                </div>
            </section>

            <section>
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
                    <div className="rounded-xl border border-gray-100 bg-white p-4 shadow-sm">
                        <div className="flex items-center justify-between">
                            <div>
                                <p className="text-sm font-medium text-gray-500">Ingresos</p>
                                <p className="mt-1 text-2xl font-bold text-gray-900">{formatCurrencyCOP(totals.totalRevenue)}</p>
                            </div>
                            <div className="rounded-full bg-brand-primary/10 p-3 text-brand-primary">
                                <TrendingUp size={20} />
                            </div>
                        </div>
                        <p className="mt-3 text-xs text-gray-500">
                            {totals.deliveryRevenue > 0
                                ? `Platos: ${formatCurrencyCOP(totals.totalRevenue - totals.deliveryRevenue)}. Domicilios: ${formatCurrencyCOP(totals.deliveryRevenue)}.`
                                : 'Basado en los artículos que coinciden con los filtros aplicados.'}
                        </p>
                    </div>
                    <div className="rounded-xl border border-gray-100 bg-white p-4 shadow-sm">
                        <div className="flex items-center justify-between">
                            <div>
                                <p className="text-sm font-medium text-gray-500">Beneficio</p>
                                <p className="mt-1 text-2xl font-bold text-gray-900">{formatCurrencyCOP(totals.totalProfit)}</p>
                            </div>
                            <div className="rounded-full bg-emerald-500/10 p-3 text-emerald-600">
                                <PiggyBank size={20} />
                            </div>
                        </div>
                        <p className="mt-3 text-xs text-gray-500">Margen promedio{totals.deliveryRevenue > 0 ? ' de los platos' : ''}: {formatDecimal(totals.profitMargin)}%</p>
                    </div>
                    <div className="rounded-xl border border-gray-100 bg-white p-4 shadow-sm">
                        <div className="flex items-center justify-between">
                            <div>
                                <p className="text-sm font-medium text-gray-500">Pedidos</p>
                                <p className="mt-1 text-2xl font-bold text-gray-900">{formatInteger(totals.orderCount)}</p>
                            </div>
                            <div className="rounded-full bg-indigo-500/10 p-3 text-indigo-600">
                                <Package size={20} />
                            </div>
                        </div>
                        <p className="mt-3 text-xs text-gray-500">Ticket promedio: {formatCurrencyCOP(totals.averageOrderValue)}</p>
                    </div>
                    <div className="rounded-xl border border-gray-100 bg-white p-4 shadow-sm">
                        <div className="flex items-center justify-between">
                            <div>
                                <p className="text-sm font-medium text-gray-500">Artículos vendidos</p>
                                <p className="mt-1 text-2xl font-bold text-gray-900">{formatInteger(totals.totalQuantity)}</p>
                            </div>
                            <div className="rounded-full bg-amber-500/10 p-3 text-amber-600">
                                <Layers size={20} />
                            </div>
                        </div>
                        <p className="mt-3 text-xs text-gray-500">Promedio por pedido: {formatDecimal(totals.averageItemsPerOrder)}</p>
                    </div>
                </div>
            </section>

            <section className="grid grid-cols-1 gap-6 lg:grid-cols-2">
                <div className="rounded-xl bg-white p-4 shadow-md">
                    <div className="flex items-center justify-between">
                        <h3 className="text-lg font-semibold text-gray-800">Distribución por método de pago</h3>
                        <BarChart3 size={18} className="text-brand-primary" />
                    </div>
                    <div className="mt-4 responsive-table">
                        <table className="w-full text-left">
                            <thead className="border-b text-xs uppercase text-gray-500">
                                <tr>
                                    <th className="p-2">Método</th>
                                    <th className="p-2 text-right">Ventas</th>
                                    <th className="p-2 text-right">Beneficio</th>
                                    <th className="p-2 text-right">Pedidos</th>
                                </tr>
                            </thead>
                            <tbody>
                                {paymentBreakdown.length === 0 ? (
                                    <tr>
                                        <td colSpan={4} className="p-4 text-center text-sm text-gray-500">No hay datos para los filtros seleccionados.</td>
                                    </tr>
                                ) : (
                                    paymentBreakdown.map((row) => (
                                        <tr key={row.method} className="border-b last:border-b-0">
                                            <td className="p-2 text-sm font-medium text-gray-800">{row.label}</td>
                                            <td className="p-2 text-right text-sm text-gray-700">{formatCurrencyCOP(row.revenue)}</td>
                                            <td className="p-2 text-right text-sm text-gray-700">{formatCurrencyCOP(row.profit)}</td>
                                            <td className="p-2 text-right text-sm text-gray-700">{formatInteger(row.orders)}</td>
                                        </tr>
                                    ))
                                )}
                            </tbody>
                        </table>
                    </div>
                </div>

                <div className="rounded-xl bg-white p-4 shadow-md">
                    <div className="flex items-center justify-between">
                        <h3 className="text-lg font-semibold text-gray-800">Distribución por categoría</h3>
                        <Layers size={18} className="text-brand-primary" />
                    </div>
                    <div className="mt-4 responsive-table">
                        <table className="w-full text-left">
                            <thead className="border-b text-xs uppercase text-gray-500">
                                <tr>
                                    <th className="p-2">Categoría</th>
                                    <th className="p-2 text-right">Cantidad</th>
                                    <th className="p-2 text-right">Ventas</th>
                                    <th className="p-2 text-right">Beneficio</th>
                                </tr>
                            </thead>
                            <tbody>
                                {salesByCategory.length === 0 ? (
                                    <tr>
                                        <td colSpan={4} className="p-4 text-center text-sm text-gray-500">No hay datos para los filtros seleccionados.</td>
                                    </tr>
                                ) : (
                                    salesByCategory.map((row) => (
                                        <tr key={row.categoryName} className="border-b last:border-b-0">
                                            <td className="p-2 text-sm font-medium text-gray-800">{row.categoryName}</td>
                                            <td className="p-2 text-right text-sm text-gray-700">{formatInteger(row.quantity)}</td>
                                            <td className="p-2 text-right text-sm text-gray-700">{formatCurrencyCOP(row.revenue)}</td>
                                            <td className="p-2 text-right text-sm text-gray-700">{formatCurrencyCOP(row.profit)}</td>
                                        </tr>
                                    ))
                                )}
                            </tbody>
                        </table>
                    </div>
                </div>
            </section>

            <section className="rounded-xl bg-white p-4 shadow-md">
                <div className="flex items-center justify-between">
                    <h3 className="text-lg font-semibold text-gray-800">Productos con mejor desempeño</h3>
                    <Package size={18} className="text-brand-primary" />
                </div>
                <div className="mt-4 responsive-table">
                    <table className="w-full text-left">
                        <thead className="border-b text-xs uppercase text-gray-500">
                            <tr>
                                <th className="p-2">Producto</th>
                                <th className="p-2">Categoría</th>
                                <th className="p-2 text-right">Cantidad</th>
                                <th className="p-2 text-right">Ventas</th>
                                <th className="p-2 text-right">Beneficio</th>
                            </tr>
                        </thead>
                        <tbody>
                            {salesByProduct.length === 0 ? (
                                <tr>
                                    <td colSpan={5} className="p-4 text-center text-sm text-gray-500">No se encontraron productos para los filtros seleccionados.</td>
                                </tr>
                            ) : (
                                salesByProduct.map((product) => (
                                    <tr key={product.productId || product.productName} className="border-b last:border-b-0">
                                        <td className="p-2 text-sm font-medium text-gray-800">{product.productName}</td>
                                        <td className="p-2 text-sm text-gray-700">{product.categoryName || 'Sin categoría'}</td>
                                        <td className="p-2 text-right text-sm text-gray-700">{formatInteger(product.quantity)}</td>
                                        <td className="p-2 text-right text-sm text-gray-700">{formatCurrencyCOP(product.revenue)}</td>
                                        <td className="p-2 text-right text-sm text-gray-700">{formatCurrencyCOP(product.profit)}</td>
                                    </tr>
                                ))
                            )}
                        </tbody>
                    </table>
                </div>
            </section>

            <section className="rounded-xl bg-white p-4 shadow-md">
                <h3 className="text-lg font-semibold text-gray-800">Detalles de los pedidos</h3>
                <div className="mt-4 responsive-table">
                    <table className="w-full text-left">
                        <thead className="border-b text-xs uppercase text-gray-500">
                            <tr>
                                <th className="w-12 p-3"></th>
                                <th className="p-3">Fecha</th>
                                <th className="p-3">Tipo</th>
                                <th className="p-3">Mesa/Cliente</th>
                                <th className="p-3 text-right">Artículos</th>
                                <th className="p-3 text-right">Ventas</th>
                                <th className="p-3 text-right">Beneficio</th>
                                <th className="p-3">Pago</th>
                            </tr>
                        </thead>
                        <tbody>
                            {filteredOrders.length === 0 ? (
                                <tr>
                                    <td colSpan={8} className="p-6 text-center text-sm text-gray-500">No hay pedidos que coincidan con los filtros seleccionados.</td>
                                </tr>
                            ) : (
                                filteredOrders.map((order) => {
                                    const aggregate = orderAggregates.get(order.id);
                                    if (!aggregate) {
                                        return null;
                                    }

                                    const isExpanded = expandedOrderId === order.id;
                                    const typeBadge = order.type === 'sur_place'
                                        ? (
                                            <span className="inline-flex items-center gap-1.5 rounded-full bg-blue-100 px-2 py-1 text-xs font-medium text-blue-800">
                                                <User size={12} />
                                                En el local
                                            </span>
                                        ) : (
                                            <span className="inline-flex items-center gap-1.5 rounded-full bg-purple-100 px-2 py-1 text-xs font-medium text-purple-800">
                                                <ShoppingBag size={12} />
                                                {orderTypeLabels[order.type]}
                                            </span>
                                        );

                                    const customerLabel = order.type === 'sur_place'
                                        ? (order.table_nom || 'N/A')
                                        : (order.client_name || order.client_address || 'N/A');

                                    const paymentLabel = paymentMethodLabels[(aggregate.paymentMethod ?? order.payment_method ?? 'unknown') as keyof typeof paymentMethodLabels] ?? paymentMethodLabels.unknown;

                                    return (
                                        <React.Fragment key={order.id}>
                                            <tr
                                                onClick={() => setExpandedOrderId(isExpanded ? null : order.id)}
                                                className="cursor-pointer border-b transition hover:bg-gray-50"
                                            >
                                                <td className="p-3 align-top">
                                                    {isExpanded ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                                                </td>
                                                <td className="p-3 text-sm text-gray-700">{new Date(order.date_creation).toLocaleString('es-CO')}</td>
                                                <td className="p-3">{typeBadge}</td>
                                                <td className="p-3 text-sm font-semibold text-gray-900">{customerLabel}</td>
                                                <td className="p-3 text-right text-sm text-gray-700">{formatInteger(aggregate.quantity)}</td>
                                                <td className="p-3 text-right text-sm font-semibold text-gray-900">{formatCurrencyCOP(aggregate.revenue + (deliveryByOrder.get(order.id) ?? 0))}</td>
                                                <td className="p-3 text-right text-sm font-semibold text-emerald-600">{formatCurrencyCOP(aggregate.profit)}</td>
                                                <td className="p-3 text-sm text-gray-700">{paymentLabel}</td>
                                            </tr>
                                            {isExpanded && (
                                                <tr className="bg-gray-50">
                                                    <td colSpan={8} className="p-4">
                                                        <div className="rounded-lg border border-gray-200 bg-white p-4">
                                                            <h4 className="text-sm font-semibold text-gray-800">Artículos incluidos ({aggregate.items.length})</h4>
                                                            <div className="mt-3 responsive-table">
                                                                <table className="w-full text-left">
                                                                    <thead className="border-b text-xs uppercase text-gray-500">
                                                                        <tr>
                                                                            <th className="p-2">Producto</th>
                                                                            <th className="p-2">Categoría</th>
                                                                            <th className="p-2 text-right">Cantidad</th>
                                                                            <th className="p-2 text-right">Ventas</th>
                                                                            <th className="p-2 text-right">Beneficio</th>
                                                                        </tr>
                                                                    </thead>
                                                                    <tbody>
                                                                        {aggregate.items.map((item) => (
                                                                            <tr key={item.productId || item.productName} className="border-b last:border-b-0">
                                                                                <td className="p-2 text-sm font-medium text-gray-800">{item.productName}</td>
                                                                                <td className="p-2 text-sm text-gray-700">{item.categoryName || 'Sin categoría'}</td>
                                                                                <td className="p-2 text-right text-sm text-gray-700">{formatInteger(item.quantity)}</td>
                                                                                <td className="p-2 text-right text-sm text-gray-700">{formatCurrencyCOP(item.revenue)}</td>
                                                                                <td className="p-2 text-right text-sm text-gray-700">{formatCurrencyCOP(item.profit)}</td>
                                                                            </tr>
                                                                        ))}
                                                                        {(deliveryByOrder.get(order.id) ?? 0) > 0 && (
                                                                            <tr>
                                                                                <td className="p-2 text-sm font-medium text-gray-800" colSpan={3}>Domicilio</td>
                                                                                <td className="p-2 text-right text-sm text-gray-700">{formatCurrencyCOP(deliveryByOrder.get(order.id) ?? 0)}</td>
                                                                                <td className="p-2"></td>
                                                                            </tr>
                                                                        )}
                                                                    </tbody>
                                                                </table>
                                                            </div>
                                                        </div>
                                                    </td>
                                                </tr>
                                            )}
                                        </React.Fragment>
                                    );
                                })
                            )}
                        </tbody>
                    </table>
                </div>
            </section>
        </div>
    );
};

export default ResumeVentes;

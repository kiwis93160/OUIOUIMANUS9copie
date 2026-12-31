import React, { useEffect, useState, useCallback, useMemo } from 'react';
import { api } from '../services/api';
import { Order, OrderItem } from '../types';
import { Clock, Eye, User, MapPin, Phone, PlusCircle, Store, Truck } from 'lucide-react';
import Modal from '../components/Modal';
import OrderTimer from '../components/OrderTimer';
import { getOrderUrgencyStyles, getOrderUrgencyToneClasses } from '../utils/orderUrgency';
import { formatCurrencyCOP } from '../utils/formatIntegerAmount';
import { numeroPedido } from '../utils/numeroPedido';
import { comprobanteComoImagen } from '../utils/comprobante';
import { PAYMENTS_PERMISSION_KEY } from '../constants';
import { useAuth } from '../contexts/AuthContext';
import useOnlineOrderingSchedules from '../hooks/useOnlineOrderingSchedules';
import { isWithinWeeklySchedule } from '../utils/weeklyScheduleUtils';
import { createIngredientNameMap, mapIngredientIdsToNames, type IngredientNameMap } from '../utils/ingredientNames';

type PaymentMethod = NonNullable<Order['payment_method']>;
type TakeawayPayment = { method?: PaymentMethod; received?: boolean };

const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
    efectivo: 'Efectivo',
    transferencia: 'Transferencia',
    tarjeta: 'Tarjeta',
};

const Comprobante: React.FC<{ url: string }> = ({ url }) => {
    const [falla, setFalla] = useState(false);
    const imagen = comprobanteComoImagen(url);
    return (
        <>
            {imagen && !falla ? (
                <img src={imagen} alt="Comprobante" onError={() => setFalla(true)} className="w-full h-auto rounded-md" />
            ) : (
                <p className="text-center text-gray-500">No se puede mostrar aquí. Abre el archivo.</p>
            )}
            <a href={url} target="_blank" rel="noopener noreferrer" className="ui-btn-secondary mt-3 w-full">Abrir el archivo</a>
        </>
    );
};

const ReadErrorNotice: React.FC<{ message: string; onReload: () => void }> = ({ message, onReload }) => (
    <div role="alert" className="mt-3 flex flex-col gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm font-medium text-red-700 sm:flex-row sm:items-center sm:justify-between">
        <span>{message}</span>
        <button type="button" onClick={onReload} className="ui-btn-secondary">Recargar</button>
    </div>
);


const TakeawayCard: React.FC<{
    order: Order,
    onValidate?: (orderId: string, payment: TakeawayPayment) => void,
    onDeliver?: (orderId: string, payment: TakeawayPayment) => void,
    onReject?: (orderId: string) => void,
    isProcessing?: boolean,
    canEdit: boolean,
    puedePagos: boolean,
    ingredientNameMap?: IngredientNameMap,
}> = ({ order, onValidate, onDeliver, onReject, isProcessing, canEdit, puedePagos, ingredientNameMap }) => {
    const [isReceiptVisible, setIsReceiptVisible] = useState(false);
    const [isRejecting, setIsRejecting] = useState(false);
    const [chosenMethod, setChosenMethod] = useState<PaymentMethod | null>(null);

    const isPaid = order.payment_status === 'paid';
    const showValidate = Boolean(onValidate) && order.statut === 'pendiente_validacion';
    // Los pedidos en línea se pagan por transferencia; la lista permite corregirlo.
    const paymentMethod = chosenMethod ?? order.payment_method ?? (showValidate ? 'transferencia' : undefined);
    const showReject = Boolean(onReject) && showValidate && puedePagos && canEdit;
    const showDeliver = Boolean(onDeliver) && order.estado_cocina === 'listo';
    const showPaymentChoice = puedePagos && canEdit && (showValidate || (showDeliver && !isPaid));

    const displayName = order.table_nom || `Pedido ${numeroPedido(order)}`;
    const timerStart = order.date_envoi_cuisine || order.date_creation;
    const urgencyStyles = getOrderUrgencyStyles(timerStart);
    const urgencyTone = getOrderUrgencyToneClasses(timerStart);
    const urgencyLabelMap: Record<typeof urgencyStyles.level, string> = {
        normal: 'Normal',
        warning: 'En seguimiento',
        critical: 'Crítico',
    };
    const hasAppliedPromotions = (order.applied_promotions?.length ?? 0) > 0;
    const showPromotionDetails = hasAppliedPromotions;
    const toneBorderStyle = useMemo<React.CSSProperties>(() => ({ borderColor: urgencyTone.toneHex }), [urgencyTone.toneHex]);
    const toneFillStyle = useMemo<React.CSSProperties>(() => ({ backgroundColor: urgencyTone.toneHex }), [urgencyTone.toneHex]);
    const onlineOrderMode = useMemo(() => {
        if (order.type === 'pedir_en_linea') {
            return {
                label: 'Entregar',
                icon: Truck,
                classes: 'bg-emerald-50 text-emerald-700 border-emerald-200',
            };
        }

        if (order.type === 'a_emporter') {
            return {
                label: 'Recoger',
                icon: Store,
                classes: 'bg-indigo-50 text-indigo-700 border-indigo-200',
            };
        }

        return null;
    }, [order.type]);

    const { borderClasses, quantityBackgroundClass } = (() => {
        switch (urgencyStyles.level) {
            case 'critical':
                return {
                    borderClasses: 'border-4 border-status-danger-hover',
                    quantityBackgroundClass: 'bg-status-danger-hover',
                };
            case 'warning':
                return {
                    borderClasses: 'border-4 border-yellow-500',
                    quantityBackgroundClass: 'bg-yellow-500',
                };
            default:
                return {
                    borderClasses: 'border-4 border-brand-dark',
                    quantityBackgroundClass: 'bg-brand-dark',
                };
        }
    })();

    return (
        <div className="relative">
            <div className={`relative flex h-full flex-col overflow-hidden rounded-2xl ${urgencyTone.cardBorder} text-gray-900 transition-colors duration-300 ${urgencyStyles.background}`} style={toneBorderStyle}>
                <span aria-hidden className={`absolute inset-y-0 left-0 w-1 ${urgencyTone.timerBackground}`} style={toneFillStyle} />
                <header className="border-b border-gray-200 px-5 pt-3 pb-2">
                    <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-start">
                        <div className="min-w-0 space-y-0.5">
                            <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
                                <h4 className="text-base font-semibold leading-tight text-gray-900 sm:text-lg md:text-xl">{displayName}</h4>
                                {onlineOrderMode && (
                                    <span className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-1 text-[11px] font-semibold ${onlineOrderMode.classes}`}>
                                        <onlineOrderMode.icon size={12} />
                                        <span>{onlineOrderMode.label}</span>
                                    </span>
                                )}
                            </div>
                            <p className="text-xs text-gray-500">
                                Pedido enviado {new Date(timerStart).toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit' })}
                            </p>
                        </div>
                        <div className="flex w-full justify-start sm:justify-end">
                            <OrderTimer startTime={timerStart} className=" text-sm sm:text-base" />
                        </div>
                    </div>
                </header>

                <div className="flex-1 overflow-hidden px-5 pt-2 pb-4">
                    <div className="flex h-full flex-col gap-1">
                        {order.clientInfo && (
                            <section className="space-y-2 rounded-lg border border-gray-200 bg-gray-50 p-3 text-sm text-gray-900 shadow-sm">
                                {order.clientInfo.nom && (
                                    <div className="space-y-1">
                                        <div className="flex items-center gap-2 text-gray-900">
                                            <User size={16} className={urgencyStyles.icon} />
                                            <span className="font-medium">{order.clientInfo.nom}</span>
                                        </div>
                                        {order.clientInfo.telephone && (
                                            <div className="ml-6 flex items-center gap-2 text-xs text-gray-600">
                                                <Phone size={14} className="text-gray-500" />
                                                <span>{order.clientInfo.telephone}</span>
                                            </div>
                                        )}
                                    </div>
                                )}
                                {order.clientInfo.adresse && (
                                    <div className="flex items-start gap-2 text-gray-700">
                                        <MapPin size={16} className={`mt-0.5 text-gray-500 ${urgencyStyles.icon}`} />
                                        <span className="text-sm text-gray-700">{order.clientInfo.adresse}</span>
                                    </div>
                                )}
                            </section>
                        )}

                        <section className="flex flex-col overflow-hidden gap-1">
                            <h5 className="text-xs font-semibold uppercase tracking-[0.2em] text-gray-500">Artículos</h5>
                            <div className="flex-1 overflow-y-auto pr-1">
                                {order.items.length > 0 ? (
                                    <ul className="space-y-0.5">
                                        {order.items.map((item: OrderItem) => {
                                            const note = item.commentaire?.trim();
                                            const hasExtras = Array.isArray(item.selected_extras) && item.selected_extras.length > 0;
                                            const excludedIngredientLabels = mapIngredientIdsToNames(item.excluded_ingredients, ingredientNameMap);
                                            const hasExcludedIngredients = excludedIngredientLabels.length > 0;
                                            return (
                                                <li
                                                    key={item.id}
                                                    className="flex items-stretch rounded-lg border border-gray-200 bg-gray-50 text-sm text-gray-900 shadow-sm overflow-hidden min-h-[3.5rem]"
                                                >
                                                    <div className="flex flex-1 flex-col gap-1 py-2 pr-3">
                                                        <div className="flex items-center">
                                                            <span
                                                                className={`flex self-stretch w-12 shrink-0 items-center justify-center text-xl font-bold text-white shadow-md ${urgencyTone.quantityBackground} rounded-l-lg`}
                                                                style={toneFillStyle}
                                                            >
                                                                {item.quantite}
                                                            </span>
                                                            <span className="flex-1 px-3 font-semibold text-gray-900 text-[clamp(1.1rem,2.1vw,1.3rem)] leading-snug break-words text-balance whitespace-normal [hyphens:auto]">
                                                                {item.nom_produit}
                                                            </span>
                                                        </div>

                                                        {hasExtras && (
                                                            <div className="ml-12 mt-1 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800 space-y-1">
                                                                {item.selected_extras!.map((extra, extraIndex) => (
                                                                    <div key={`${item.id}-extra-${extraIndex}`} className="flex items-center gap-2">
                                                                        <span className="inline-flex h-5 w-5 flex-shrink-0 items-center justify-center rounded-full bg-emerald-500/10 text-emerald-600">
                                                                            <PlusCircle size={12} />
                                                                        </span>
                                                                        <span className="font-semibold text-emerald-700">{extra.extraName}:</span>
                                                                        <span className="font-semibold text-emerald-800">{extra.optionName}</span>
                                                                    </div>
                                                                ))}
                                                            </div>
                                                        )}

                                                        {hasExcludedIngredients && (
                                                        <p className="ml-12 mt-1 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700">
                                                            🚫 Sin: {excludedIngredientLabels.join(', ')}
                                                        </p>
                                                    )}

                                                        {note && (
                                                            <p className="ml-12 rounded-md border border-dashed border-blue-200 bg-blue-50 px-3 py-2 text-xs font-medium italic text-blue-800">
                                                                {note}
                                                            </p>
                                                        )}
                                                    </div>
                                                </li>
                                            );
                                        })}
                                    </ul>
                                ) : (
                                    <p className="rounded-lg border border-gray-200 bg-gray-50 px-4 py-3 text-xs text-gray-500 shadow-sm">
                                        Este pedido aún no tiene artículos registrados.
                                    </p>
                                )}
                            </div>
                        </section>

                        {showPromotionDetails && (
                            <section className="space-y-2 rounded-lg border border-emerald-200 bg-emerald-50 bg-emerald-50 px-3 py-2 text-sm text-emerald-900 shadow-sm">
                                {hasAppliedPromotions && (
                                    <ul className="space-y-0.5" aria-label="Promociones">
                                        {order.applied_promotions!.map(promotion => {
                                            const promoCode = typeof promotion.config === 'object' && promotion.config !== null
                                                ? (promotion.config as Record<string, unknown>).promo_code
                                                : undefined;

                                            return (
                                                <li
                                                    key={`${promotion.promotion_id}-${promotion.name}`}
                                                    className="rounded-md border border-emerald-200 bg-white/70 px-3 py-2 text-emerald-900 shadow-sm"
                                                >
                                                    <div className="flex items-center justify-between gap-3">
                                                        <p className="font-medium leading-tight">
                                                            {promotion.name}{promoCode ? ` (Código: ${promoCode})` : ''}
                                                        </p>
                                                        <p className="text-sm font-semibold text-emerald-700 whitespace-nowrap">
                                                            -{formatCurrencyCOP(promotion.discount_amount || 0)}
                                                        </p>
                                                    </div>
                                                </li>
                                            );
                                        })}
                                    </ul>
                                )}
                            </section>
                        )}

                        <div className="mt-auto flex items-center justify-between rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 font-semibold text-gray-900 shadow-sm">
                            <span>Total</span>
                            <span className="text-lg sm:text-xl text-gray-900">{formatCurrencyCOP(order.total)}</span>
                        </div>
                        <div className="flex items-center justify-between rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 text-sm font-semibold text-gray-900 shadow-sm">
                            <span>Pago: {order.payment_method ? PAYMENT_METHOD_LABELS[order.payment_method] : 'Sin definir'}</span>
                            <span className={isPaid ? 'text-emerald-700' : 'text-amber-700'}>{isPaid ? 'Recibido' : 'Pendiente'}</span>
                        </div>
                    </div>
                </div>

                <footer className="border-t border-gray-200 px-5 pb-5 pt-4">
                    {(onValidate || onDeliver) && (
                        <div className="space-y-2">
                            {puedePagos && (
                                <button
                                    onClick={() => setIsReceiptVisible(true)}
                                    className="w-full ui-btn ui-btn-secondary"
                                    type="button"
                                >
                                    <Eye size={16} className={urgencyStyles.icon} /> {order.receipt_url ? 'Ver comprobante' : 'Comprobante no disponible'}
                                </button>
                            )}
                            {showPaymentChoice && (
                                <label className="block text-sm font-medium text-gray-700">
                                    Medio de pago
                                    <select
                                        value={paymentMethod ?? ''}
                                        onChange={event => setChosenMethod(event.target.value as PaymentMethod)}
                                        disabled={isProcessing}
                                        className="mt-1 ui-select w-full"
                                    >
                                        <option value="" disabled>Elige el medio de pago</option>
                                        {(Object.keys(PAYMENT_METHOD_LABELS) as PaymentMethod[]).map(method => (
                                            <option key={method} value={method}>{PAYMENT_METHOD_LABELS[method]}</option>
                                        ))}
                                    </select>
                                </label>
                            )}
                            {showValidate && (
                                <p className="text-center text-sm font-semibold text-gray-900">Total a recibir: {formatCurrencyCOP(order.total)}</p>
                            )}
                            {showValidate && (
                                <button
                                    onClick={() => onValidate?.(order.id, { method: paymentMethod, received: true })}
                                    disabled={isProcessing || !canEdit || !paymentMethod}
                                    className="w-full ui-btn ui-btn-info uppercase disabled:cursor-not-allowed disabled:opacity-60"
                                    type="button"
                                >
                                    {isProcessing ? 'Validando...' : 'Pago recibido, enviar a cocina'}
                                </button>
                            )}
                            {showReject && (
                                <button
                                    onClick={() => setIsRejecting(true)}
                                    disabled={isProcessing}
                                    className="w-full ui-btn ui-btn-secondary text-red-700"
                                    type="button"
                                >
                                    Rechazar
                                </button>
                            )}
                            {showDeliver && (
                                <button
                                    onClick={() => onDeliver?.(order.id, isPaid ? {} : { method: paymentMethod, received: true })}
                                    disabled={isProcessing || !canEdit || (!isPaid && !paymentMethod)}
                                    className="w-full ui-btn ui-btn-success uppercase disabled:cursor-not-allowed disabled:opacity-60"
                                    type="button"
                                >
                                    {isProcessing ? 'Procesando...' : isPaid ? 'Entregar' : 'Cobrar y entregar'}
                                </button>
                            )}
                        </div>
                    )}
                </footer>
            </div>
            {isReceiptVisible && (
                <Modal isOpen onClose={() => setIsReceiptVisible(false)} title="Comprobante de pago">
                    {/* Ancho fijo: la ventana no depende del tamaño de la foto que mande el cliente. */}
                    <div className="w-[30rem] max-w-full">
                        <p className="mb-3 text-center text-gray-700">
                            Pedido {numeroPedido(order)}{order.clientInfo?.nom ? ` · ${order.clientInfo.nom}` : ''}
                            <span className="block text-2xl font-bold text-gray-900">Total: {formatCurrencyCOP(order.total)}</span>
                        </p>
                        {order.receipt_url ? (
                            <Comprobante url={order.receipt_url} />
                        ) : (
                            <p className="text-center text-gray-500">No se proporcionó comprobante.</p>
                        )}
                    </div>
                </Modal>
            )}
            {isRejecting && showReject && (
                <Modal isOpen onClose={() => setIsRejecting(false)} title="¿Rechazar este pedido?">
                    <div className="w-[30rem] max-w-full space-y-4 text-gray-700">
                        <p className="text-center">
                            Pedido {numeroPedido(order)}{order.clientInfo?.nom ? ` · ${order.clientInfo.nom}` : ''}
                            <span className="block text-2xl font-bold text-gray-900">Total: {formatCurrencyCOP(order.total)}</span>
                        </p>
                        <p>El cliente verá que no pudimos aceptarlo y lo que se descontó vuelve al inventario. No se puede deshacer.</p>
                        {order.receipt_url && (
                            <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 font-medium text-amber-800">
                                Este cliente envió un comprobante. Revisa primero la cuenta: si el dinero llegó, no lo rechaces.
                            </p>
                        )}
                        <div className="flex flex-col gap-2 sm:flex-row-reverse">
                            <button type="button" onClick={() => onReject?.(order.id)} disabled={isProcessing} className="ui-btn ui-btn-danger flex-1">
                                {isProcessing ? 'Rechazando...' : 'Sí, rechazar'}
                            </button>
                            <button type="button" onClick={() => setIsRejecting(false)} disabled={isProcessing} className="ui-btn ui-btn-secondary flex-1">
                                Cancelar
                            </button>
                        </div>
                    </div>
                </Modal>
            )}
        </div>
    );
};


const ParaLlevar: React.FC = () => {
    const [pendingOrders, setPendingOrders] = useState<Order[]>([]);
    const [readyOrders, setReadyOrders] = useState<Order[]>([]);
    const [loading, setLoading] = useState(true);
    const [processingOrderId, setProcessingOrderId] = useState<string | null>(null);
    const { role } = useAuth();
    const canEdit = role?.permissions?.['/para-llevar'] === 'editor';
    const puedePagos = role?.permissions?.[PAYMENTS_PERMISSION_KEY] === 'editor';
    const { schedule: weeklySchedule, loading: scheduleLoading, error: scheduleError, refresh: refreshSchedule } = useOnlineOrderingSchedules();
    const [now, setNow] = useState(() => new Date());
    const [ingredientNameMap, setIngredientNameMap] = useState<IngredientNameMap>({});

    useEffect(() => {
        if (typeof window === 'undefined') {
            return undefined;
        }

        const updateNow = () => setNow(new Date());
        updateNow();
        const interval = window.setInterval(updateNow, 60000);
        return () => window.clearInterval(interval);
    }, []);

    useEffect(() => {
        let isMounted = true;
        const loadIngredients = async () => {
            try {
                const data = await api.getIngredients();
                if (isMounted) {
                    setIngredientNameMap(createIngredientNameMap(data));
                }
            } catch (error) {
                console.error('Failed to fetch ingredients', error);
            }
        };

        loadIngredients();
        return () => {
            isMounted = false;
        };
    }, []);

    const isCurrentlyOnline = useMemo(() => {
        return isWithinWeeklySchedule(weeklySchedule, now);
    }, [weeklySchedule, now]);

    const todaySchedule = useMemo(() => {
        if (!weeklySchedule) return null;
        const dayMap = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'] as const;
        const dayKey = dayMap[now.getDay()];
        return weeklySchedule[dayKey];
    }, [now, weeklySchedule]);

    const scheduleStatusLabel = useMemo(() => {
        if (scheduleLoading) {
            return 'Cargando horarios...';
        }

        if (!todaySchedule) {
            return 'Hoy: Horarios no configurados';
        }

        if (todaySchedule.closed) {
            return 'Hoy: Cerrado';
        }

        const startTime = todaySchedule.startTime?.trim();
        const endTime = todaySchedule.endTime?.trim();

        if (!startTime || !endTime) {
            return 'Hoy: Horarios no disponibles';
        }

        return `Hoy: ${startTime} - ${endTime}`;
    }, [scheduleLoading, todaySchedule]);

    const fetchOrders = useCallback(async () => {
        // Don't set loading to true on refetches for a smoother experience
        try {
            const { pending, ready } = await api.getTakeawayOrders();
            setPendingOrders(pending.sort((a,b) => a.date_creation - b.date_creation));
            setReadyOrders(ready.sort((a,b) => (a.date_listo_cuisine || 0) - (b.date_listo_cuisine || 0)));
        } catch (error) {
            console.error("Failed to fetch takeaway orders", error);
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        setLoading(true);
        fetchOrders();
        const interval = setInterval(fetchOrders, 10000); // Poll for new orders
        const unsubscribe = api.notifications.subscribe('orders_updated', fetchOrders);
        return () => {
            clearInterval(interval);
            unsubscribe();
        };
    }, [fetchOrders]);
    
    const handleValidate = async (orderId: string, payment: TakeawayPayment) => {
        if (processingOrderId) return; // Prevent multiple actions at once
        setProcessingOrderId(orderId);
        try {
            await api.validateTakeawayOrder(orderId, payment);
            await fetchOrders(); // Refresh immediately after action
        } catch (error: any) {
            console.error("Failed to validate order:", error);
            alert(error?.message ?? 'No se pudo validar el pedido.');
        } finally {
            setProcessingOrderId(null);
        }
    };
    
    const handleReject = async (orderId: string) => {
        if (processingOrderId) return; // Prevent multiple actions at once
        setProcessingOrderId(orderId);
        try {
            await api.rejectTakeawayOrder(orderId);
        } catch (error) {
            console.error("Failed to reject order:", error);
            alert(error instanceof Error ? error.message : 'No se pudo rechazar el pedido.');
        } finally {
            await fetchOrders(); // La lista muestra lo que quedó en la base, también si algo falló.
            setProcessingOrderId(null);
        }
    };

    const handleDeliver = async (orderId: string, payment: TakeawayPayment) => {
        if (processingOrderId) return; // Prevent multiple actions at once
        setProcessingOrderId(orderId);
        try {
            await api.markTakeawayAsDelivered(orderId, payment);
            await fetchOrders(); // Refresh immediately after action
        } catch (error) {
            console.error("Failed to mark order as delivered:", error);
            const detail = error instanceof Error ? error.message : 'Error desconocido';
            alert(`${detail}\nEl pedido sigue en la lista: inténtalo de nuevo.`);
        } finally {
            setProcessingOrderId(null);
        }
    };

    if (loading) return <div className="text-gray-700">Cargando pedidos para llevar...</div>;

    // Sin permiso de pagos solo se entregan pedidos ya pagados.
    const visibleReady = puedePagos ? readyOrders : readyOrders.filter(order => order.payment_status === 'paid');

    return (
        <div className="space-y-5">
            {!canEdit && (
                <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm font-medium text-amber-800">
                    Solo lectura: tu perfil puede ver los pedidos, pero no modificarlos.
                </p>
            )}
            <div className="rounded-2xl border border-gray-200 bg-white shadow-sm p-[10px] sm:p-[10px]">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="flex items-center gap-2.5">
                        <div className="flex h-10 w-10 items-center justify-center rounded-full bg-blue-100 text-blue-600">
                            <Clock size={20} />
                        </div>
                        <div>
                            <h2 className="text-base font-semibold text-gray-900">Disponibilidad de pedidos en línea</h2>
                            <p className="text-sm text-gray-500">
                                {scheduleStatusLabel}
                            </p>
                        </div>
                    </div>
                            <span
                                className={`inline-flex items-center gap-2 rounded-full px-3 py-1 text-xs font-semibold uppercase tracking-[0.2em] ${
                                    isCurrentlyOnline
                                        ? 'bg-emerald-100 text-emerald-700'
                                        : 'bg-amber-100 text-amber-700'
                                }`}
                            >
                                <span className={`h-2 w-2 rounded-full ${isCurrentlyOnline ? 'bg-emerald-500' : 'bg-amber-500'}`} />
                                {isCurrentlyOnline ? 'Abierto' : 'Cerrado'}
                            </span>
                </div>
                {scheduleError && <ReadErrorNotice message={scheduleError} onReload={refreshSchedule} />}
            </div>

            <div className={`mt-6 grid grid-cols-1 gap-8 ${puedePagos ? 'md:grid-cols-2' : ''}`}>
                {/* Column for validation */}
                {puedePagos && (
                <div className="bg-gray-100 p-4 rounded-xl">
                    <h2 className="text-lg sm:text-xl font-bold mb-4 text-center text-blue-700">Pendientes de validación ({pendingOrders.length})</h2>
                    <div className="space-y-4">
                        {pendingOrders.length > 0 ? pendingOrders.map(order => (
                            <TakeawayCard
                                key={order.id}
                                order={order}
                                onValidate={handleValidate}
                                onReject={handleReject}
                                isProcessing={processingOrderId === order.id}
                                canEdit={canEdit}
                                puedePagos={puedePagos}
                                ingredientNameMap={ingredientNameMap}
                            />
                        )) : <p className="text-center text-gray-500 py-8">No hay pedidos para validar.</p>}
                    </div>
                </div>
                )}

                {/* Column for ready orders */}
                <div className="bg-gray-100 p-4 rounded-xl">
                    <h2 className="text-lg sm:text-xl font-bold mb-4 text-center text-green-700">Pedidos listos ({visibleReady.length})</h2>
                    <div className={puedePagos ? 'space-y-4' : 'grid grid-cols-1 gap-4 lg:grid-cols-2 2xl:grid-cols-3'}>
                        {visibleReady.length > 0 ? visibleReady.map(order => (
                            <TakeawayCard
                                key={order.id}
                                order={order}
                                onDeliver={handleDeliver}
                                isProcessing={processingOrderId === order.id}
                                canEdit={canEdit}
                                puedePagos={puedePagos}
                                ingredientNameMap={ingredientNameMap}
                            />
                        )) : <p className="text-center text-gray-500 py-8">No hay pedidos listos.</p>}
                    </div>
                </div>
            </div>
        </div>
    );
};

export default ParaLlevar;

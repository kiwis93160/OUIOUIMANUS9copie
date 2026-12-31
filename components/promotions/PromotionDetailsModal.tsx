import React, { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { X, Calendar, Percent } from 'lucide-react';
import type { Promotion } from '../../types/promotions';
import { fetchPromotionUsages, PromotionUsage } from '../../services/promotionsApi';
import { formatCurrencyCOP } from '../../utils/formatIntegerAmount';
import {
  Catalog,
  TYPE_LABELS,
  describeRow,
  formFromPromotion,
  formatBogotaDate,
  fromBogotaInput,
  readRow,
  scheduleText,
} from './promotionForm';

interface PromotionDetailsModalProps {
  isOpen: boolean;
  onClose: () => void;
  promotion: Promotion;
  catalog?: Catalog | null;
}

const CARD = 'rounded-2xl border border-slate-200 bg-white/90 p-4 shadow-sm';

const Row: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <div className="flex items-start justify-between gap-3">
    <dt className="font-medium">{label}</dt>
    <dd className="text-right">{children}</dd>
  </div>
);

const PromotionDetailsModal: React.FC<PromotionDetailsModalProps> = ({ isOpen, onClose, promotion, catalog }) => {
  const [usages, setUsages] = useState<PromotionUsage[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'details' | 'usages'>('details');

  const loadUsages = useCallback(async () => {
    setUsages(null);
    setError(null);
    try {
      setUsages(await fetchPromotionUsages(promotion.id));
    } catch (err) {
      setError('No se pudieron cargar los usos.');
      console.error(err);
    }
  }, [promotion.id]);

  useEffect(() => {
    if (isOpen) loadUsages();
  }, [isOpen, loadUsages]);

  if (!isOpen) return null;

  const form = formFromPromotion(promotion);
  const applies = readRow(promotion) !== null;
  const names = (ids: string[], list: { id: string; name: string }[] = []) =>
    ids.map(id => list.find(x => x.id === id)?.name ?? 'Ya no está en la carta').join(', ');
  const totalUses = usages ? usages.length : promotion.usage_count;
  const totalDiscount = (usages ?? []).reduce((sum, u) => sum + u.discount_amount, 0);
  const tabClass = (on: boolean) =>
    `rounded-full px-4 py-2 text-sm font-semibold transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-primary ${
      on ? 'border border-brand-primary bg-brand-primary/10 text-black shadow' : 'border border-transparent text-black hover:bg-slate-100'
    }`;

  // Fuera de la página: dentro, la cabecera de la aplicación tapa la ventana en el teléfono.
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 px-3 py-6 backdrop-blur-sm">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="promotion-details-title"
        className="flex w-full max-w-4xl max-h-[90vh] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-gradient-to-br from-white to-slate-50 text-black shadow-2xl ring-1 ring-slate-100"
      >
        <div className="flex items-center justify-between gap-3 border-b border-slate-200/80 bg-white/90 px-5 py-4 text-black">
          <h2 id="promotion-details-title" className="text-xl font-semibold leading-snug sm:text-2xl">Detalles de la promoción</h2>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-transparent text-black transition hover:bg-slate-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-primary"
            aria-label="Cerrar los detalles de la promoción"
          >
            <X size={22} />
          </button>
        </div>

        <div className="flex flex-wrap gap-2 border-b border-slate-200/80 bg-slate-100/60 px-4 py-3 sm:px-6">
          <button type="button" className={tabClass(activeTab === 'details')} onClick={() => setActiveTab('details')}>Detalles</button>
          <button type="button" className={tabClass(activeTab === 'usages')} onClick={() => setActiveTab('usages')}>Usos ({totalUses})</button>
        </div>

        <div className="flex-1 overflow-y-auto bg-white/80 px-4 py-5 text-black sm:px-6">
          {activeTab === 'details' && (
            <div className="space-y-5">
              <div className={CARD}>
                <h3 className="text-lg font-semibold text-black">{promotion.name}</h3>
                <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
                  <span className={`inline-flex items-center rounded-full px-3 py-1 text-xs font-semibold text-black ${promotion.status === 'active' ? 'bg-green-100' : 'bg-gray-100'}`}>
                    {promotion.status === 'active' ? 'Activa' : 'En pausa'}
                  </span>
                  <span className="font-medium">{TYPE_LABELS[promotion.type] ?? promotion.type}</span>
                </div>
                <p className="mt-2 text-sm">
                  {applies ? describeRow(promotion, catalog ?? undefined) : 'Está incompleta: el sitio no la aplica. Edítala y guárdala de nuevo.'}
                </p>
                <p className="mt-2 text-xs text-slate-500">
                  Creada el {formatBogotaDate(promotion.created_at)} · Último cambio el {formatBogotaDate(promotion.updated_at)}
                </p>
              </div>

              <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
                <div className={CARD}>
                  <h4 className="mb-2 flex items-center gap-2 text-sm font-semibold uppercase tracking-wide text-black">
                    <Calendar size={16} />
                    Cuándo y para quién
                  </h4>
                  <dl className="space-y-2 text-sm text-black">
                    <Row label="Días y horas">{scheduleText(promotion) || 'Todos los días, a toda hora'}</Row>
                    <Row label="Empieza">{form.start ? formatBogotaDate(fromBogotaInput(form.start)) : 'Sin fecha'}</Row>
                    <Row label="Termina">{form.end ? formatBogotaDate(fromBogotaInput(form.end, true)) : 'Sin fecha'}</Row>
                    <Row label="Pedidos">
                      {form.orderTypes.length
                        ? form.orderTypes.map(t => ({ domicilio: 'Domicilio', recoger: 'Recoger', sur_place: 'En el local' })[t as 'domicilio'] ?? t).join(', ')
                        : 'Domicilio y recoger'}
                    </Row>
                    <Row label="Usos en total">{form.maxUses || 'Sin límite'}</Row>
                    <Row label="Usos por cliente">{form.perClient || 'Sin límite'}</Row>
                    {form.firstOnly && <Row label="Primer pedido">Solo en el primero</Row>}
                  </dl>
                </div>

                <div className={CARD}>
                  <h4 className="mb-2 flex items-center gap-2 text-sm font-semibold uppercase tracking-wide text-black">
                    <Percent size={16} />
                    Qué da
                  </h4>
                  <dl className="space-y-2 text-sm text-black">
                    {form.code && <Row label="Código"><span className="font-mono">{form.code}</span></Row>}
                    {form.categoryIds.length > 0 && <Row label="Categorías">{names(form.categoryIds, catalog?.categories)}</Row>}
                    {form.productIds.length > 0 && <Row label="Productos">{names(form.productIds, catalog?.products)}</Row>}
                    <Row label="Pedido mínimo">{Number(form.min) > 0 ? formatCurrencyCOP(Number(form.min)) : 'Sin mínimo'}</Row>
                    {Number(form.max) > 0 && <Row label="Pedido máximo">{formatCurrencyCOP(Number(form.max))}</Row>}
                    {Number(form.cap) > 0 && <Row label="Descuento máximo">{formatCurrencyCOP(Number(form.cap))}</Row>}
                    <Row label="Prioridad">{promotion.priority}</Row>
                  </dl>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'usages' && (
            <div className="space-y-4">
              {error ? (
                <div role="alert" className="rounded-xl border border-red-200 bg-red-50/90 px-4 py-3 text-sm font-medium text-black shadow-sm">
                  {error}{' '}
                  <button type="button" className="font-semibold underline" onClick={loadUsages}>Reintentar</button>
                </div>
              ) : usages === null ? (
                <div className="flex items-center justify-center gap-3 rounded-2xl border border-slate-200 bg-white/90 py-10 text-black shadow-sm">
                  <div className="h-8 w-8 animate-spin rounded-full border-b-2 border-brand-primary"></div>
                  <span>Cargando...</span>
                </div>
              ) : usages.length === 0 ? (
                <div className="rounded-2xl border border-slate-200 bg-white/80 py-10 text-center text-sm font-medium text-black shadow-sm">
                  Todavía nadie ha usado esta promoción.
                </div>
              ) : (
                <>
                  <p className="text-sm font-medium">
                    {usages.length} {usages.length === 1 ? 'uso' : 'usos'} · {formatCurrencyCOP(totalDiscount)} descontados en total
                  </p>
                  <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-sm">
                    <table className="w-full divide-y divide-slate-200 text-sm text-black">
                      <thead className="bg-slate-50/90 text-xs font-semibold uppercase tracking-wide text-slate-700">
                        <tr>
                          <th className="px-3 py-3 text-left">Fecha</th>
                          <th className="px-3 py-3 text-left">Pedido</th>
                          <th className="px-3 py-3 text-left">Cliente</th>
                          <th className="px-3 py-3 text-right">Descuento</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {usages.map(usage => (
                          <tr key={usage.id}>
                            <td className="px-3 py-3 font-medium">{formatBogotaDate(usage.applied_at)}</td>
                            <td className="px-3 py-3">{usage.order_number ? `#${usage.order_number}` : usage.order_id.substring(0, 8)}</td>
                            <td className="px-3 py-3">{usage.customer_phone || '—'}</td>
                            <td className="px-3 py-3 text-right font-semibold">{formatCurrencyCOP(usage.discount_amount)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </div>
          )}
        </div>

        <div className="flex justify-end border-t border-slate-200 bg-slate-50/80 p-4">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center justify-center rounded-full border border-slate-300 px-5 py-2.5 text-sm font-semibold text-black transition hover:bg-slate-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-primary"
          >
            Cerrar
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
};

export default PromotionDetailsModal;

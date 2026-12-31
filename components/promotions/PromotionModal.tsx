import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import type { Promotion } from '../../types/promotions';
import { createPromotion, updatePromotion } from '../../services/promotionsApi';
import { formatCurrencyCOP } from '../../utils/formatIntegerAmount';
import {
  Catalog,
  DAY_NAMES,
  PromotionForm,
  TYPE_OPTIONS,
  WEEK,
  buildRow,
  describeRow,
  emptyForm,
  exampleFor,
  formFromPromotion,
  hasNoValue,
  normalizeCode,
  validateForm,
} from './promotionForm';

interface PromotionModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: () => void;
  promotion?: Promotion;
  /** Las demás promociones, para no repetir un código. */
  others?: Promotion[];
  catalog: Catalog | null;
  catalogError?: string | null;
  onRetryCatalog?: () => void;
}

type Tab = 'main' | 'options' | 'visuals';

const TABS: { id: Tab; label: string }[] = [
  { id: 'main', label: 'Lo principal' },
  { id: 'options', label: 'Más opciones' },
  { id: 'visuals', label: 'Cómo se ve' },
];

const CARD = 'space-y-4 rounded-2xl border border-slate-200 bg-white/90 p-4 shadow-lg ring-1 ring-slate-100 sm:p-5';
const LABEL = 'block text-xs font-semibold uppercase tracking-wide text-black';
const CHIP = 'inline-flex cursor-pointer items-center gap-2 rounded-xl border px-3 py-2 text-sm text-black shadow-sm';
const chip = (checked: boolean) => `${CHIP} ${checked ? 'border-brand-primary bg-brand-primary/10 font-semibold' : 'border-slate-200 bg-white/80 hover:border-brand-primary'}`;
const HINT = 'text-xs text-slate-600';

const toggle = <T,>(items: T[], item: T): T[] => (items.includes(item) ? items.filter(x => x !== item) : [...items, item]);

const Check: React.FC<{ checked: boolean; onChange: () => void; children: React.ReactNode }> = ({ checked, onChange, children }) => (
  <label className={chip(checked)}>
    <input type="checkbox" checked={checked} onChange={onChange} className="h-4 w-4 shrink-0 rounded border-slate-300" />
    <span>{children}</span>
  </label>
);

const Field: React.FC<{ id: string; label: string; hint?: string; children: React.ReactNode }> = ({ id, label, hint, children }) => (
  <div className="space-y-1.5">
    <label htmlFor={id} className={LABEL}>{label}</label>
    {children}
    {hint && <p className={HINT}>{hint}</p>}
  </div>
);

const PromotionModal: React.FC<PromotionModalProps> = ({
  isOpen, onClose, onSave, promotion, others = [], catalog, catalogError, onRetryCatalog,
}) => {
  const [form, setForm] = useState<PromotionForm>(() => (promotion ? formFromPromotion(promotion) : emptyForm()));
  const [tab, setTab] = useState<Tab>('main');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!isOpen) return null;

  const set = <K extends keyof PromotionForm>(key: K, value: PromotionForm[K]) => {
    setError(null);
    setForm(current => ({ ...current, [key]: value }));
  };
  const setVisual = (key: string, value: string) => set('visuals', { ...form.visuals, [key]: value });
  const visual = (key: string) => String(form.visuals[key] ?? '');

  const { type } = form;
  const kind = type === 'percentage' || type === 'fixed_amount' ? type : form.kind;
  const lockedKind = type === 'percentage' || type === 'fixed_amount';
  const noValue = hasNoValue(type);
  const isCombo = type === 'combo';

  const row = buildRow(form, catalog ?? undefined);
  const problem = validateForm(form, others, promotion?.id);
  const summary = problem ? '' : describeRow(row, catalog ?? undefined);
  const example = problem || !catalog ? null : exampleFor(row, catalog);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;
    if (problem) {
      setError(problem);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      if (promotion) await updatePromotion(promotion.id, row);
      else await createPromotion(row);
      onSave();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo guardar la promoción.');
    } finally {
      setLoading(false);
    }
  };

  const picker = (withCategories: boolean, withProducts: boolean, title: string) => {
    if (catalogError) {
      return (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-black">
          {catalogError}{' '}
          <button type="button" className="font-semibold underline" onClick={onRetryCatalog}>Reintentar</button>
        </div>
      );
    }
    if (!catalog) return <p className="text-sm text-black">Cargando la carta...</p>;
    if (!catalog.products.length) return <p className="text-sm text-black">No hay productos en la carta todavía.</p>;
    const groups = [...catalog.categories, { id: '', name: 'Sin categoría' }]
      .map(c => ({ ...c, products: catalog.products.filter(p => (p.categoryId ?? '') === c.id) }))
      .filter(g => g.products.length);
    return (
      <fieldset className="space-y-3">
        <legend className={LABEL}>{title}</legend>
        {withCategories && (
          <div className="space-y-2 pt-2">
            {withProducts && <p className={HINT}>Una categoría entera:</p>}
            <div className="flex flex-wrap gap-2">
              {catalog.categories.map(c => (
                <Check key={c.id} checked={form.categoryIds.includes(c.id)} onChange={() => set('categoryIds', toggle(form.categoryIds, c.id))}>
                  {c.name}
                </Check>
              ))}
            </div>
          </div>
        )}
        {withProducts && (
          <details className="pt-1" open={!withCategories || form.productIds.length > 0}>
            <summary className="cursor-pointer text-sm font-semibold text-black">
              {withCategories ? 'O productos sueltos' : 'Productos'}
              {form.productIds.length > 0 ? ` (${form.productIds.length} elegidos)` : ''}
            </summary>
            <div className="mt-2 max-h-56 space-y-3 overflow-y-auto rounded-xl border border-slate-200 bg-white p-3">
              {groups.map(g => (
                <div key={g.id || 'otros'} className="space-y-1.5">
                  <p className={HINT}>{g.name}</p>
                  <div className="flex flex-wrap gap-2">
                    {g.products.map(p => (
                      <Check key={p.id} checked={form.productIds.includes(p.id)} onChange={() => set('productIds', toggle(form.productIds, p.id))}>
                        {p.name} · {formatCurrencyCOP(p.price)}{p.available ? '' : ' (agotado)'}
                      </Check>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </details>
        )}
      </fieldset>
    );
  };

  const amount = (id: string, label: string, key: 'min' | 'max' | 'cap', hint?: string) => (
    <Field id={id} label={label} hint={hint}>
      <input
        id={id}
        type="number"
        inputMode="numeric"
        min="0"
        step="1000"
        value={form[key]}
        onChange={e => set(key, e.target.value)}
        className="ui-input"
        placeholder="Sin límite"
      />
    </Field>
  );

  // Fuera de la página: dentro, la cabecera de la aplicación tapa la ventana en el teléfono.
  return createPortal(
    <div className="promotion-modal fixed inset-0 z-50 flex items-start justify-center bg-slate-950/80 px-3 py-6 text-black backdrop-blur-sm sm:items-center">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="promotion-modal-title"
        className="promotion-modal__content flex w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-gradient-to-br from-white to-slate-50 text-black shadow-2xl ring-1 ring-slate-100 max-h-[90vh] sm:max-w-4xl lg:max-h-[88vh]"
      >
        <div className="flex items-center justify-between gap-3 border-b border-slate-200/80 bg-white/90 px-4 py-3 sm:px-6">
          <h2 id="promotion-modal-title" className="text-xl font-semibold leading-snug sm:text-2xl">
            {promotion ? 'Editar promoción' : 'Nueva promoción'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-transparent text-black transition hover:bg-slate-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-primary"
            aria-label="Cerrar la ventana de promoción"
          >
            <X size={22} />
          </button>
        </div>

        <div className="flex flex-wrap gap-2 border-b border-slate-200/80 bg-slate-100/70 px-4 py-2 sm:px-6">
          {TABS.map(t => (
            <button
              key={t.id}
              type="button"
              className={`rounded-full px-3 py-2 text-sm font-semibold transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-primary sm:px-4 ${
                tab === t.id ? 'border border-brand-primary bg-brand-primary/10 text-black shadow' : 'border border-transparent text-black hover:bg-slate-100'
              }`}
              onClick={() => setTab(t.id)}
            >
              {t.label}
            </button>
          ))}
        </div>

        <form id="promotion-form" noValidate onSubmit={handleSubmit} className="min-h-0 flex-1 space-y-4 overflow-y-auto px-3 py-4 text-black sm:px-6">
          {tab === 'main' && (
            <>
              <div className={CARD}>
                <Field id="type" label="¿Qué promoción?">
                  <select id="type" value={type} onChange={e => set('type', e.target.value as PromotionForm['type'])} className="ui-input">
                    {isCombo && <option value="combo">Combo (ya no se usa)</option>}
                    {TYPE_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
                  </select>
                </Field>
                {isCombo && <p className="text-sm text-red-700">El sitio no aplica este tipo: los combos están en la carta. Elige otro tipo.</p>}
                {form.keep.customer_groups !== undefined && (
                  <p className="text-sm text-red-700">Tenía « grupos de clientes », que no existen. Si la guardas, valdrá para todos.</p>
                )}

                {type === 'promo_code' && (
                  <Field id="promo_code" label="Código que escribe el cliente" hint="Se guarda en mayúsculas. Ejemplo: BIENVENIDO">
                    <input
                      id="promo_code"
                      type="text"
                      maxLength={40}
                      autoCapitalize="characters"
                      autoComplete="off"
                      value={form.code}
                      onChange={e => set('code', e.target.value.replace(/[a-z]/g, c => c.toUpperCase()))}
                      onBlur={() => set('code', normalizeCode(form.code))}
                      className="ui-input font-mono"
                    />
                  </Field>
                )}

                {type === 'buy_x_get_y' && (
                  <>
                    <div className="grid grid-cols-2 gap-3">
                      <Field id="buy_quantity" label="Lleva">
                        <input id="buy_quantity" type="number" inputMode="numeric" min="1" value={form.buy} onChange={e => set('buy', e.target.value)} className="ui-input" />
                      </Field>
                      <Field id="get_quantity" label="De esos, gratis">
                        <input id="get_quantity" type="number" inputMode="numeric" min="1" value={form.get} onChange={e => set('get', e.target.value)} className="ui-input" />
                      </Field>
                    </div>
                    <p className={HINT}>2 y 1 = 2x1. 3 y 1 = 3x2. Los platos deben ser iguales; los extras se pagan.</p>
                    {picker(true, true, '¿En qué?')}
                  </>
                )}

                {type === 'free_product' && picker(false, true, '¿Qué se regala?')}

                {type === 'free_shipping' && <p className="text-sm text-black">El cliente no paga el domicilio.</p>}

                {!noValue && !isCombo && (
                  <>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      {!lockedKind && (
                        <Field id="discount_type" label="Descuento en">
                          <select id="discount_type" value={form.kind} onChange={e => set('kind', e.target.value as PromotionForm['kind'])} className="ui-input">
                            <option value="percentage">Porcentaje (%)</option>
                            <option value="fixed_amount">Pesos ($)</option>
                          </select>
                        </Field>
                      )}
                      <Field id="discount_value" label={kind === 'percentage' ? 'Porcentaje (%)' : 'Valor en pesos ($)'}>
                        <input
                          id="discount_value"
                          type="number"
                          inputMode="decimal"
                          min="0"
                          max={kind === 'percentage' ? 100 : undefined}
                          step={kind === 'percentage' ? 1 : 500}
                          value={form.value}
                          onChange={e => set('value', e.target.value)}
                          className="ui-input"
                        />
                      </Field>
                    </div>
                    <Field id="applies_to" label="Se descuenta de">
                      <select id="applies_to" value={form.appliesTo} onChange={e => set('appliesTo', e.target.value as PromotionForm['appliesTo'])} className="ui-input">
                        <option value="total">Todo el pedido</option>
                        <option value="categories">Categorías</option>
                        <option value="products">Productos específicos</option>
                        <option value="shipping">El domicilio</option>
                      </select>
                    </Field>
                    {form.appliesTo === 'categories' && picker(true, false, 'Categorías')}
                    {form.appliesTo === 'products' && picker(false, true, 'Productos')}
                  </>
                )}

                {(type === 'free_shipping' || type === 'free_product' || type === 'threshold') &&
                  amount('min_order_amount', 'Desde qué monto del pedido ($)', 'min', type === 'threshold' ? undefined : 'Déjalo vacío si no hay mínimo.')}
              </div>

              <div className={CARD}>
                <fieldset>
                  <legend className={LABEL}>¿Qué días?</legend>
                  <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
                    {WEEK.map(d => (
                      <Check key={d} checked={form.days.includes(d)} onChange={() => set('days', toggle(form.days, d))}>
                        <span className="capitalize">{DAY_NAMES[d]}</span>
                      </Check>
                    ))}
                  </div>
                  <p className={`mt-1.5 ${HINT}`}>Sin marcar ninguno = todos los días.</p>
                </fieldset>
                <div className="grid grid-cols-2 gap-3">
                  <Field id="hours_start" label="Desde las">
                    <input id="hours_start" type="time" value={form.from} onChange={e => set('from', e.target.value)} className="ui-input" />
                  </Field>
                  <Field id="hours_end" label="Hasta las">
                    <input id="hours_end" type="time" value={form.to} onChange={e => set('to', e.target.value)} className="ui-input" />
                  </Field>
                </div>
                <p className={HINT}>
                  {form.from && form.to && form.to < form.from ? 'Termina al día siguiente, después de la medianoche.' : 'Vacío = todo el día. Hora de Colombia.'}
                </p>
              </div>

              <div className={CARD}>
                <Field id="name" label="Nombre (lo ve el cliente en su cuenta)" hint="Si lo dejas vacío, se escribe solo.">
                  <input id="name" type="text" value={form.name} onChange={e => set('name', e.target.value)} className="ui-input" placeholder={summary || 'Ejemplo: Martes de 2x1'} />
                </Field>
                <Check checked={form.active} onChange={() => set('active', !form.active)}>
                  Activa (desmárcala para dejarla en pausa)
                </Check>
              </div>
            </>
          )}

          {tab === 'options' && (
            <>
              <div className={CARD}>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <Field id="start_date" label="Empieza el (hora de Colombia)">
                    <input id="start_date" type="datetime-local" value={form.start} onChange={e => set('start', e.target.value)} className="ui-input" />
                  </Field>
                  <Field id="end_date" label="Termina el (hora de Colombia)">
                    <input id="end_date" type="datetime-local" value={form.end} onChange={e => set('end', e.target.value)} className="ui-input" />
                  </Field>
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {type !== 'free_shipping' && type !== 'free_product' && type !== 'threshold' && amount('min_order_amount', 'Pedido mínimo ($)', 'min')}
                  {amount('max_order_amount', 'Pedido máximo ($)', 'max')}
                  {kind === 'percentage' && !noValue && amount('max_discount_amount', 'Descuento máximo ($)', 'cap')}
                </div>
                <fieldset>
                  <legend className={LABEL}>¿Para qué pedidos?</legend>
                  <div className="mt-2 flex flex-wrap gap-2">
                    <Check checked={form.orderTypes.includes('domicilio')} onChange={() => set('orderTypes', toggle(form.orderTypes, 'domicilio'))}>Domicilio</Check>
                    <Check checked={form.orderTypes.includes('recoger')} onChange={() => set('orderTypes', toggle(form.orderTypes, 'recoger'))}>Recoger en el local</Check>
                  </div>
                  <p className={`mt-1.5 ${HINT}`}>Sin marcar = los dos. Las promociones valen para los pedidos hechos en la página, no en la caja.</p>
                </fieldset>
              </div>
              <div className={CARD}>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <Field id="max_uses" label="Usos en total">
                    <input id="max_uses" type="number" inputMode="numeric" min="0" value={form.maxUses} onChange={e => set('maxUses', e.target.value)} className="ui-input" placeholder="Sin límite" />
                  </Field>
                  <Field id="max_uses_per_customer" label="Usos por cliente (celular)">
                    <input id="max_uses_per_customer" type="number" inputMode="numeric" min="0" value={form.perClient} onChange={e => set('perClient', e.target.value)} className="ui-input" placeholder="Sin límite" />
                  </Field>
                </div>
                <Check checked={form.firstOnly} onChange={() => set('firstOnly', !form.firstOnly)}>Solo en el primer pedido del cliente</Check>
                <Field id="priority" label="Prioridad" hint="Si dos promociones chocan, gana el número más alto.">
                  <input id="priority" type="number" min="0" max="100" value={form.priority} onChange={e => set('priority', parseInt(e.target.value, 10) || 0)} className="ui-input" />
                </Field>
              </div>
            </>
          )}

          {tab === 'visuals' && (
            <div className={CARD}>
              <Field id="banner_text" label="Texto del anuncio">
                <input id="banner_text" type="text" value={visual('banner_text')} onChange={e => setVisual('banner_text', e.target.value)} className="ui-input" placeholder={summary || 'Ejemplo: 2x1 los martes'} />
              </Field>
              <Field id="badge_text" label="Etiqueta corta">
                <input id="badge_text" type="text" value={visual('badge_text')} onChange={e => setVisual('badge_text', e.target.value)} className="ui-input" placeholder="Ejemplo: 2x1, -20 %" />
              </Field>
              <div className="grid grid-cols-2 gap-3">
                {([
                  ['badge_color', 'Letra de la etiqueta', '#FFFFFF'],
                  ['badge_bg_color', 'Fondo de la etiqueta', '#F9A826'],
                  ['banner_text_color', 'Letra del anuncio', '#000000'],
                  ['banner_bg_color', 'Fondo del anuncio', '#FFFFFF'],
                ] as const).map(([key, label, fallback]) => (
                  <Field key={key} id={key} label={label}>
                    <input id={key} type="color" value={visual(key) || fallback} onChange={e => setVisual(key, e.target.value)} className="h-10 w-full rounded-lg border border-slate-200 bg-white" />
                  </Field>
                ))}
              </div>
            </div>
          )}
        </form>

        <div
          className="max-h-28 shrink-0 overflow-y-auto border-t border-dashed border-slate-300 bg-amber-50/70 px-4 py-2 text-sm leading-snug text-black sm:px-6"
          data-testid="promotion-preview"
        >
          <p className={LABEL}>Lo que verá el cliente</p>
          {problem ? (
            <p className="text-slate-600">Falta: {problem}</p>
          ) : (
            <>
              <p className="font-semibold">{row.name}</p>
              {summary !== row.name && <p>{summary}</p>}
              {example && (
                <p>
                  Ejemplo: {example.items}:{' '}
                  {example.gift ? (
                    <>paga {formatCurrencyCOP(example.after)} y recibe {example.gift} de regalo.</>
                  ) : (
                    <>
                      <span className="line-through">{formatCurrencyCOP(example.before)}</span>{' '}
                      <strong>{formatCurrencyCOP(example.after)}</strong>
                    </>
                  )}
                </p>
              )}
            </>
          )}
        </div>

        {error && (
          <div role="alert" className="mx-3 mb-2 rounded-xl border border-red-200 bg-red-50/90 px-4 py-3 text-sm font-medium text-black shadow-sm sm:mx-6">
            {error}
          </div>
        )}

        <div className="flex gap-3 border-t border-slate-200/80 bg-white/90 p-4 sm:justify-end sm:px-6">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex flex-1 items-center justify-center rounded-full border border-slate-300 px-5 py-2.5 text-sm font-semibold text-black transition hover:bg-slate-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-primary sm:flex-none"
            disabled={loading}
          >
            Cancelar
          </button>
          <button
            type="submit"
            form="promotion-form"
            className="inline-flex flex-1 items-center justify-center gap-2 rounded-full border border-brand-primary bg-white px-5 py-2.5 text-sm font-semibold text-black shadow transition hover:bg-brand-primary/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-primary sm:flex-none"
            disabled={loading}
          >
            {loading ? (
              <>
                <div className="h-4 w-4 animate-spin rounded-full border-2 border-black border-t-transparent"></div>
                <span>Guardando...</span>
              </>
            ) : (
              <span>Guardar</span>
            )}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
};

export default PromotionModal;

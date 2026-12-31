import React, { useState, useEffect } from 'react';
import {
  Plus,
  Trash2,
  Edit,
  Eye,
  Clock,
  Tag,
  Percent,
  Package,
  Search,
  ChevronDown,
  ChevronUp,
  RefreshCw
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import type { Promotion, PromotionStatus, PromotionType } from '../types/promotions';
import { fetchPromotions, fetchPromotionCatalog, updatePromotionStatus, deletePromotion } from '../services/promotionsApi';
import PromotionModal from '../components/promotions/PromotionModal';
import PromotionDetailsModal from '../components/promotions/PromotionDetailsModal';
import ConfirmationModal from '../components/ConfirmationModal';
import { formatCurrencyCOP } from '../utils/formatIntegerAmount';
import {
  Catalog,
  TYPE_LABELS,
  TYPE_OPTIONS,
  formFromPromotion,
  formatBogotaDate,
  fromBogotaInput,
  readRow,
  scheduleText,
} from '../components/promotions/promotionForm';

const typeIcons: Record<string, React.ReactNode> = {
  percentage: <Percent size={16} />,
  fixed_amount: <Tag size={16} />,
  promo_code: <Tag size={16} />,
  buy_x_get_y: <Package size={16} />,
  free_product: <Package size={16} />,
  free_shipping: <Package size={16} />,
  combo: <Package size={16} />,
  threshold: <ChevronUp size={16} />,
  happy_hour: <Clock size={16} />
};

const Promotions: React.FC = () => {
  const { role } = useAuth();
  const canEdit = role?.permissions?.['/promotions'] === 'editor';
  const [promotions, setPromotions] = useState<Promotion[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [isDetailsModalOpen, setIsDetailsModalOpen] = useState(false);
  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);
  const [selectedPromotion, setSelectedPromotion] = useState<Promotion | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<PromotionStatus | 'all'>('all');
  const [typeFilter, setTypeFilter] = useState<PromotionType | 'all'>('all');
  const [sortField, setSortField] = useState<'name' | 'priority' | 'period' | 'usage_count'>('priority');
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('desc');

  const loadPromotions = async () => {
    setLoading(true);
    setError(null);
    setLoadFailed(false);
    try {
      const data = await fetchPromotions();
      setPromotions(data);
    } catch (err) {
      setLoadFailed(true);
      setError('No se pudieron cargar las promociones. Revisa la conexión y toca « Actualizar ».');
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  const loadCatalog = async () => {
    setCatalogError(null);
    try {
      setCatalog(await fetchPromotionCatalog());
    } catch (err) {
      setCatalogError('No se pudo cargar la carta.');
      console.error(err);
    }
  };

  useEffect(() => {
    loadPromotions();
    loadCatalog();
  }, []);

  const handleCreatePromotion = () => {
    setSelectedPromotion(null);
    setIsCreateModalOpen(true);
  };

  const handleEditPromotion = (promotion: Promotion) => {
    setSelectedPromotion(promotion);
    setIsEditModalOpen(true);
  };

  const handleViewPromotion = (promotion: Promotion) => {
    setSelectedPromotion(promotion);
    setIsDetailsModalOpen(true);
  };

  const handleDeletePromotion = (promotion: Promotion) => {
    setSelectedPromotion(promotion);
    setIsDeleteModalOpen(true);
  };

  const handleToggleStatus = async (promotion: Promotion) => {
    const newStatus = promotion.status === 'active' ? 'inactive' : 'active';
    if (newStatus === 'active' && !readRow(promotion)) {
      setError(`« ${promotion.name} » está incompleta y el sitio no la podría aplicar. Edítala y guárdala antes de activarla.`);
      return;
    }
    setError(null);
    try {
      const updatedPromotion = await updatePromotionStatus(promotion.id, newStatus);
      setPromotions(promotions.map(p =>
        p.id === promotion.id ? updatedPromotion : p
      ));
    } catch (err) {
      setError('No se pudo cambiar el estado de la promoción.');
      console.error(err);
    }
  };

  const confirmDelete = async () => {
    if (!selectedPromotion) return;
    
    try {
      await deletePromotion(selectedPromotion.id);
      setPromotions(promotions.filter(p => p.id !== selectedPromotion.id));
      setIsDeleteModalOpen(false);
    } catch (err) {
      setIsDeleteModalOpen(false);
      setError('No se pudo eliminar la promoción.');
      console.error(err);
    }
  };

  const handleSort = (field: typeof sortField) => {
    if (sortField === field) {
      setSortDirection(sortDirection === 'asc' ? 'desc' : 'asc');
    } else {
      setSortField(field);
      setSortDirection('desc');
    }
  };

  const filteredPromotions = promotions
    .filter(promotion => {
      const matchesSearch = promotion.name.toLowerCase().includes(searchTerm.toLowerCase());
      const matchesStatus = statusFilter === 'all' || (promotion.status === 'active') === (statusFilter === 'active');
      const matchesType = typeFilter === 'all' || promotion.type === typeFilter;
      return matchesSearch && matchesStatus && matchesType;
    })
    .sort((a, b) => {
      let comparison = 0;
      
      switch (sortField) {
        case 'name':
          comparison = a.name.localeCompare(b.name);
          break;
        case 'priority':
          comparison = a.priority - b.priority;
          break;
        case 'period': {
          const getStart = (p: Promotion) => new Date(p.conditions.start_date ?? p.created_at).getTime();
          comparison = getStart(a) - getStart(b);
          break;
        }
        case 'usage_count':
          comparison = a.usage_count - b.usage_count;
          break;
      }
      
      return sortDirection === 'asc' ? comparison : -comparison;
    });

  const renderSortIcon = (field: typeof sortField) => {
    if (sortField !== field) return null;
    return sortDirection === 'asc' ? <ChevronUp size={16} /> : <ChevronDown size={16} />;
  };

  const formatPeriod = (promotion: Promotion) => {
    const { start, end } = formFromPromotion(promotion);
    if (!start && !end) return 'Sin fechas de inicio ni fin';
    const from = start ? formatBogotaDate(fromBogotaInput(start)) : 'Desde ya';
    const to = end ? formatBogotaDate(fromBogotaInput(end, true)) : 'sin fin';
    return `${from} → ${to}`;
  };

  const isOver = (promotion: Promotion) => {
    const sheet = readRow(promotion);
    return sheet?.fin != null && sheet.fin * 1000 < Date.now();
  };

  return (
    <div className="promotions-page space-y-6">
      <div className="mt-6 ui-card p-4 flex flex-col xl:flex-row justify-between items-center gap-4">
        <div className="flex flex-col md:flex-row md:flex-wrap xl:flex-nowrap gap-4 w-full">
          <div className="relative flex-grow md:min-w-[12rem] md:max-w-md">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" size={20} />
            <input
              type="text"
              placeholder="Buscar una promoción..."
              className="ui-input"
              style={{ paddingLeft: '2.5rem' }}
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
          </div>
          <select
            className="ui-select md:w-48"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as PromotionStatus | 'all')}
          >
            <option value="all">Todos los estados</option>
            <option value="active">Activas</option>
            <option value="inactive">En pausa</option>
          </select>
          <select
            className="ui-select md:w-52"
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value as PromotionType | 'all')}
          >
            <option value="all">Todos los tipos</option>
            {TYPE_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </div>
        <div className="flex gap-2 w-full xl:w-auto">
          <button onClick={loadPromotions} className="flex-1 xl:flex-initial ui-btn-secondary">
            <RefreshCw size={18} />
            <span className="hidden sm:inline">Actualizar</span>
            <span className="sr-only sm:hidden">Actualizar</span>
          </button>
          {canEdit && (
            <button onClick={handleCreatePromotion} className="flex-1 xl:flex-initial ui-btn-primary">
              <Plus size={20} />
              Nueva promoción
            </button>
          )}
        </div>
      </div>

      {error && (
        <div role="alert" className="bg-red-100 border border-red-400 text-red-700 px-4 py-3 rounded mb-4">
          {error}
        </div>
      )}

      <div className="bg-white rounded-xl shadow-md p-4 sm:p-6 mb-6">
        <div className="responsive-table promotions-table-wrapper">
          <table className="w-full text-sm sm:text-base promotions-table">
            <thead className="hidden md:table-header-group">
              <tr className="bg-gray-50 border-b">
                <th className="px-3 xl:px-4 py-3 text-left text-xs uppercase tracking-wide text-gray-500">
                  <button 
                    className="flex items-center gap-1 font-semibold text-gray-700"
                    onClick={() => handleSort('name')}
                  >
                    Nombre {renderSortIcon('name')}
                  </button>
                </th>
                <th className="px-3 xl:px-4 py-3 text-left text-xs uppercase tracking-wide text-gray-500">Tipo</th>
                <th className="px-3 xl:px-4 py-3 text-left text-xs uppercase tracking-wide text-gray-500">Mínimo de compra</th>
                <th className="px-3 xl:px-4 py-3 text-left text-xs uppercase tracking-wide text-gray-500">
                  <button
                    className="flex items-center gap-1 font-semibold text-gray-700"
                    onClick={() => handleSort('period')}
                  >
                    Cuándo {renderSortIcon('period')}
                  </button>
                </th>
                <th className="px-3 xl:px-4 py-3 text-left text-xs uppercase tracking-wide text-gray-500">
                  <button
                    className="flex items-center gap-1 font-semibold text-gray-700"
                    onClick={() => handleSort('usage_count')}
                  >
                    Usos {renderSortIcon('usage_count')}
                  </button>
                </th>
                <th className="px-3 xl:px-4 py-3 text-right text-xs uppercase tracking-wide text-gray-500">Acciones</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center">
                    <div className="flex justify-center items-center">
                      <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-brand-primary"></div>
                      <span className="ml-2">Cargando...</span>
                    </div>
                  </td>
                </tr>
              ) : loadFailed ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-gray-500">
                    No hay datos para mostrar.{' '}
                    <button type="button" className="font-semibold underline" onClick={loadPromotions}>Reintentar</button>
                  </td>
                </tr>
              ) : filteredPromotions.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-gray-500">
                    {promotions.length === 0
                      ? canEdit ? 'Todavía no hay promociones. Toca « Nueva promoción » para crear la primera.' : 'Todavía no hay promociones.'
                      : 'Ninguna promoción coincide con la búsqueda.'}
                  </td>
                </tr>
              ) : (
                filteredPromotions.map((promotion, index) => (
                  <tr
                    key={promotion.id}
                    className={`block md:table-row border border-gray-200 md:border-x-0 md:border-t-0 rounded-lg md:rounded-none mb-3 md:mb-0 p-3 md:p-0 transition-colors ${index % 2 === 1 ? 'bg-slate-50/60 md:bg-slate-50/40' : 'bg-white'} hover:bg-gray-50 md:hover:bg-gray-50/80`}
                  >
                    <td className="px-0 md:px-3 xl:px-4 py-2 md:py-4 align-top">
                      <div className="md:hidden text-xs uppercase tracking-wide text-gray-500 mb-1">Nombre</div>
                      <div className="font-semibold text-gray-900">{promotion.name}</div>
                      {promotion.type === 'promo_code' && formFromPromotion(promotion).code && (
                        <div className="text-sm text-gray-500 mt-1">
                          Código: <span className="font-mono bg-gray-100 px-1 rounded">{formFromPromotion(promotion).code}</span>
                        </div>
                      )}
                      {!readRow(promotion) && (
                        <div className="text-sm text-red-600 mt-1">Incompleta: el sitio no la aplica.</div>
                      )}
                    </td>
                    <td className="px-0 md:px-3 xl:px-4 py-2 md:py-4 align-top">
                      <div className="md:hidden text-xs uppercase tracking-wide text-gray-500 mb-1">Tipo</div>
                      <div className="flex items-center gap-1.5 [&>svg]:shrink-0">
                        {typeIcons[promotion.type]}
                        <span>{TYPE_LABELS[promotion.type] ?? promotion.type}</span>
                      </div>
                    </td>
                    <td className="px-0 md:px-3 xl:px-4 py-2 md:py-4 align-top">
                      <div className="md:hidden text-xs uppercase tracking-wide text-gray-500 mb-1">Mínimo de compra</div>
                      <span className="font-medium text-gray-800">
                        {Number(formFromPromotion(promotion).min) > 0
                          ? formatCurrencyCOP(Number(formFromPromotion(promotion).min))
                          : 'Sin mínimo'}
                      </span>
                    </td>
                    <td className="px-0 md:px-3 xl:px-4 py-2 md:py-4 align-top">
                      <div className="md:hidden text-xs uppercase tracking-wide text-gray-500 mb-1">Cuándo</div>
                      <div className="text-sm text-gray-700 md:min-w-[8.5rem]">
                        <div className="font-medium">{scheduleText(promotion) || 'Todos los días'}</div>
                        <div className="text-xs text-gray-500">{formatPeriod(promotion)}</div>
                        {isOver(promotion) && <div className="text-xs font-semibold text-red-600">Ya terminó</div>}
                      </div>
                    </td>
                    <td className="px-0 md:px-3 xl:px-4 py-2 md:py-4 align-top">
                      <div className="md:hidden text-xs uppercase tracking-wide text-gray-500 mb-1">Usos</div>
                      <span className="font-medium">{promotion.usage_count}</span>
                    </td>
                    <td className="px-0 md:px-3 xl:px-4 pt-3 pb-1 md:py-4 text-left md:text-right align-top">
                      <div className="md:hidden text-xs uppercase tracking-wide text-gray-500 mb-2">Acciones</div>
                      <div className="flex justify-start gap-2.5 md:ml-auto md:min-w-[7.75rem] md:max-w-[9rem] md:flex-wrap md:justify-end md:gap-x-0.5 md:gap-y-1 xl:max-w-none xl:flex-nowrap xl:gap-3">
                        <button
                          onClick={() => handleToggleStatus(promotion)}
                          disabled={!canEdit}
                          className={`disabled:cursor-not-allowed disabled:opacity-60 h-10 min-w-[76px] px-3.5 rounded-full border text-sm font-semibold tracking-wide transition-colors md:h-11 md:min-w-[92px] md:px-4 lg:h-12 lg:min-w-[104px] lg:px-5 lg:text-base ${promotion.status === 'active' ? 'bg-emerald-100 text-emerald-700 border-emerald-300 hover:bg-emerald-200' : 'bg-slate-100 text-slate-700 border-slate-300 hover:bg-slate-200'}`}
                          title={promotion.status === 'active' ? 'Poner en pausa' : 'Activar'}
                        >
                          {promotion.status === 'active' ? 'Activa' : 'En pausa'}
                        </button>
                        <button
                          onClick={() => handleViewPromotion(promotion)}
                          className="inline-flex h-10 w-10 items-center justify-center rounded-md border border-transparent transition-colors hover:bg-gray-100 hover:border-gray-200 xl:h-12 xl:w-12"
                          title="Ver detalles"
                        >
                          <Eye className="h-5 w-5 xl:h-7 xl:w-7" />
                        </button>
                        {canEdit && (<>
                        <button
                          onClick={() => handleEditPromotion(promotion)}
                          className="inline-flex h-10 w-10 items-center justify-center rounded-md border border-transparent transition-colors hover:bg-gray-100 hover:border-gray-200 xl:h-12 xl:w-12"
                          title="Editar"
                        >
                          <Edit className="h-5 w-5 xl:h-7 xl:w-7" />
                        </button>
                        <button
                          onClick={() => handleDeletePromotion(promotion)}
                          className="inline-flex h-10 w-10 items-center justify-center rounded-md border border-transparent text-red-500 transition-colors hover:bg-red-50 hover:border-red-100 xl:h-12 xl:w-12"
                          title="Eliminar"
                        >
                          <Trash2 className="h-5 w-5 xl:h-7 xl:w-7" />
                        </button>
                        </>)}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modals */}
      {isCreateModalOpen && canEdit && (
        <PromotionModal
          isOpen={isCreateModalOpen}
          others={promotions}
          catalog={catalog}
          catalogError={catalogError}
          onRetryCatalog={loadCatalog}
          onClose={() => setIsCreateModalOpen(false)}
          onSave={() => {
            setIsCreateModalOpen(false);
            loadPromotions();
          }}
        />
      )}

      {isEditModalOpen && canEdit && selectedPromotion && (
        <PromotionModal
          isOpen={isEditModalOpen}
          others={promotions}
          catalog={catalog}
          catalogError={catalogError}
          onRetryCatalog={loadCatalog}
          onClose={() => setIsEditModalOpen(false)}
          onSave={() => {
            setIsEditModalOpen(false);
            loadPromotions();
          }}
          promotion={selectedPromotion}
        />
      )}

      {isDetailsModalOpen && selectedPromotion && (
        <PromotionDetailsModal
          isOpen={isDetailsModalOpen}
          catalog={catalog}
          onClose={() => setIsDetailsModalOpen(false)}
          promotion={selectedPromotion}
        />
      )}

      {isDeleteModalOpen && canEdit && selectedPromotion && (
        <ConfirmationModal
          isOpen={isDeleteModalOpen}
          onClose={() => setIsDeleteModalOpen(false)}
          onConfirm={confirmDelete}
          title="Eliminar promoción"
          message={`¿Seguro que quieres eliminar la promoción "${selectedPromotion.name}"? Esta acción es irreversible.`}
          confirmLabel="Eliminar"
          cancelLabel="Cancelar"
          confirmButtonClass="bg-red-600 hover:bg-red-700"
        />
      )}
    </div>
  );
};

export default Promotions;

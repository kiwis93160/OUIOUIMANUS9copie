import React, { useEffect, useState, useCallback, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Armchair,
  DollarSign,
  Utensils,
  HandPlatter,
  Hourglass,
  MoreVertical,
  Pencil,
  Trash2,
  Plus,
} from 'lucide-react';
import { api } from '../services/api';
import { Table } from '../types';
import OrderTimer from '../components/OrderTimer';
import TableModal, { TableFormValues } from '../components/TableModal';
import { useAuth } from '../contexts/AuthContext';
import Modal from '../components/Modal';
import { formatTableName } from '../utils/tableName';
import { resumirSala, textoClientes } from '../utils/sala';

type StatusDescriptor = { text: string; statusClass: string; Icon: React.ComponentType<{ size?: number }> };

const STATUS_DESCRIPTORS: Record<Table['statut'], StatusDescriptor> = {
  libre: { text: 'Libre', statusClass: 'status--free', Icon: Armchair },
  sin_pedir: { text: 'Sin pedir', statusClass: 'status--waiting', Icon: Hourglass },
  en_cuisine: { text: 'En cocina', statusClass: 'status--preparing', Icon: Utensils },
  para_entregar: { text: 'Para entregar', statusClass: 'status--ready', Icon: HandPlatter },
  para_pagar: { text: 'Para pagar', statusClass: 'status--payment', Icon: DollarSign },
};

const getTableStatus = (table: Table): StatusDescriptor => {
  switch (table.statut) {
    case 'libre':
      return STATUS_DESCRIPTORS.libre;
    case 'sin_pedir':
      return STATUS_DESCRIPTORS.sin_pedir;
    case 'en_cuisine':
      return STATUS_DESCRIPTORS.en_cuisine;
    case 'para_entregar':
      return STATUS_DESCRIPTORS.para_entregar;
    case 'para_pagar':
      return STATUS_DESCRIPTORS.para_pagar;
    default:
      if (table.estado_cocina === 'servido' || table.estado_cocina === 'entregada') {
        return STATUS_DESCRIPTORS.para_pagar;
      }

      if (table.estado_cocina === 'listo') {
        return STATUS_DESCRIPTORS.para_entregar;
      }

      if (table.commandeId) {
        return STATUS_DESCRIPTORS.en_cuisine;
      }

      return STATUS_DESCRIPTORS.libre;
  }
};

const TableCard: React.FC<{
  table: Table;
  onServe: (orderId: string) => void;
  canEdit: boolean;
  onEdit?: (table: Table) => void;
  onDelete?: (table: Table) => Promise<void> | void;
  isDeleting?: boolean;
  onSeatGuests?: (table: Table) => void;
  onRelease: (table: Table) => void;
  isReleasing?: boolean;
}> = ({ table, onServe, canEdit, onEdit, onDelete, isDeleting, onSeatGuests, onRelease, isReleasing }) => {
  const navigate = useNavigate();
  const { text, statusClass, Icon } = getTableStatus(table);
  // En solo lectura las tarjetas solo informan.
  const isClickable = canEdit;
  // Sin su mesa, un pedido abierto ya no se puede cobrar desde la sala.
  const isOccupied = table.statut !== 'libre';
  const timerStart = table.statut === 'sin_pedir' ? table.date_creation : table.date_envoi_cuisine;
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const handleCardClick = () => {
    if (!isClickable) {
      return;
    }

    if (canEdit && table.statut === 'libre' && onSeatGuests) {
      onSeatGuests(table);
      return;
    }

    if (table.commandeId) {
      navigate(`/commande/${table.id}`);
    } else if (canEdit && onEdit) {
      onEdit(table);
    }
  };

  const handleCardKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    // Enter sobre un botón de la tarjeta no abre además la mesa.
    if (event.target !== event.currentTarget) return;
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      handleCardClick();
    }
  };

  const handleServeClick = (event: React.MouseEvent<HTMLButtonElement>) => {
    event.stopPropagation();
    if (canEdit && table.commandeId) {
      onServe(table.commandeId);
    }
  };

  const handleReleaseClick = (event: React.MouseEvent<HTMLButtonElement>) => {
    event.stopPropagation();
    onRelease(table);
  };

  const handleMenuToggle = (event: React.MouseEvent<HTMLButtonElement>) => {
    event.stopPropagation();
    setIsMenuOpen(prev => !prev);
  };

  useEffect(() => {
    if (!isMenuOpen) {
      return;
    }

    const handleClickOutside = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setIsMenuOpen(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [isMenuOpen]);

  const handleEditClick = (event: React.MouseEvent<HTMLButtonElement>) => {
    event.stopPropagation();
    setIsMenuOpen(false);
    onEdit?.(table);
  };

  const handleDeleteClick = async (event: React.MouseEvent<HTMLButtonElement>) => {
    event.stopPropagation();
    setIsMenuOpen(false);
    if (!onDelete) {
      return;
    }

    try {
      await onDelete(table);
    } catch (error) {
      console.error('Failed to delete table from card:', error);
    }
  };

  const displayName = formatTableName(table.nom);

  return (
    <div
      onClick={handleCardClick}
      onKeyDown={handleCardKeyDown}
      className={`ui-card status-card ${statusClass} relative h-full ${isClickable ? '' : 'cursor-default'}`}
      role={isClickable ? 'button' : undefined}
      tabIndex={isClickable ? 0 : undefined}
    >
      {table.statut === 'para_entregar' && table.readyOrdersCount && table.readyOrdersCount > 0 && (
        <div className="absolute left-3 top-3 z-10">
          <span className="table-notification-badge">
            {table.readyOrdersCount}
          </span>
        </div>
      )}
      {canEdit && (
        <div className="absolute right-3 top-3" ref={menuRef}>
          <button
            type="button"
            onClick={handleMenuToggle}
            className="flex h-9 w-9 items-center justify-center rounded-full text-gray-500 transition hover:bg-gray-100 hover:text-gray-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-500 disabled:cursor-not-allowed disabled:opacity-60"
            aria-haspopup="menu"
            aria-expanded={isMenuOpen}
            aria-label="Opciones de la mesa"
            disabled={isDeleting}
          >
            <MoreVertical size={18} />
          </button>
          {isMenuOpen && (
            <div className="absolute right-0 mt-2 w-44 rounded-md border border-gray-200 bg-white py-1 text-sm shadow-lg">
              <button
                type="button"
                onClick={handleEditClick}
                className="flex w-full items-center gap-2 px-3 py-2 text-left text-gray-700 transition hover:bg-gray-100"
              >
                <Pencil size={16} />
                Editar
              </button>
              <button
                type="button"
                onClick={handleDeleteClick}
                className="flex w-full items-center gap-2 px-3 py-2 text-left text-red-600 transition hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-60"
                disabled={isDeleting || isOccupied}
              >
                <Trash2 size={16} />
                {isDeleting ? 'Eliminando…' : isOccupied ? 'Eliminar (mesa ocupada)' : 'Eliminar'}
              </button>
            </div>
          )}
        </div>
      )}

      <div className="status-card__header">
        <h3 className="status-card__title">{displayName}</h3>
        {timerStart && table.statut !== 'libre' && (
          <div className="status-card__timer">
            <OrderTimer startTime={timerStart} className="w-full justify-center" />
          </div>
        )}
      </div>

      <div className="status-card__body">
        <Icon size={56} className="status-card__icon" />
        <p className="status-card__state">{text}</p>
        {table.statut !== 'libre' && table.couverts ? (
          <p className="status-card__meta">{textoClientes(table.couverts)}</p>
        ) : null}
      </div>

      {canEdit && table.statut === 'sin_pedir' && (
        <div className="status-card__footer">
          <button
            type="button"
            onClick={handleReleaseClick}
            disabled={isReleasing}
            className="ui-btn ui-btn-accent status-card__cta"
          >
            {isReleasing ? 'Liberando…' : 'Liberar mesa'}
          </button>
        </div>
      )}

      {canEdit && (table.estado_cocina === 'listo' || table.statut === 'para_entregar') && (
        <div className="status-card__footer">
          <button type="button" onClick={handleServeClick} className="ui-btn ui-btn-accent status-card__cta">
            Entregada
          </button>
        </div>
      )}
    </div>
  );
};

const Ventes: React.FC = () => {
  const { role } = useAuth();
  const canEditTables = role?.permissions?.['/ventes'] === 'editor';
  const navigate = useNavigate();

  const [tables, setTables] = useState<Table[]>([]);
  const [loading, setLoading] = useState(true);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [modalMode, setModalMode] = useState<'create' | 'edit'>('create');
  const [selectedTable, setSelectedTable] = useState<Table | null>(null);
  const [deletingTableId, setDeletingTableId] = useState<string | null>(null);
  const [isSeatGuestsModalOpen, setSeatGuestsModalOpen] = useState(false);
  const [seatGuestsTable, setSeatGuestsTable] = useState<Table | null>(null);
  const [seatGuestsValue, setSeatGuestsValue] = useState<number | null>(null);
  const [seatGuestsError, setSeatGuestsError] = useState<string | null>(null);
  const [isSeatingGuests, setIsSeatingGuests] = useState(false);
  const [releasingTableId, setReleasingTableId] = useState<string | null>(null);
  const fetchIdRef = useRef(0);

  const fetchTables = useCallback(async () => {
    const fetchId = ++fetchIdRef.current;
    try {
      const data = await api.getTables();
      if (fetchId === fetchIdRef.current) {
        setTables(data);
        setFetchError(null);
      }
      return data;
    } catch (error) {
      console.error('Failed to fetch tables', error);
      if (fetchId === fetchIdRef.current) {
        setFetchError('No se pudo cargar el plano del salón. Inténtalo de nuevo.');
      }
      return undefined;
    } finally {
      if (fetchId === fetchIdRef.current) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    setLoading(true);
    fetchTables();
    const interval = setInterval(fetchTables, 10000);
    const unsubscribe = api.notifications.subscribe('orders_updated', fetchTables);
    return () => {
      clearInterval(interval);
      unsubscribe();
    };
  }, [fetchTables]);

  useEffect(() => {
    if (canEditTables) void api.resumePendingStock();
  }, [canEditTables]);

  const handleModalClose = useCallback(() => {
    setIsModalOpen(false);
    setSelectedTable(null);
  }, []);

  const openCreateModal = useCallback(() => {
    setModalMode('create');
    setSelectedTable(null);
    setActionError(null);
    setActionSuccess(null);
    setIsModalOpen(true);
  }, []);

  const handleEditTable = useCallback((table: Table) => {
    setModalMode('edit');
    setSelectedTable(table);
    setActionError(null);
    setActionSuccess(null);
    setIsModalOpen(true);
  }, []);

  const handleSeatGuests = useCallback(
    (table: Table) => {
      setSeatGuestsTable(table);
      const initialValue = table.couverts ?? null;
      setSeatGuestsValue(
        typeof initialValue === 'number' && initialValue >= 1 && initialValue <= 10
          ? initialValue
          : null,
      );
      setSeatGuestsError(null);
      setActionError(null);
      setActionSuccess(null);
      setSeatGuestsModalOpen(true);
    },
    [setActionError, setActionSuccess],
  );

  const handleSeatGuestsClose = useCallback(() => {
    if (isSeatingGuests) {
      return;
    }

    setSeatGuestsModalOpen(false);
    setSeatGuestsTable(null);
    setSeatGuestsValue(null);
    setSeatGuestsError(null);
  }, [isSeatingGuests]);

  const handleSeatGuestsSubmit = useCallback(
    async (couverts: number) => {
      if (!canEditTables || !seatGuestsTable) {
        return;
      }

      if (!Number.isInteger(couverts) || couverts <= 0) {
        setSeatGuestsError('Elige un número de cubiertos válido.');
        return;
      }

      setIsSeatingGuests(true);
      setSeatGuestsError(null);
      setActionError(null);

      try {
        await api.createOrGetOrderByTableId(seatGuestsTable.id, { couverts });
        setSeatGuestsModalOpen(false);
        setSeatGuestsTable(null);
        setSeatGuestsValue(null);
        await fetchTables();
        navigate(`/commande/${seatGuestsTable.id}`);
      } catch (error) {
        console.error('Failed to open table with couverts:', error);
        setActionError('No se pudo abrir la mesa. Inténtalo de nuevo.');
      } finally {
        setIsSeatingGuests(false);
      }
    },
    [canEditTables, fetchTables, navigate, seatGuestsTable],
  );

  const handleSeatGuestsSelect = useCallback(
    (count: number) => {
      if (isSeatingGuests) {
        return;
      }

      setSeatGuestsValue(count);
      setSeatGuestsError(null);
      void handleSeatGuestsSubmit(count);
    },
    [handleSeatGuestsSubmit, isSeatingGuests],
  );

  const handleModalSubmit = useCallback(
    async (values: TableFormValues) => {
      setActionError(null);
      setActionSuccess(null);

      try {
        let successMessage = '';
        if (modalMode === 'create') {
          await api.createTable(values);
          successMessage = 'Mesa creada.';
        } else {
          if (!selectedTable) {
            const message = 'No se seleccionó ninguna mesa para actualizar.';
            setActionError(message);
            throw new Error(message);
          }
          await api.updateTable(selectedTable.id, values);
          successMessage = 'Mesa actualizada.';
        }

        await fetchTables();
        handleModalClose();
        setActionSuccess(successMessage);
      } catch (error) {
        console.error('Failed to save table:', error);
        const message =
          modalMode === 'create'
            ? 'No se pudo crear la mesa. Inténtalo de nuevo.'
            : 'No se pudo actualizar la mesa. Inténtalo de nuevo.';
        setActionError(message);
        throw new Error(message);
      }
    },
    [fetchTables, handleModalClose, modalMode, selectedTable],
  );

  const handleDeleteTable = useCallback(
    async (table: Table) => {
      if (!confirm('¿Eliminar esta mesa? No se puede deshacer.')) {
        return;
      }

      setActionError(null);
      setActionSuccess(null);
      setDeletingTableId(table.id);

      try {
        await api.deleteTable(table.id);
        await fetchTables();
        setActionSuccess('Mesa eliminada.');
      } catch (error) {
        console.error('Failed to delete table:', error);
        setActionError(
          error instanceof Error && error.message.includes('sin cobrar')
            ? 'La mesa se acaba de ocupar y tiene platos sin cobrar. No se eliminó.'
            : 'No se pudo eliminar la mesa. Inténtalo de nuevo.',
        );
      } finally {
        setDeletingTableId(null);
      }
    },
    [fetchTables],
  );

  const handleServeOrder = useCallback(
    async (orderId: string) => {
      if (!canEditTables) return;
      setActionError(null);
      setActionSuccess(null);
      
      // Trouver la table concernée
      const affectedTable = tables.find(t => t.commandeId === orderId);
      if (!affectedTable) return;
      
      // Mise à jour optimiste : mettre à jour uniquement la table concernée
      setTables(prevTables => 
        prevTables.map(table => 
          table.id === affectedTable.id
            ? { ...table, statut: 'para_pagar', estado_cocina: 'servido' }
            : table
        )
      );
      
      try {
        await api.markOrderAsServed(orderId);
        // Rafraîchir pour synchroniser avec le serveur
        await fetchTables();
      } catch (error) {
        console.error('Failed to mark order as served:', error);
        setActionError('No se pudo marcar el pedido como entregado. Inténtalo de nuevo.');
        // Rollback en cas d'erreur
        await fetchTables();
      }
    },
    [canEditTables, fetchTables, tables],
  );

  const handleReleaseTable = useCallback(
    async (table: Table) => {
      if (!canEditTables || !table.commandeId) return;
      setActionError(null);
      setActionSuccess(null);
      setReleasingTableId(table.id);

      try {
        // Sin platos conocidos no se quita ninguno: si el pedido tiene platos, la mesa sigue ocupada.
        await api.cancelUnsentTableOrder(table.commandeId, { knownItemIds: [] });
        const data = await fetchTables();
        if (data?.find(current => current.id === table.id)?.commandeId === table.commandeId) {
          setActionError('Esta mesa tiene platos sin enviar. Ábrela para revisarlos.');
        }
      } catch (error) {
        console.error('Failed to release table:', error);
        setActionError('No se pudo liberar la mesa. Inténtalo de nuevo.');
      } finally {
        setReleasingTableId(null);
      }
    },
    [canEditTables, fetchTables],
  );

  if (loading) {
    return <p className="section-text section-text--muted">Cargando el plano del salón...</p>;
  }

  const modalInitialValues =
    modalMode === 'edit' && selectedTable
      ? {
          nom: selectedTable.nom,
          capacite: selectedTable.capacite,
          couverts: selectedTable.couverts,
        }
      : undefined;

  const showCouvertsField = modalMode === 'edit' && Boolean(selectedTable?.commandeId);

  const resumen = resumirSala(tables);
  const cifras: Array<[string, string | number]> = [
    ['Mesas ocupadas', `${resumen.ocupadas} de ${resumen.total}`],
    ['Clientes', resumen.clientes],
    ['Sin pedir', resumen.sinPedir],
    ['En cocina', resumen.enCocina],
    ['Para entregar', resumen.paraEntregar],
    ['Para pagar', resumen.paraPagar],
  ];

  return (
    <div>
      <div className="flex flex-col gap-4">
        {!canEditTables && (
          <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm font-medium text-amber-800">
            Solo lectura: aquí solo se miran las mesas.
          </p>
        )}

        {canEditTables && (
          <div className="flex justify-end">
            <button type="button" onClick={openCreateModal} className="ui-btn ui-btn-primary flex items-center gap-2">
              <Plus size={18} />
              Agregar una mesa
            </button>
          </div>
        )}

        {tables.length > 0 && (
          <dl className="flex flex-wrap gap-x-5 gap-y-1 rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm text-gray-700">
            {cifras.map(([nombre, valor]) => (
              <div key={nombre} className="flex gap-1.5">
                <dt>{nombre}</dt>
                <dd className="font-bold text-gray-900">{valor}</dd>
              </div>
            ))}
          </dl>
        )}

        {fetchError && (
          <div className="rounded-md border border-amber-200 bg-amber-50 p-4 text-sm text-amber-700">{fetchError}</div>
        )}

        {actionError && (
          <div className="rounded-md border border-red-200 bg-red-50 p-4 text-sm text-red-700">{actionError}</div>
        )}

        {actionSuccess && (
          <div className="rounded-md border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-700">{actionSuccess}</div>
        )}
      </div>

      <div className="mt-6 status-grid">
        {tables.map(table => (
          <TableCard
            key={table.id}
            table={table}
            onServe={handleServeOrder}
            canEdit={Boolean(canEditTables)}
            onEdit={handleEditTable}
            onDelete={handleDeleteTable}
            isDeleting={deletingTableId === table.id}
            onSeatGuests={handleSeatGuests}
            onRelease={handleReleaseTable}
            isReleasing={releasingTableId === table.id}
          />
        ))}
      </div>

      <Modal
        isOpen={isSeatGuestsModalOpen}
        onClose={handleSeatGuestsClose}
        title="Cubiertos"
        size="sm"
      >
        <div className="space-y-5 text-left">
          <div className="grid grid-cols-5 gap-3">
            {Array.from({ length: 10 }, (_, index) => {
              const count = index + 1;
              const isSelected = seatGuestsValue === count;

              return (
                <button
                  key={count}
                  type="button"
                  onClick={() => handleSeatGuestsSelect(count)}
                  disabled={isSeatingGuests}
                  className={`flex h-12 w-12 items-center justify-center rounded-md border text-lg font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-500 ${
                    isSelected
                      ? 'border-primary-500 bg-primary-50 text-primary-600'
                      : 'border-gray-300 bg-white text-gray-900 hover:border-primary-400 hover:text-primary-600'
                  } ${isSeatingGuests ? 'cursor-not-allowed opacity-50' : ''}`}
                  aria-pressed={isSelected}
                >
                  {count}
                </button>
              );
            })}
          </div>
          {seatGuestsError && <p className="text-sm text-red-600">{seatGuestsError}</p>}
          <div className="flex justify-end">
            <button
              type="button"
              onClick={handleSeatGuestsClose}
              className="ui-btn ui-btn-secondary"
              disabled={isSeatingGuests}
            >
              Cancelar
            </button>
          </div>
        </div>
      </Modal>

      <TableModal
        isOpen={isModalOpen}
        onClose={handleModalClose}
        mode={modalMode}
        initialValues={modalInitialValues}
        onSubmit={handleModalSubmit}
        showCouvertsField={showCouvertsField}
      />
    </div>
  );
};

export default Ventes;

import React, { useEffect, useRef, useState } from 'react';
import { Order } from '../types';
import Modal from './Modal';
import { Upload } from 'lucide-react';
import { formatCurrencyCOP } from '../utils/formatIntegerAmount';
import { numeroPedido } from '../utils/numeroPedido';

interface PaymentModalProps {
  isOpen: boolean;
  onClose: () => void;
  order: Order;
  /** Si falla, debe lanzar el error: la ventana queda abierta y lo muestra. */
  onFinalize: (paymentMethod: Order['payment_method'], receiptFile?: File | null) => Promise<void>;
}

const PaymentModal: React.FC<PaymentModalProps> = ({ isOpen, onClose, order, onFinalize }) => {
  const [paymentMethod, setPaymentMethod] = useState<Order['payment_method']>('efectivo');
  const [receiptFile, setReceiptFile] = useState<File | null>(null);
  const [receiptError, setReceiptError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [submitError, setSubmitError] = useState<string | null>(null);
  // Un segundo toque puede llegar antes de que el botón se desactive.
  const submittingRef = useRef(false);
  const [openingTotal, setOpeningTotal] = useState(order.total);

  useEffect(() => {
    if (!isOpen) return;
    setSubmitError(null);
    setOpeningTotal(order.total);
    // Solo al abrir: después, un total distinto quiere decir que otra tableta cambió la cuenta.
  }, [isOpen]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!paymentMethod || submittingRef.current) return;
    submittingRef.current = true;
    setIsSubmitting(true);
    setSubmitError(null);
    try {
      await onFinalize(paymentMethod, receiptFile);
      onClose();
    } catch (error) {
      setSubmitError(error instanceof Error && error.message ? error.message : 'No se pudo cobrar. Inténtalo de nuevo.');
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  const handleClose = () => {
    if (!submittingRef.current) onClose();
  };

  return (
    <Modal isOpen={isOpen} onClose={handleClose} title={`Finalizar el pedido ${numeroPedido(order)}`}>
      <form onSubmit={handleSubmit} className="space-y-6">
        <div className="text-center">
          <p className="text-gray-600">Total a pagar</p>
          <p className="text-4xl font-extrabold text-gray-900">{formatCurrencyCOP(order.total)}</p>
        </div>

        <div>
          <label className="block text-sm font-medium text-gray-700">Método de pago</label>
          <select
            value={paymentMethod}
            onChange={e => setPaymentMethod(e.target.value as Order['payment_method'])}
            className="mt-1 ui-select"
          >
            <option value="efectivo">Efectivo</option>
            <option value="transferencia">Transferencia</option>
            <option value="tarjeta">Tarjeta</option>
          </select>
        </div>

        {paymentMethod === 'transferencia' && (
          <div>
            <label className="block text-sm font-medium text-gray-700">Comprobante (opcional)</label>
            <label htmlFor="payment-receipt" className="mt-1 flex w-full cursor-pointer items-center gap-2 rounded-lg border border-gray-300 bg-white p-2 text-gray-500 shadow-sm hover:bg-gray-50">
              <Upload size={18} />
              <span>{receiptFile ? receiptFile.name : 'Selecciona un archivo...'}</span>
            </label>
            <input
              id="payment-receipt"
              type="file"
              accept="image/*"
              onChange={e => {
                const file = e.target.files ? e.target.files[0] : null;
                if (file && !file.type.startsWith('image/')) {
                  setReceiptFile(null);
                  setReceiptError('Solo se permiten imágenes como comprobante.');
                  e.target.value = '';
                  return;
                }
                setReceiptError(null);
                setReceiptFile(file);
              }}
              className="hidden"
            />
            {receiptError && <p className="mt-2 text-sm text-red-600">{receiptError}</p>}
          </div>
        )}

        {!submitError && !isSubmitting && order.total !== openingTotal && (
          <p role="status" className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm font-medium text-amber-800">
            La cuenta cambió: ahora son {formatCurrencyCOP(order.total)}.
          </p>
        )}

        {submitError && (
          <p role="alert" className="whitespace-pre-line rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm font-medium text-red-700">
            {submitError}
          </p>
        )}

        <div className="pt-4 flex flex-col sm:flex-row gap-3">
          <button type="button" onClick={handleClose} disabled={isSubmitting} className="w-full ui-btn-secondary py-3 disabled:opacity-60">
            Cancelar
          </button>
          <button type="submit" disabled={isSubmitting} className="w-full ui-btn-success py-3 disabled:opacity-60">
            {isSubmitting ? 'Finalizando...' : 'Confirmar pago'}
          </button>
        </div>
      </form>
    </Modal>
  );
};

export default PaymentModal;

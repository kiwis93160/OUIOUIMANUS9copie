import React, { useCallback, useEffect, useState } from 'react';
import { Navigate } from 'react-router-dom';
import { Delete } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import NoAccess from '../components/NoAccess';
import { getHomeRedirectPath } from '../utils/navigation';
import { ErrorAcceso } from '../services/acceso';

const PIN_LENGTH = 6;
const DIGITS = ['1', '2', '3', '4', '5', '6', '7', '8', '9'];
const KEY_CLASS =
  'flex h-20 touch-manipulation select-none items-center justify-center rounded-2xl border border-brand-border bg-brand-surface text-3xl font-semibold text-brand-heading shadow-sm transition active:scale-95 active:bg-brand-accent-soft focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-accent disabled:opacity-50';

const Acceso: React.FC = () => {
  const { role, loading, sinConexion, login, logout } = useAuth();
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const addDigit = useCallback(
    (digit: string) => {
      if (submitting) {
        return;
      }
      setError('');
      setPin(current => (current.length < PIN_LENGTH ? current + digit : current));
    },
    [submitting],
  );

  const removeDigit = useCallback(() => {
    if (!submitting) {
      setPin(current => current.slice(0, -1));
    }
  }, [submitting]);

  useEffect(() => {
    if (pin.length !== PIN_LENGTH) {
      return;
    }

    const submit = async () => {
      setSubmitting(true);
      try {
        await login(pin);
      } catch (err) {
        if (err instanceof Error && err.message === 'PIN invalide') {
          setError('Código incorrecto. Inténtalo de nuevo.');
        } else {
          // Demasiados intentos, sin conexión o servidor caído: el mensaje ya viene escrito.
          setError(err instanceof ErrorAcceso ? err.message : 'No fue posible ingresar. Inténtalo de nuevo.');
        }
      } finally {
        setPin('');
        setSubmitting(false);
      }
    };

    void submit();
  }, [pin, login]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey) {
        return;
      }
      if (/^\d$/.test(event.key)) {
        addDigit(event.key);
      } else if (event.key === 'Backspace') {
        removeDigit();
      } else if (event.key === 'Escape') {
        setPin('');
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [addDigit, removeDigit]);

  if (role) {
    const home = getHomeRedirectPath(role);
    return home ? <Navigate to={home} replace /> : <NoAccess onLogout={logout} />;
  }

  // Restauration d'une session déjà ouverte (pendant la saisie, le clavier reste affiché).
  if (loading && !submitting) {
    return (
      <div className="flex h-screen items-center justify-center" role="status" aria-label="Cargando">
        <div className="h-16 w-16 animate-spin rounded-full border-b-2 border-brand-accent" />
      </div>
    );
  }

  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-brand-background px-4 py-8">
      <div className="w-full max-w-sm space-y-6 text-center">
        <div>
          <h1 className="text-3xl font-bold text-brand-heading">OuiOui Tacos</h1>
          <p className="mt-1 text-brand-text-muted">Ingresa tu código del equipo</p>
        </div>

        <div className="flex justify-center gap-4" role="status" aria-label={`${pin.length} de ${PIN_LENGTH} dígitos`}>
          {Array.from({ length: PIN_LENGTH }, (_, index) => (
            <span
              key={index}
              aria-hidden="true"
              className={`h-4 w-4 rounded-full border-2 ${
                index < pin.length ? 'border-brand-accent bg-brand-accent' : 'border-brand-border-strong'
              }`}
            />
          ))}
        </div>

        <p className="min-h-[1.5rem] text-sm font-medium text-status-danger" role="alert">
          {error || (sinConexion ? 'Sin conexión. Tu sesión se abrirá sola cuando vuelva internet.' : '')}
        </p>

        <div className="grid grid-cols-3 gap-3">
          {DIGITS.map(digit => (
            <button key={digit} type="button" className={KEY_CLASS} onClick={() => addDigit(digit)} disabled={submitting}>
              {digit}
            </button>
          ))}
          <button type="button" className={`${KEY_CLASS} !text-base`} onClick={() => setPin('')} disabled={submitting}>
            Borrar todo
          </button>
          <button type="button" className={KEY_CLASS} onClick={() => addDigit('0')} disabled={submitting}>
            0
          </button>
          <button type="button" className={KEY_CLASS} onClick={removeDigit} disabled={submitting} aria-label="Borrar">
            <Delete size={28} aria-hidden="true" />
          </button>
        </div>
      </div>
    </main>
  );
};

export default Acceso;

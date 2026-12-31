import React, { useEffect, useRef } from 'react';
import { X } from 'lucide-react';

interface Props {
  titulo: string;
  pie?: React.ReactNode;
  children: React.ReactNode;
  onCerrar: () => void;
}

const Ventana: React.FC<Props> = ({ titulo, pie, children, onCerrar }) => {
  const caja = useRef<HTMLDivElement>(null);
  const cerrar = useRef(onCerrar);
  cerrar.current = onCerrar;

  useEffect(() => {
    const antes = document.activeElement as HTMLElement | null;
    caja.current?.focus();
    const tecla = (evento: KeyboardEvent) => {
      if (evento.key === 'Escape') cerrar.current();
      if (evento.key !== 'Tab' || !caja.current) return;
      const botones = caja.current.querySelectorAll<HTMLElement>('button:not([disabled])');
      const primero = botones[0];
      const ultimo = botones[botones.length - 1];
      if (evento.shiftKey && (document.activeElement === primero || document.activeElement === caja.current)) {
        evento.preventDefault();
        ultimo?.focus();
      } else if (!evento.shiftKey && document.activeElement === ultimo) {
        evento.preventDefault();
        primero?.focus();
      }
    };
    document.addEventListener('keydown', tecla);
    return () => {
      document.removeEventListener('keydown', tecla);
      antes?.focus?.();
    };
  }, []);

  return (
    <div className="vel">
      <div className="ven" role="dialog" aria-modal="true" aria-label={titulo} ref={caja} tabIndex={-1}>
        <header>
          <h1>{titulo}</h1>
          <button type="button" className="cir" aria-label="Cerrar" onClick={onCerrar}><X className="i" /></button>
        </header>
        <div className="cuerpo">{children}</div>
        {pie && <footer>{pie}</footer>}
      </div>
    </div>
  );
};

export default Ventana;

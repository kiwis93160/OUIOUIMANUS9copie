import React from 'react';
import { LogOut } from 'lucide-react';
import type { EnlaceBarra } from './tipos';

interface Props {
  enlaces: EnlaceBarra[];
  actual: string;
  onIr: (href: string) => void;
  onSalir: () => void;
}

const Barra: React.FC<Props> = ({ enlaces, actual, onIr, onSalir }) => (
  <nav className="rail" aria-label="Navegación principal">
    <img src="/cocina/logo.webp" alt="OuiOui Tacos" width={54} height={54} />
    {enlaces.map(({ href, nombre, Icono, cuenta }) => (
      <a
        key={href}
        href={href}
        aria-current={href === actual ? 'page' : undefined}
        onClick={evento => {
          if (evento.ctrlKey || evento.metaKey || evento.shiftKey) return;
          evento.preventDefault();
          if (href !== actual) onIr(href);
        }}
      >
        <Icono className="i" />
        {nombre}
        {cuenta ? <em>{cuenta > 99 ? '99+' : cuenta}</em> : null}
      </a>
    ))}
    <button type="button" className="salir" onClick={onSalir}>
      <LogOut className="i" />
      Salir
    </button>
  </nav>
);

export default Barra;

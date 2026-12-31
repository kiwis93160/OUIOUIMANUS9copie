import React, { useRef } from 'react';
import { Link } from 'react-router-dom';
import { Bell, BellOff } from 'lucide-react';
import { useAvisoPedidos } from '../contexts/AvisoPedidosContext';

const TEXTOS = {
  activo: { boton: 'Sonido', ayuda: 'Suena cuando llega un pedido en línea. Toca para silenciar.' },
  bloqueado: { boton: 'Activar sonido', ayuda: 'El navegador pide un toque para poder sonar.' },
  silencio: { boton: 'Silencio', ayuda: 'No suena cuando llega un pedido en línea. Toca para activar el sonido.' },
} as const;

/** En el encabezado de quien confirma los pagos: cuántos pedidos en línea esperan y si suenan al llegar. */
const AvisoPedidos: React.FC<{ enlace: boolean }> = ({ enlace }) => {
  const { porValidar, sonido, cambiarSonido } = useAvisoPedidos();
  // El toque desbloquea el sonido antes de que llegue el clic: se guarda cómo estaba al empezar a tocar.
  const alTocar = useRef(sonido);
  const recordar = () => {
    alTocar.current = sonido;
  };
  const { boton, ayuda } = TEXTOS[sonido];
  const Icono = sonido === 'activo' ? Bell : BellOff;
  return (
    <div className="app-header__avisos">
      <span role="status">
        {porValidar ? (
          enlace ? <Link to="/para-llevar" className="ui-btn ui-btn-danger">{porValidar} por validar</Link> : <span className="ui-btn ui-btn-danger">{porValidar} por validar</span>
        ) : null}
      </span>
      <button
        type="button"
        className="ui-btn ui-btn-secondary"
        title={ayuda}
        aria-label={`${boton}. ${ayuda}`}
        onPointerDown={recordar}
        onKeyDown={recordar}
        onClick={() => void cambiarSonido(alTocar.current === 'bloqueado')}
      >
        <Icono size={18} aria-hidden="true" /> {boton}
      </button>
    </div>
  );
};

export default AvisoPedidos;

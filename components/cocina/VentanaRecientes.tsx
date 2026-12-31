import React from 'react';
import { Undo2 } from 'lucide-react';
import Ventana from './Ventana';
import { formatoHora } from './logica';
import type { TicketReciente } from './tipos';

interface Props {
  tickets: TicketReciente[] | null;
  error?: string;
  soloLectura: boolean;
  guardando: ReadonlySet<string>;
  onVolver: (ticket: TicketReciente) => void;
  onCerrar: () => void;
}

const VentanaRecientes: React.FC<Props> = ({ tickets, error, soloLectura, guardando, onVolver, onCerrar }) => (
  <Ventana titulo="Terminados hoy" onCerrar={onCerrar}>
    {error && <p className="fallo" role="alert">{error}</p>}
    {!tickets && !error && <p className="g2">Cargando</p>}
    {tickets?.length === 0 && <p className="g2">Todavía no hay pedidos terminados hoy.</p>}
    {tickets?.map(t => (
      <div key={t.clave} className="re">
        <b className="num">{t.numero}</b>
        <span>
          <b>{t.destino}{t.adicion && <span className="adi">ADICIÓN</span>}</b>
          <small>{t.lineas.map(l => `${l.cantidad} ${l.nombre}`).join(', ')}</small>
          <small>{t.listoEn ? `Listo a las ${formatoHora(t.listoEn)}` : `Enviado a las ${formatoHora(t.envio)}`}</small>
        </span>
        {!soloLectura && (t.puedeVolver ? (
          <button type="button" className="btn" disabled={guardando.has(t.clave)} onClick={() => onVolver(t)}>
            <Undo2 className="i" />Volver a cocina
          </button>
        ) : <small className="ent">Entregado</small>)}
      </div>
    ))}
  </Ventana>
);

export default VentanaRecientes;

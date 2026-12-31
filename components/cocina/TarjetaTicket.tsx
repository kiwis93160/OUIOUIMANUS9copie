import React, { useEffect, useState } from 'react';
import { getOrderUrgencyLevel } from '../../utils/orderUrgency';
import { formatoTranscurrido, lineasVisibles } from './logica';
import type { FiltroEstacion, Linea, Ticket } from './tipos';

const TONO = { normal: '', warning: 'av', critical: 'tarde' } as const;

export const Reloj: React.FC<{ desde: number; etiqueta?: string }> = ({ desde, etiqueta = 'Tiempo en cocina' }) => {
  const [, avanzar] = useState(0);
  useEffect(() => {
    const id = setInterval(() => avanzar(n => n + 1), 1000);
    return () => clearInterval(id);
  }, []);
  return (
    <span className={`num ${TONO[getOrderUrgencyLevel(desde)]}`} role="timer" aria-label={etiqueta}>
      {formatoTranscurrido(Date.now() - desde)}
    </span>
  );
};

interface Props {
  ticket: Ticket;
  filtro: FiltroEstacion;
  soloLectura: boolean;
  guardando: boolean;
  error?: string;
  onHecho: (linea: Linea) => void;
  onEmpezar: (ticket: Ticket) => void;
  onListo: (ticket: Ticket) => void;
}

const TarjetaTicket: React.FC<Props> = ({ ticket, filtro, soloLectura, guardando, error, onHecho, onEmpezar, onListo }) => {
  const visibles = lineasVisibles(ticket, filtro);
  const fuera = ticket.lineas.filter(l => !visibles.includes(l)).reduce((n, l) => n + l.cantidad, 0);
  return (
    <article className={`kt ${error ? 'mal' : ''}`} aria-label={`${ticket.destino}${ticket.adicion ? ', adición' : ''}`}>
      <header>
        <b className={ticket.numero.length > 6 ? 'largo' : undefined}>{ticket.numero}</b>
        <Reloj desde={ticket.envio} />
      </header>
      <p className="do">
        <span>{ticket.destino}</span>
        {ticket.adicion && <span className="adi">ADICIÓN</span>}
        <span className={`av-est ${ticket.empezado ? 'va' : ''}`}>{ticket.empezado ? 'En preparación' : 'Por empezar'}</span>
      </p>
      {visibles.map(linea => {
        const hecho = linea.preparacion === 'hecho';
        return (
          <button
            key={linea.clave}
            type="button"
            className={`ki ${hecho ? 'h' : ''}`}
            aria-pressed={hecho}
            disabled={soloLectura}
            onClick={() => onHecho(linea)}
          >
            <b>{linea.cantidad}</b>
            <span className="pl">
              <span className="no">{linea.nombre}</span>
              {linea.sin.map(x => <mark key={`s-${x}`}>SIN {x}</mark>)}
              {linea.con.map(x => <mark key={`c-${x}`} className="mas2">CON {x}</mark>)}
              {linea.nota && <mark className="nota">{linea.nota}</mark>}
            </span>
          </button>
        );
      })}
      {fuera > 0 && <p className="fuera">{fuera === 1 ? 'Y 1 plato' : `Y ${fuera} platos`} en otra estación</p>}
      {error && <p className="fallo" role="alert">{error}</p>}
      {!soloLectura && (
        <div className="acc">
          {!ticket.empezado && (
            <button type="button" className="btn emp" disabled={guardando} onClick={() => onEmpezar(ticket)}>
              Empezar
            </button>
          )}
          <button type="button" className="btn ok" disabled={guardando} onClick={() => onListo(ticket)}>
            {guardando ? 'Guardando' : fuera > 0 ? 'Listo todo el ticket' : 'Listo'}
          </button>
        </div>
      )}
      {soloLectura && <span className="pie" />}
    </article>
  );
};

export default TarjetaTicket;

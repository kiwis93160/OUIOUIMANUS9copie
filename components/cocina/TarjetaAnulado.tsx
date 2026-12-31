import React from 'react';
import { lineasVisibles } from './logica';
import { Reloj } from './TarjetaTicket';
import type { AvisoAnulado, FiltroEstacion } from './tipos';

interface Props {
  aviso: AvisoAnulado;
  filtro: FiltroEstacion;
  onVisto: (ids: string[]) => void;
}

/** Un plato que el administrador quitó cuando la cocina ya lo estaba preparando. */
const TarjetaAnulado: React.FC<Props> = ({ aviso, filtro, onVisto }) => {
  const lineas = lineasVisibles(aviso, filtro);
  return (
    <article className="kt an" aria-label={`${aviso.destino}, plato anulado`}>
      <header>
        <b className={aviso.numero.length > 6 ? 'largo' : undefined}>{aviso.numero}</b>
        <span className="et rj">ANULADO</span>
        <Reloj desde={aviso.desde} etiqueta="Tiempo desde que se anuló" />
      </header>
      <p className="do"><span>{aviso.destino}</span></p>
      {lineas.map(linea => (
        <div key={linea.clave} className="ki">
          <b>{linea.cantidad}</b>
          <span className="pl">
            <span className="no">{linea.nombre}</span>
            {linea.sin.map(x => <mark key={`s-${x}`}>SIN {x}</mark>)}
            {linea.con.map(x => <mark key={`c-${x}`} className="mas2">CON {x}</mark>)}
            {linea.nota && <mark className="nota">{linea.nota}</mark>}
          </span>
        </div>
      ))}
      <div className="acc">
        {/* Solo lo que se ve: lo de otra estación sigue avisando en su filtro. */}
        <button type="button" className="btn visto" onClick={() => onVisto(lineas.flatMap(l => l.platoIds))}>
          Visto, no lo hago
        </button>
      </div>
    </article>
  );
};

export default TarjetaAnulado;

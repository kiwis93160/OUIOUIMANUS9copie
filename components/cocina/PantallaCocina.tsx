import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Ban, ChevronDown, History, Undo2, Volume2, VolumeX, WifiOff } from 'lucide-react';
import Barra from './Barra';
import TarjetaAnulado from './TarjetaAnulado';
import TarjetaTicket from './TarjetaTicket';
import { contarPorPreparar, formatoHora, lineasVisibles } from './logica';
import type { AvisoAnulado, EnlaceBarra, FiltroEstacion, Linea, Ticket } from './tipos';

const ESTACIONES: FiltroEstacion[] = ['Todo', 'Plancha', 'Freidora', 'Bebidas'];

export interface PropsPantalla {
  tickets: Ticket[];
  /** Plats retirés pendant leur préparation, pas encore « vus ». */
  anulados: AvisoAnulado[];
  /** Vrai tant qu'aucune lecture n'a réussi. */
  sinDatos: boolean;
  sinConexion: boolean;
  ultimaLectura?: number;
  soloLectura: boolean;
  estacion: FiltroEstacion;
  guardando: ReadonlySet<string>;
  errores: Readonly<Record<string, string>>;
  sonido: 'activo' | 'silencio' | 'bloqueado';
  aviso: { texto: string; deshacer?: () => void } | null;
  enlaces: EnlaceBarra[];
  children?: React.ReactNode;
  onEstacion: (estacion: FiltroEstacion) => void;
  onHecho: (linea: Linea) => void;
  onEmpezar: (ticket: Ticket) => void;
  onListo: (ticket: Ticket) => void;
  onVisto: (ids: string[]) => void;
  onRecientes: () => void;
  onAgotado: () => void;
  onSonido: () => void;
  onIr: (href: string) => void;
  onSalir: () => void;
}

const TEXTO_SONIDO = {
  activo: 'Silenciar el aviso de pedidos',
  silencio: 'Activar el aviso de pedidos',
  bloqueado: 'Toca para activar el sonido',
};

const PantallaCocina: React.FC<PropsPantalla> = props => {
  const { tickets, sinDatos, sinConexion, ultimaLectura, soloLectura, estacion, sonido, aviso } = props;
  const visibles = tickets.filter(t => lineasVisibles(t, estacion).length > 0);
  const anulados = props.anulados.filter(a => lineasVisibles(a, estacion).length > 0);
  const total = contarPorPreparar(visibles, estacion);
  const porEmpezar = tickets.filter(t => !t.empezado).length;

  /* Tickets qui commencent sous le bord de l'écran : les plus récents sont en bas. */
  const zona = useRef<HTMLDivElement>(null);
  const [abajo, setAbajo] = useState(0);
  const medir = useCallback(() => {
    const caja = zona.current;
    if (!caja) return;
    const borde = caja.getBoundingClientRect().bottom - 60;
    setAbajo([...caja.querySelectorAll('.kt')].filter(t => t.getBoundingClientRect().top > borde).length);
  }, []);
  useEffect(medir, [medir, tickets, props.anulados, estacion, sinConexion]);
  useEffect(() => {
    window.addEventListener('resize', medir);
    return () => window.removeEventListener('resize', medir);
  }, [medir]);

  return (
    <div className="cocina-v3">
      <Barra enlaces={props.enlaces} actual="/cocina" onIr={props.onIr} onSalir={props.onSalir} />
      <main className="cu">
        <header className={`ce ${soloLectura ? 'lectura' : ''}`}>
          <h1>
            Cocina
            {soloLectura && <small>Solo lectura</small>}
          </h1>
          <div className="sg" role="group" aria-label="Estación">
            {ESTACIONES.map(e => (
              <button key={e} type="button" aria-pressed={e === estacion} onClick={() => props.onEstacion(e)}>{e}</button>
            ))}
          </div>
          <button
            type="button"
            className={`btn sola ${sonido}`}
            aria-label={TEXTO_SONIDO[sonido]}
            title={TEXTO_SONIDO[sonido]}
            /* Le conteneur active le son au premier toucher : ici, seul le clic doit compter. */
            onPointerDown={e => e.stopPropagation()}
            onKeyDown={e => e.stopPropagation()}
            onClick={props.onSonido}
          >
            {sonido === 'activo' ? <Volume2 className="i" /> : <VolumeX className="i" />}
          </button>
          <button type="button" className="btn" onClick={props.onRecientes}>
            <History className="i" /><span>Recientes</span>
          </button>
          {!soloLectura && (
            <button type="button" className="btn" onClick={props.onAgotado}>
              <Ban className="i" /><span>Agotado</span>
            </button>
          )}
          {soloLectura && !sinDatos && (
            <p className="resumen">
              <span><b>{porEmpezar}</b> por empezar</span>
              <span><b>{tickets.length - porEmpezar}</b> en preparación</span>
            </p>
          )}
        </header>

        {sinConexion && (
          <p className="corte" role="alert">
            <WifiOff className="i" />
            <span>
              <b>Sin conexión.</b>{' '}
              {ultimaLectura
                ? `Pedidos leídos a las ${formatoHora(ultimaLectura)} Los nuevos no aparecen hasta que vuelva.`
                : 'No se han podido cargar los pedidos. Se intenta de nuevo cada 5 segundos.'}
            </span>
          </p>
        )}

        {!sinDatos && (
          <p className="pn jun" aria-label="Total por preparar">
            {total.length > 0
              ? total.map(([nombre, cantidad]) => <span key={nombre}><b>{cantidad}</b>{nombre}</span>)
              : estacion === 'Todo' ? 'Nada pendiente' : 'Nada pendiente en esta estación'}
          </p>
        )}

        <div className="coc" ref={zona} onScroll={medir} tabIndex={-1}>
          {anulados.map(a => <TarjetaAnulado key={a.clave} aviso={a} filtro={estacion} onVisto={props.onVisto} />)}
          {visibles.map(ticket => (
            <TarjetaTicket
              key={ticket.clave}
              ticket={ticket}
              filtro={estacion}
              soloLectura={soloLectura}
              guardando={props.guardando.has(ticket.clave)}
              error={props.errores[ticket.clave]}
              onHecho={props.onHecho}
              onEmpezar={props.onEmpezar}
              onListo={props.onListo}
            />
          ))}
          {sinDatos && !sinConexion && <p className="vacio">Cargando pedidos</p>}
          {!sinDatos && visibles.length === 0 && anulados.length === 0 && (
            <p className="vacio">
              <b>{tickets.length === 0 ? 'Todo está servido' : `Nada en ${estacion}`}</b>
              {tickets.length === 0
                ? 'Los pedidos aparecen aquí apenas los envían.'
                : `Hay ${tickets.length} ${tickets.length === 1 ? 'pedido' : 'pedidos'} en otras estaciones.`}
            </p>
          )}
        </div>
      </main>

      {(abajo > 0 || aviso) && (
        <div className="flota">
          {abajo > 0 && (
            <button
              type="button"
              className="mas"
              onClick={() => zona.current?.scrollBy({ top: zona.current.clientHeight * 0.8, behavior: 'smooth' })}
            >
              <ChevronDown className="i" />
              {abajo === 1 ? '1 ticket más abajo' : `${abajo} tickets más abajo`}
            </button>
          )}
          {aviso && (
            <p className="tos" role="status">
              {aviso.texto}
              {aviso.deshacer && !soloLectura && (
                <button type="button" className="btn" onClick={aviso.deshacer}>
                  <Undo2 className="i" />Deshacer
                </button>
              )}
            </p>
          )}
        </div>
      )}
      {props.children}
    </div>
  );
};

export default PantallaCocina;

import React, { useMemo, useState } from 'react';
import { Check } from 'lucide-react';
import Ventana from './Ventana';
import { ingredientesUtiles, platosConIngredientes } from './logica';
import type { EstadoAgotado, IngredienteCarta, PlatoCarta } from './tipos';

type Vista = 'ingrediente' | 'plato' | 'agotados';

interface Props {
  platos: PlatoCarta[];
  ingredientes: IngredienteCarta[];
  cargando: boolean;
  error?: string;
  guardando: boolean;
  vistaInicial?: Vista;
  onAgotar: (ids: string[], estado: EstadoAgotado) => void;
  onReactivar: (id: string) => void;
  onCerrar: () => void;
}

const alternar = (conjunto: ReadonlySet<string>, id: string) => {
  const copia = new Set(conjunto);
  if (!copia.delete(id)) copia.add(id);
  return copia;
};

const VentanaAgotado: React.FC<Props> = ({
  platos, ingredientes, cargando, error, guardando, vistaInicial, onAgotar, onReactivar, onCerrar,
}) => {
  const utiles = useMemo(() => ingredientesUtiles(ingredientes, platos), [ingredientes, platos]);
  const [elegida, setVista] = useState<Vista | undefined>(vistaInicial);
  const vista = elegida ?? (utiles.length > 0 ? 'ingrediente' : 'plato');
  const [porIngrediente, setPorIngrediente] = useState<ReadonlySet<string>>(new Set());
  const [excluidos, setExcluidos] = useState<ReadonlySet<string>>(new Set());
  const [directos, setDirectos] = useState<ReadonlySet<string>>(new Set());
  const [estado, setEstado] = useState<EstadoAgotado>('agotado_temporal');

  const enVenta = platos.filter(p => p.estado === 'disponible');
  const agotados = platos.filter(p => p.estado !== 'disponible');
  const afectados = platosConIngredientes(platos, porIngrediente);
  const elegidos =
    vista === 'plato'
      ? enVenta.filter(p => directos.has(p.id))
      : afectados.filter(p => p.estado === 'disponible' && !excluidos.has(p.id));

  const pestana = (id: Vista, texto: string) => (
    <button type="button" aria-pressed={vista === id} onClick={() => setVista(id)}>{texto}</button>
  );

  const pie = vista === 'agotados' ? (
    <button type="button" className="btn g" onClick={onCerrar}>Cerrar</button>
  ) : (
    <>
      <button type="button" className="btn g" onClick={onCerrar}>Cancelar</button>
      <button
        type="button"
        className="btn p g"
        disabled={guardando || elegidos.length === 0}
        onClick={() => onAgotar(elegidos.map(p => p.id), estado)}
      >
        {guardando ? 'Guardando' : elegidos.length > 1 ? `Marcar ${elegidos.length} agotados` : 'Marcar agotado'}
      </button>
    </>
  );

  return (
    <Ventana titulo="¿Qué se acabó?" pie={pie} onCerrar={onCerrar}>
      <div className="sg" role="group" aria-label="Qué marcar">
        {pestana('ingrediente', 'Un ingrediente')}
        {pestana('plato', 'Un plato')}
        {pestana('agotados', agotados.length > 0 ? `Agotados (${agotados.length})` : 'Agotados')}
      </div>
      {error && <p className="fallo" role="alert">{error}</p>}
      {cargando && <p className="g2">Cargando la carta</p>}

      {!cargando && vista === 'ingrediente' && (
        <>
          <div className="fi">
            {utiles.map(i => (
              <button
                key={i.id}
                type="button"
                className="ch"
                aria-pressed={porIngrediente.has(i.id)}
                onClick={() => setPorIngrediente(alternar(porIngrediente, i.id))}
              >
                {i.nombre}
              </button>
            ))}
          </div>
          {utiles.length === 0 && <p className="g2">Ninguna receta tiene ingredientes guardados. Usa «Un plato».</p>}
          <h3>Esto cambia ya en el salón y en la web</h3>
          <div className="cambios">
            {porIngrediente.size === 0 && utiles.length > 0 && <p className="g2">Toca un ingrediente.</p>}
            {afectados.map(p => p.estado !== 'disponible' ? (
              <p key={p.id} className="ex fijo"><span><b>{p.nombre}</b><small>Ya estaba agotado</small></span></p>
            ) : (
              <button
                key={p.id}
                type="button"
                className="ex"
                aria-pressed={!excluidos.has(p.id)}
                onClick={() => setExcluidos(alternar(excluidos, p.id))}
              >
                <i className="cj"><Check className="i" /></i>
                <span>
                  <b>{p.nombre}</b>
                  <small>{excluidos.has(p.id) ? 'Se sigue vendiendo' : 'Queda agotado'}</small>
                </span>
              </button>
            ))}
            {porIngrediente.size > 0 && (
              <p className="g2 pista">Según las recetas guardadas. Si falta un plato, márcalo en «Un plato».</p>
            )}
          </div>
        </>
      )}

      {!cargando && vista === 'plato' && (
        <div className="fi">
          {enVenta.map(p => (
            <button
              key={p.id}
              type="button"
              className="ch"
              aria-pressed={directos.has(p.id)}
              onClick={() => setDirectos(alternar(directos, p.id))}
            >
              {p.nombre}
            </button>
          ))}
          {enVenta.length === 0 && <p className="g2">No hay platos en venta.</p>}
        </div>
      )}

      {!cargando && vista !== 'agotados' && (
        <>
          <h3>¿Hasta cuándo?</h3>
          <div className="fi">
            <button type="button" className="ch" aria-pressed={estado === 'agotado_temporal'} onClick={() => setEstado('agotado_temporal')}>
              Por ahora
            </button>
            <button type="button" className="ch" aria-pressed={estado === 'agotado_indefinido'} onClick={() => setEstado('agotado_indefinido')}>
              Hasta que llegue la compra
            </button>
          </div>
          <p className="g2 pista">Vuelve a la venta cuando lo actives en «Agotados».</p>
        </>
      )}

      {!cargando && vista === 'agotados' && (
        <div className="cambios">
          {agotados.length === 0 && <p className="g2">Todo está en venta.</p>}
          {agotados.map(p => (
            <div key={p.id} className="ex fijo">
              <span>
                <b>{p.nombre}</b>
                <small>{p.estado === 'agotado_indefinido' ? 'Hasta que llegue la compra' : 'Agotado por ahora'}</small>
              </span>
              <button type="button" className="btn" disabled={guardando} onClick={() => onReactivar(p.id)}>Ya hay</button>
            </div>
          ))}
        </div>
      )}
    </Ventana>
  );
};

export default VentanaAgotado;

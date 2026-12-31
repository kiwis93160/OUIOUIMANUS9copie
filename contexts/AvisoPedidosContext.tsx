import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from './AuthContext';
import { api } from '../services/api';
import { cocinaApi } from '../services/cocinaApi';
import { prepararSonido, sonarPedido } from '../components/cocina/sonido';
import { PAYMENTS_PERMISSION_KEY } from '../constants';

/** `bloqueado`: el navegador todavía espera el primer toque en la página. */
export type EstadoSonido = 'activo' | 'bloqueado' | 'silencio';

interface AvisoPedidos {
  /** Pedidos en línea que esperan la confirmación del pago. `null`: este rol no los ve, o aún no se han leído. */
  porValidar: number | null;
  sonido: EstadoSonido;
  /** `soloActivar`: el toque que levanta el bloqueo del navegador no debe además silenciar. */
  cambiarSonido: (soloActivar?: boolean) => Promise<void>;
}

const CLAVE = 'pedidos.silencio';
const CADA = 10_000;

const leerSilencio = () => {
  try {
    return localStorage.getItem(CLAVE) === '1';
  } catch {
    return false;
  }
};

const Contexto = createContext<AvisoPedidos>({ porValidar: null, sonido: 'silencio', cambiarSonido: async () => undefined });

export const useAvisoPedidos = () => useContext(Contexto);

/** Avisa de cada pedido en línea nuevo en todas las pantallas de quien confirma los pagos, también en la cocina. */
export const AvisoPedidosProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { role } = useAuth();
  const activo = role?.permissions?.[PAYMENTS_PERMISSION_KEY] === 'editor';
  const [porValidar, setPorValidar] = useState<number | null>(null);
  const [silencio, setSilencio] = useState(leerSilencio);
  const [posible, setPosible] = useState(false);
  const callado = useRef(silencio);
  callado.current = silencio;

  useEffect(() => {
    if (!activo) return undefined;
    const activar = () => void prepararSonido().then(setPosible);
    activar();
    window.addEventListener('pointerdown', activar);
    window.addEventListener('keydown', activar);
    return () => {
      window.removeEventListener('pointerdown', activar);
      window.removeEventListener('keydown', activar);
    };
  }, [activo]);

  useEffect(() => {
    if (!activo) return undefined;
    let vigente = true;
    let leyendo = false;
    let otraVez = false;
    let conocidos: Set<string> | null = null;
    const leer = async () => {
      if (leyendo) {
        otraVez = true;
        return;
      }
      leyendo = true;
      try {
        const ids = await cocinaApi.leerPorValidar();
        if (!vigente) return;
        const vistos = conocidos;
        // La primera lectura no suena: esos pedidos ya se ven en el contador.
        if (vistos && ids.some(id => !vistos.has(id)) && !callado.current) sonarPedido();
        conocidos = new Set([...(vistos ?? []), ...ids]);
        setPorValidar(ids.length);
      } catch (error) {
        console.warn('[pedidos] no se pudo leer la lista por validar', error); // se intenta en la próxima vuelta
      } finally {
        leyendo = false;
        if (otraVez && vigente) {
          otraVez = false;
          void leer();
        }
      }
    };
    void leer();
    const reloj = setInterval(() => void leer(), CADA);
    const alVolver = () => {
      if (document.visibilityState === 'visible') void leer();
    };
    document.addEventListener('visibilitychange', alVolver);
    const soltar = api.notifications.subscribe('orders_updated', () => void leer());
    return () => {
      vigente = false;
      clearInterval(reloj);
      document.removeEventListener('visibilitychange', alVolver);
      soltar();
      setPorValidar(null);
    };
  }, [activo]);

  const cambiarSonido = useCallback(async (soloActivar = false) => {
    const puede = await prepararSonido();
    setPosible(puede);
    const siguiente = soloActivar ? false : !callado.current;
    setSilencio(siguiente);
    try {
      localStorage.setItem(CLAVE, siguiente ? '1' : '0');
    } catch {
      /* navegador sin almacenamiento */
    }
    if (!siguiente) sonarPedido();
  }, []);

  const valor = useMemo<AvisoPedidos>(
    () => ({ porValidar: activo ? porValidar : null, sonido: silencio ? 'silencio' : posible ? 'activo' : 'bloqueado', cambiarSonido }),
    [activo, porValidar, silencio, posible, cambiarSonido],
  );
  return <Contexto.Provider value={valor}>{children}</Contexto.Provider>;
};

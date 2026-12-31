import React, { createContext, useState, useContext, useEffect, useCallback, useRef } from 'react';
import { Role } from '../types';
import { alCambiarSesion, entrar, leerRolPropio, salir } from '../services/acceso';

interface AuthContextType {
  role: Role | null;
  loading: boolean;
  /** Hay una sesión guardada, pero el servidor no contesta para comprobarla. Se reintenta solo. */
  sinConexion: boolean;
  login: (pin: string) => Promise<Role>;
  logout: () => void;
  refreshRole: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

const REINTENTO = 5_000;

/** Antes el rol se guardaba en el navegador y se creía sin comprobar. */
const borrarCasillasAntiguas = () => {
  try {
    localStorage.removeItem('oui-oui-tacos-role');
    localStorage.removeItem('oui-oui-tacos-session');
  } catch {
    /* navegador sin almacenamiento */
  }
};

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [role, setRole] = useState<Role | null>(null);
  const [loading, setLoading] = useState(true);
  const [sinConexion, setSinConexion] = useState(false);
  const rolActual = useRef<Role | null>(null);
  /** Cambia con cada entrada o salida: una lectura empezada antes ya no cuenta. */
  const turno = useRef(0);

  const poner = useCallback((nuevo: Role | null) => {
    if (JSON.stringify(nuevo) !== JSON.stringify(rolActual.current)) {
      rolActual.current = nuevo;
      setRole(nuevo);
    }
  }, []);

  /* Al abrir: la sesión guardada se comprueba en el servidor y el rol se lee de la base. */
  useEffect(() => {
    let activo = true;
    let pendiente = true;
    let reloj: ReturnType<typeof setTimeout> | undefined;
    borrarCasillasAntiguas();

    const restaurar = async () => {
      clearTimeout(reloj);
      const mio = turno.current;
      const vigente = () => activo && pendiente && mio === turno.current;
      try {
        const guardado = await leerRolPropio();
        if (vigente()) {
          pendiente = false;
          setSinConexion(false);
          poner(guardado);
        }
      } catch {
        if (vigente()) {
          setSinConexion(true);
          clearTimeout(reloj);
          reloj = setTimeout(restaurar, REINTENTO);
        }
      } finally {
        if (activo) {
          setLoading(false);
        }
      }
    };
    const alVolverInternet = () => {
      if (pendiente) {
        void restaurar();
      }
    };

    void restaurar();
    window.addEventListener('online', alVolverInternet);
    return () => {
      activo = false;
      clearTimeout(reloj);
      window.removeEventListener('online', alVolverInternet);
    };
  }, [poner]);

  const login = useCallback(async (pin: string): Promise<Role> => {
    setLoading(true);
    try {
      const nuevo = await entrar(pin);
      turno.current += 1;
      setSinConexion(false);
      poner(nuevo);
      return nuevo;
    } finally {
      setLoading(false);
    }
  }, [poner]);

  const logout = useCallback(() => {
    turno.current += 1;
    setSinConexion(false);
    poner(null);
    void salir();
  }, [poner]);

  /** Vuelve a leer el rol. Si no hay conexión no cambia nada: nadie sale en pleno servicio por un corte. */
  const refreshRole = useCallback(async () => {
    if (!rolActual.current) {
      return;
    }
    const mio = turno.current;
    try {
      const actual = await leerRolPropio();
      if (mio === turno.current) {
        poner(actual);
      }
    } catch (error) {
      console.warn('No se pudo volver a leer el rol.', error);
    }
  }, [poner]);

  /* Cada renovación (una por hora) relee los permisos; si la sesión termina, se vuelve al teclado. */
  useEffect(
    () =>
      alCambiarSesion((cambio, rolId) => {
        // «abierta» llega también cada vez que la pantalla vuelve al frente: solo importa si es otro rol.
        if (cambio !== 'abierta' || rolId !== rolActual.current?.id) {
          void refreshRole();
        }
      }),
    [refreshRole],
  );

  return (
    <AuthContext.Provider value={{ role, loading, sinConexion, login, logout, refreshRole }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = (): AuthContextType => {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};

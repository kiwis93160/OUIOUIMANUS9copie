import type { GoTrueClient } from '@supabase/auth-js';
import type { PostgrestClient } from '@supabase/postgrest-js';
import { ROLES, ROLE_HOME_PAGE_META_KEY, SITE_CUSTOMIZER_PERMISSION_KEY, PAYMENTS_PERMISSION_KEY } from '../constants';
import type { Role } from '../types';
import { logRoleLogin } from './roleLogins';
import { CASILLA_SESION, supabase } from './supabaseClient';

/**
 * Entrada del personal y administración de los roles.
 * El código se comprueba en el servidor (netlify/functions/acceso.ts) y nunca vuelve al navegador.
 */

export type MotivoAcceso = 'codigo' | 'freno' | 'sin_conexion' | 'sin_sesion' | 'servidor';

export class ErrorAcceso extends Error {
  readonly motivo: MotivoAcceso;

  constructor(motivo: MotivoAcceso, mensaje: string) {
    super(mensaje);
    this.name = 'ErrorAcceso';
    this.motivo = motivo;
  }
}

type FilaRol = { id: string; name: string; permissions: Record<string, string> | null };
export type DatosRol = { name: string; pin?: string; permissions: Role['permissions']; homePage?: string };

// types/supabase-stub.d.ts oculta los tipos reales del SDK.
const auth = supabase.auth as unknown as GoTrueClient;
const tabla = (nombre: string) => (supabase as unknown as PostgrestClient<any, any, 'public', any>).from(nombre);

const LIMITE = 20_000;
const LIMITE_LECTURA = 8_000;

const sinConexion = () => new ErrorAcceso('sin_conexion', 'Sin conexión a internet. Revisa el wifi e inténtalo de nuevo.');
const servidorCaido = () => new ErrorAcceso('servidor', 'El servidor no responde. Inténtalo en un momento.');

const conLimite = async <T>(tarea: PromiseLike<T>, ms: number): Promise<T> => {
  let reloj: ReturnType<typeof setTimeout> | undefined;
  const limite = new Promise<never>((_, rechazar) => {
    reloj = setTimeout(() => rechazar(sinConexion()), ms);
  });
  try {
    return await Promise.race([tarea, limite]);
  } finally {
    clearTimeout(reloj);
  }
};

/** Fallo de red o del servidor, y no un rechazo de la sesión. */
const esPasajero = (error: { name?: string; status?: number }): boolean =>
  error.name === 'AuthRetryableFetchError' || !error.status || error.status === 429 || error.status >= 500;

const aRol = ({ id, name, permissions }: FilaRol): Role => {
  const { [ROLE_HOME_PAGE_META_KEY]: homePage, ...niveles } = permissions ?? {};
  const esAdmin = [ROLES.ADMIN, 'administrateur'].includes(name.trim().toLowerCase());
  for (const clave of [SITE_CUSTOMIZER_PERMISSION_KEY, PAYMENTS_PERMISSION_KEY]) {
    if (!(clave in niveles)) niveles[clave] = esAdmin ? 'editor' : 'none';
  }
  return { id, name, homePage, permissions: niveles as Role['permissions'] };
};

const llamar = async (ruta: string, metodo: string, cuerpo?: unknown, token?: string): Promise<{ estado: number; datos: any }> => {
  const corte = new AbortController();
  const reloj = setTimeout(() => corte.abort(), LIMITE);
  try {
    const respuesta = await fetch(`/.netlify/functions/${ruta}`, {
      method: metodo,
      headers: {
        ...(cuerpo === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      ...(cuerpo === undefined ? {} : { body: JSON.stringify(cuerpo) }),
      signal: corte.signal,
    });
    const texto = await respuesta.text();
    try {
      return { estado: respuesta.status, datos: JSON.parse(texto) };
    } catch {
      return { estado: respuesta.ok ? 502 : respuesta.status, datos: {} }; // una página en lugar de la función
    }
  } catch {
    throw sinConexion();
  } finally {
    clearTimeout(reloj);
  }
};

/** Borra la sesión de este aparato aunque no haya internet. */
const olvidarSesion = () => {
  try {
    window.localStorage.removeItem(CASILLA_SESION);
  } catch {
    /* navegador sin almacenamiento */
  }
};

/** Salida en curso: la entrada siguiente la espera, para que no borre la sesión nueva. */
let saliendo: Promise<void> = Promise.resolve();

/** Cierra la sesión de este aparato. Los demás aparatos con el mismo rol siguen abiertos. */
export const salir = (): Promise<void> => {
  saliendo = (async () => {
    try {
      await auth.signOut({ scope: 'local' });
    } catch (error) {
      console.warn('La sesión se cerró solo en este aparato.', error);
    } finally {
      olvidarSesion();
    }
  })();
  return saliendo;
};

/** La sesión leída ya no vale: se cierra, salvo que mientras tanto alguien haya entrado con otra. */
const descartar = async (token: string): Promise<null> => {
  const { data } = await auth.getSession();
  if (data.session?.access_token === token) {
    await salir();
  }
  return null;
};

export const entrar = async (pin: string): Promise<Role> => {
  await saliendo;
  const { estado, datos } = await llamar('acceso', 'POST', { pin });
  if (estado === 401 || estado === 400) {
    throw new ErrorAcceso('codigo', 'PIN invalide');
  }
  if (estado === 429) {
    throw new ErrorAcceso('freno', 'Demasiados intentos. Espera 15 minutos y vuelve a probar.');
  }
  if (estado !== 200 || !datos.access_token || !datos.refresh_token || !datos.role) {
    throw servidorCaido();
  }

  const { data, error } = await auth.setSession({ access_token: datos.access_token, refresh_token: datos.refresh_token });
  if (error || !data.session) {
    throw error && esPasajero(error) && !error.status ? sinConexion() : servidorCaido();
  }

  const rol = aRol(datos.role);
  await logRoleLogin(rol.id, rol.name); // historial de este aparato, para el informe del día
  return rol;
};

/**
 * Rol de la sesión guardada, comprobado y leído en el servidor. `null`: no hay sesión válida.
 * Lanza ErrorAcceso si no se pudo preguntar: en ese caso no se sabe nada y no hay que sacar a nadie.
 */
export const leerRolPropio = async (): Promise<Role | null> => {
  const guardada = await conLimite(auth.getSession(), LIMITE_LECTURA);
  if (guardada.error && esPasajero(guardada.error)) {
    throw sinConexion();
  }
  if (!guardada.data.session) {
    return null;
  }

  const token = guardada.data.session.access_token;
  // La sesión del navegador se puede falsificar: quién es lo dice Supabase Auth, y sus permisos, la base.
  const { data, error } = await conLimite(auth.getUser(token), LIMITE_LECTURA);
  if (error && esPasajero(error)) {
    throw sinConexion();
  }
  const ficha = data.user?.app_metadata;
  if (!data.user || ficha?.personal !== true || ficha.rol_id !== data.user.id) {
    return descartar(token);
  }

  const fila = await conLimite(tabla('roles').select('id, name, permissions').eq('id', data.user.id).maybeSingle<FilaRol>(), LIMITE_LECTURA);
  if (fila.error) {
    throw fila.status ? servidorCaido() : sinConexion();
  }
  if (!fila.data) {
    return descartar(token); // el rol se borró
  }
  return aRol(fila.data);
};

/** Avisa cuando la sesión termina, se renueva o cambia en otra pestaña. Devuelve la función para dejar de escuchar. */
export const alCambiarSesion = (avisar: (cambio: 'fin' | 'renovada' | 'abierta', rolId: string | null) => void): (() => void) => {
  if (typeof auth.onAuthStateChange !== 'function') {
    return () => undefined; // cliente desactivado: faltan las variables de Supabase
  }
  const { data } = auth.onAuthStateChange((evento, sesion) => {
    const cambio = ({ SIGNED_OUT: 'fin', TOKEN_REFRESHED: 'renovada', SIGNED_IN: 'abierta' } as const)[evento as string];
    if (cambio) {
      // Fuera del aviso: el SDK tiene la sesión bloqueada mientras lo da.
      setTimeout(() => avisar(cambio, sesion?.user?.id ?? null), 0);
    }
  });
  return () => data.subscription.unsubscribe();
};

const llamarRoles = async (metodo: string, id?: string, cuerpo?: unknown): Promise<any> => {
  const { data, error } = await conLimite(auth.getSession(), LIMITE_LECTURA);
  if (error && esPasajero(error)) {
    throw sinConexion();
  }
  const { estado, datos } = await llamar(`roles${id ? `?id=${encodeURIComponent(id)}` : ''}`, metodo, cuerpo, data.session?.access_token);
  if (estado !== 200) {
    const motivo = estado === 401 ? 'sin_sesion' : 'servidor';
    throw typeof datos.message === 'string' ? new ErrorAcceso(motivo, datos.message) : servidorCaido();
  }
  return datos.data;
};

const aCuerpo = ({ name, pin, permissions, homePage }: DatosRol) => ({
  name,
  ...(pin ? { pin } : {}),
  permissions: { ...permissions, ...(homePage ? { [ROLE_HOME_PAGE_META_KEY]: homePage } : {}) },
});

export const leerRoles = async (): Promise<Role[]> => ((await llamarRoles('GET')) as FilaRol[]).map(aRol);

export const crearRol = async (datos: DatosRol): Promise<Role> => aRol(await llamarRoles('POST', undefined, aCuerpo(datos)));

/** Sin `pin` (o vacío), el código queda igual. */
export const cambiarRol = async (id: string, datos: DatosRol): Promise<Role> => aRol(await llamarRoles('PATCH', id, aCuerpo(datos)));

export const borrarRol = async (id: string): Promise<void> => {
  await llamarRoles('DELETE', id);
};

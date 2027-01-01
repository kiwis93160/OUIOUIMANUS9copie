// Utilidades de las funciones `acceso` y `roles`. Están fuera de functions/ para que Cloudflare no las publique como direcciones.
// Nunca escribir en los registros un código, una clave, una sesión ni el mensaje de un error de la base (puede citar el código).
import { createClient } from '@supabase/supabase-js';
import type { GoTrueClient, User } from '@supabase/auth-js';
import type { PostgrestClient } from '@supabase/postgrest-js';

/** Variables del proyecto en Cloudflare. */
export type Entorno = { SUPABASE_URL?: string; VITE_SUPABASE_URL?: string; SUPABASE_SERVICE_ROLE_KEY?: string };
/** Lo que Cloudflare entrega a una función. */
export type Peticion = { request: Request; env: Entorno; waitUntil?: (trabajo: Promise<unknown>) => void };
export type FilaRol = { id: string; name: string; permissions: Record<string, string> | null };
export type FilaRolConCodigo = FilaRol & { pin: string };
export type Servicio = { auth: GoTrueClient; from: PostgrestClient<any, any, 'public', any>['from'] };

export const respuesta = (status: number, cuerpo: unknown): Response =>
  new Response(JSON.stringify(cuerpo), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' },
  });

/** Fallo previsto: `etiqueta` es lo único que llega a los registros. */
export class Fallo extends Error {
  constructor(readonly etiqueta: string) {
    super(etiqueta);
  }
}

/** Corta con un 500 sin detalles si la base o Auth responden con un error. */
export const exige = (error: { code?: string; status?: number } | null | undefined, paso: string): void => {
  if (error) throw new Fallo(`${paso} (${error.code || error.status || 'sin respuesta'})`);
};

export const protegida =
  (nombre: string, atender: (peticion: Peticion) => Promise<Response>) =>
  (peticion: Peticion): Promise<Response> => {
    const trabajo = atender(peticion).catch((error: unknown) => {
      console.error(`[${nombre}]`, error instanceof Fallo ? error.etiqueta : error instanceof Error ? error.name : 'error');
      return respuesta(500, { message: 'El servidor no respondió bien. Inténtalo otra vez.' });
    });
    // Si el aparato se desconecta, Cloudflare corta la función: así termina lo empezado (guardar un código y cerrar las sesiones).
    peticion.waitUntil?.(trabajo);
    return trabajo;
  };

/** Cliente con la clave secreta (`sb_secret_…`, o la antigua `service_role`). Uno nuevo por uso: guarda en memoria la sesión que abre. */
export const servicio = (env: Entorno): Servicio => {
  const url = env.SUPABASE_URL || env.VITE_SUPABASE_URL;
  const clave = env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url) throw new Fallo('falta la variable VITE_SUPABASE_URL');
  if (!clave) throw new Fallo('falta la variable SUPABASE_SERVICE_ROLE_KEY');
  return createClient(url.trim().replace(/\/+$/, ''), clave.trim(), {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  }) as unknown as Servicio;
};

/** Un navegador siempre envía `Origin` al escribir: tiene que ser este mismo sitio. */
export const mismoOrigen = ({ request }: Peticion): boolean => {
  const origen = request.headers.get('origin');
  return origen ? origen === new URL(request.url).origin : request.method === 'GET';
};

const CUERPO_MAXIMO = 20_000; // bytes: un rol con todos sus permisos ocupa menos de mil

export const leerCuerpo = async ({ request }: Peticion): Promise<Record<string, unknown>> => {
  try {
    const lector = request.body?.getReader();
    const letras = new TextDecoder();
    let texto = '';
    for (let bytes = 0, parte = await lector?.read(); parte && !parte.done; parte = await lector?.read()) {
      bytes += parte.value.byteLength;
      if (bytes > CUERPO_MAXIMO) {
        await lector?.cancel();
        return {};
      }
      texto += letras.decode(parte.value, { stream: true });
    }
    const dato: unknown = JSON.parse(texto + letras.decode());
    return dato && typeof dato === 'object' && !Array.isArray(dato) ? (dato as Record<string, unknown>) : {};
  } catch {
    return {};
  }
};

export const esCodigo = (valor: unknown): valor is string => typeof valor === 'string' && /^\d{6}$/.test(valor);

/** 000000, 121212, 123123, 123456, 987654… : lo primero que alguien prueba. */
export const esCodigoFacil = (codigo: string): boolean =>
  /^(\d{1,3})\1+$/.test(codigo) || '01234567890'.includes(codigo) || '09876543210'.includes(codigo);

/** Los códigos se comparan aquí y no con un filtro `?pin=eq.…`, que quedaría escrito en los registros de Supabase. */
export const mismoCodigo = (a: string, b: string): boolean => {
  // Recorre siempre todo: el tiempo de respuesta no dice cuántos números van bien.
  let distinto = a.length ^ b.length;
  for (let i = 0; i < b.length; i += 1) distinto |= (a.charCodeAt(i) || 0) ^ b.charCodeAt(i);
  return distinto === 0;
};

/** Puede administrar los roles. Misma regla que withSiteCustomizerPermission (services/api.ts) y privado.puede (v3_seguridad.sql). */
export const puedeSitio = (rol: FilaRol): boolean => {
  const permiso = rol.permissions?.['/site-customizer'];
  return permiso ? permiso === 'editor' : ['admin', 'administrateur'].includes((rol.name ?? '').trim().toLowerCase());
};

/**
 * La cuenta de Auth de un rol lleva el mismo identificador que el rol. Su correo es al azar y no existe:
 * nadie puede registrarlo antes desde fuera para quedarse con la cuenta.
 */
export const cuentaDeRol = async (db: Servicio, rol: FilaRol): Promise<User> => {
  const ficha = { personal: true, rol_id: rol.id };
  const buscar = async () => {
    const { data, error } = await db.auth.admin.getUserById(rol.id);
    if (error && error.status !== 404) exige(error, 'buscar la cuenta');
    return data.user;
  };
  let cuenta = await buscar();
  if (!cuenta) {
    const nueva = { id: rol.id, email: `rol-${crypto.randomUUID()}@equipo.invalid`, email_confirm: true, app_metadata: ficha };
    const { data, error } = await db.auth.admin.createUser(nueva);
    // Dos tabletas a la vez: la otra la acaba de crear.
    cuenta = data.user ?? (await buscar());
    if (!cuenta) exige(error ?? {}, 'crear la cuenta');
  }
  if (cuenta && (cuenta.app_metadata?.personal !== true || cuenta.app_metadata?.rol_id !== rol.id)) {
    exige((await db.auth.admin.updateUserById(rol.id, { app_metadata: ficha })).error, 'marcar la cuenta');
  }
  return cuenta as User;
};

/** Rol de la sesión enviada en Authorization, comprobado en Auth y leído ahora en la base. */
export const rolDeLaSesion = async (db: Servicio, autorizacion?: string): Promise<{ rol: FilaRol; token: string } | null> => {
  const token = /^Bearer (\S+)$/i.exec(autorizacion ?? '')?.[1];
  if (!token) return null;
  const { data, error } = await db.auth.getUser(token);
  if (error && (!error.status || error.status >= 500 || error.status === 429)) exige(error, 'comprobar la sesión');
  const usuario = data.user;
  if (!usuario || usuario.app_metadata?.personal !== true || usuario.app_metadata?.rol_id !== usuario.id) return null;
  const fila = await db.from('roles').select('id, name, permissions').eq('id', usuario.id).maybeSingle<FilaRol>();
  exige(fila.error, 'leer el rol');
  return fila.data ? { rol: fila.data, token } : null;
};

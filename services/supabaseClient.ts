import { createClient } from '@supabase/supabase-js';
import { createClient as createFallbackClient } from '../stubs/supabase-js';

const normalizeSupabaseUrl = (rawUrl: string): string => {
  try {
    const parsed = new URL(rawUrl);
    const sanitizedPath = parsed.pathname.replace(/\/+$/, '');

    if (sanitizedPath && sanitizedPath !== '/') {
      const invalidSegment = sanitizedPath === '' ? '/' : sanitizedPath;
      throw new Error(
        `VITE_SUPABASE_URL must point to the project root (e.g. https://xxxx.supabase.co). Remove the path "${invalidSegment}" to avoid cross-origin errors.`,
      );
    }

    return parsed.origin;
  } catch (error) {
    const details = error instanceof Error ? ` ${error.message}` : '';
    throw new Error(`Invalid VITE_SUPABASE_URL provided.${details}`.trim());
  }
};

type SupabaseClient = ReturnType<typeof createClient>;

const createDisabledClient = (): SupabaseClient => {
  return createFallbackClient() as SupabaseClient;
};

/** Casilla del navegador donde queda la sesión del equipo. */
export const CASILLA_SESION = 'ouioui-equipo-sesion';

const LIMITE_AUTH = 12_000;

/**
 * Las peticiones a Auth tienen un tiempo máximo: el SDK bloquea todas las demás mientras renueva la sesión, y
 * con un wifi que no contesta la pantalla quedaría congelada.
 * Al renovar, un fallo pasajero del servidor (429, 5xx) se presenta como 503: con cualquier otro número el SDK
 * borraría una sesión que todavía es válida y sacaría a la persona en pleno servicio.
 */
const fetchDelEquipo: typeof fetch = async (entrada, opciones) => {
  const url = typeof entrada === 'string' ? entrada : entrada instanceof URL ? entrada.href : entrada.url;
  if (!url.includes('/auth/v1/')) {
    return fetch(entrada, opciones);
  }

  const corte = new AbortController();
  const reloj = setTimeout(() => corte.abort(), LIMITE_AUTH);
  try {
    const respuesta = await fetch(entrada, { ...opciones, signal: corte.signal });
    const pasajero = respuesta.status === 429 || respuesta.status >= 500;
    return pasajero && url.includes('grant_type=refresh_token') ? new Response(null, { status: 503 }) : respuesta;
  } finally {
    clearTimeout(reloj);
  }
};

let supabaseClient: SupabaseClient;
let supabaseConfigured = true;

try {
  const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
  const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

  if (!url || !anonKey) {
    const missingVars = [
      !url ? 'VITE_SUPABASE_URL' : null,
      !anonKey ? 'VITE_SUPABASE_ANON_KEY' : null,
    ].filter(Boolean);

    throw new Error(`Missing Supabase environment variables: ${missingVars.join(', ')}`);
  }

  const normalizedUrl = normalizeSupabaseUrl(url);

  supabaseClient = createClient(normalizedUrl, anonKey, {
    // El tiempo real sigue solo a la sesión: el SDK envía cada token renovado a los canales abiertos.
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: false,
      storageKey: CASILLA_SESION,
    },
    global: { fetch: fetchDelEquipo },
  });
} catch (error) {
  supabaseConfigured = false;

  const reason =
    error instanceof Error
      ? error.message
      : 'Unknown error while creating the Supabase client.';

  console.warn(
    'Supabase client disabled. Falling back to the offline stub. Operations depending on Supabase will fail until the environment is configured.',
    reason,
  );

  supabaseClient = createDisabledClient();
}

export const supabase = supabaseClient;
export const isSupabaseReady = supabaseConfigured;

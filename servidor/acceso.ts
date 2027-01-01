// POST { pin }: comprueba el código del personal en el servidor y abre una sesión de Supabase Auth.
import {
  cuentaDeRol, esCodigo, exige, Fallo, leerCuerpo, mismoCodigo, mismoOrigen, protegida, respuesta, servicio,
  type Entorno, type FilaRol, type FilaRolConCodigo, type Peticion, type Servicio,
} from './equipo';

const MINUTO = 60_000;
const DIA = 24 * 60 * MINUTO;
/*
 * Frenos. Un sitio donde ya entró alguien del equipo (la red del restaurante) tiene más margen y no depende
 * del tope general: así, un ataque desde fuera no deja al personal sin entrar.
 */
const FALLOS_POR_ORIGEN = 5;
const FALLOS_ORIGEN_CONOCIDO = 10;
const FALLOS_DE_TODOS = 40;
const FALLOS_DE_TODOS_AL_DIA = 200;
const MEMORIA = 30 * DIA;

/** Dirección que pone Cloudflare (el visitante no la puede inventar). En IPv6, la red completa: cada aparato cambia el final. */
const origenDe = ({ request }: Peticion): string => {
  const ip = (request.headers.get('cf-connecting-ip') ?? '').trim().toLowerCase();
  if (!ip) throw new Fallo('falta la dirección del visitante'); // sin ella, todos compartirían el mismo freno
  if (!ip.includes(':') || ip.includes('.')) return ip;
  const [inicio = '', final] = ip.split('::');
  const grupos = inicio.split(':').filter(Boolean);
  if (final !== undefined) while (grupos.length < 8 - final.split(':').filter(Boolean).length) grupos.push('0');
  return `${grupos.slice(0, 4).map(g => g.replace(/^0+(?=.)/, '')).join(':')}::/64`;
};

const frenado = async (db: Servicio, origen: string): Promise<{ alto: boolean; conocido: boolean }> => {
  const desde = (ms: number) => new Date(Date.now() - ms).toISOString();
  const contar = () => db.from('intentos_acceso').select('id', { count: 'exact', head: true });
  const fallos = (ms: number) => contar().not('origen', 'like', 'bien:%').gte('creado', desde(ms));
  const [propios, todos, hoy, entradas] = await Promise.all([
    contar().eq('origen', origen).gte('creado', desde(15 * MINUTO)),
    fallos(15 * MINUTO),
    fallos(DIA),
    contar().eq('origen', `bien:${origen}`).gte('creado', desde(MEMORIA)),
  ]);
  for (const r of [propios, todos, hoy, entradas]) {
    exige(r.error, 'contar intentos');
    if (r.count === null) throw new Fallo('contar intentos (sin respuesta)');
  }
  const conocido = (entradas.count ?? 0) > 0;
  const alto = conocido
    ? (propios.count ?? 0) > FALLOS_ORIGEN_CONOCIDO
    : (propios.count ?? 0) > FALLOS_POR_ORIGEN || (todos.count ?? 0) > FALLOS_DE_TODOS || (hoy.count ?? 0) > FALLOS_DE_TODOS_AL_DIA;
  return { alto, conocido };
};

/** Enlace de entrada generado y gastado aquí mismo: no se envía ningún correo ni hay contraseña que guardar. */
const abrirSesion = async (db: Servicio, env: Entorno, rol: FilaRol) => {
  const { email } = await cuentaDeRol(db, rol);
  // Cada enlace nuevo anula el anterior: si dos tabletas entran a la vez con el mismo rol, se repite.
  for (let vuelta = 0; vuelta < 4; vuelta += 1) {
    const enlace = await db.auth.admin.generateLink({ type: 'magiclink', email: email ?? '' });
    exige(enlace.error, 'preparar la sesión');
    const { data } = await servicio(env).auth.verifyOtp({ type: 'magiclink', token_hash: enlace.data.properties?.hashed_token ?? '' });
    if (data.session && data.user?.id === rol.id) return data.session;
    await new Promise(seguir => setTimeout(seguir, 100 + Math.random() * 300));
  }
  throw new Fallo('abrir la sesión');
};

export const atender = protegida('acceso', async peticion => {
  if (peticion.request.method !== 'POST') return respuesta(405, { message: 'Método no permitido' });
  if (!mismoOrigen(peticion)) return respuesta(403, { message: 'Origen no permitido' });
  const { pin } = await leerCuerpo(peticion);
  if (!esCodigo(pin)) return respuesta(400, { message: 'El código tiene 6 números' });

  const db = servicio(peticion.env);
  const origen = origenDe(peticion);
  // El intento se anota ANTES de contar: muchas peticiones a la vez no se saltan el freno.
  const intento = await db.from('intentos_acceso').insert({ origen }).select('id').single<{ id: number }>();
  exige(intento.error, 'anotar el intento');
  const olvidarIntento = async () => {
    exige((await db.from('intentos_acceso').delete().eq('id', intento.data?.id)).error, 'quitar el intento');
  };

  const { alto, conocido } = await frenado(db, origen);
  if (alto) {
    await olvidarIntento(); // insistir no alarga la espera
    return respuesta(429, { message: 'Demasiados intentos. Espera 15 minutos.' });
  }

  const roles = await db.from('roles').select('id, name, permissions, pin').returns<FilaRolConCodigo[]>();
  exige(roles.error, 'leer los roles');
  const rol = (roles.data ?? []).filter(r => mismoCodigo(r.pin, pin))[0];
  if (!rol) return respuesta(401, { message: 'PIN invalide' });

  await olvidarIntento();
  const { access_token, refresh_token } = await abrirSesion(db, peticion.env, rol);
  if (!conocido) {
    exige((await db.from('intentos_acceso').delete().lt('creado', new Date(Date.now() - MEMORIA).toISOString())).error, 'limpiar intentos');
    exige((await db.from('intentos_acceso').insert({ origen: `bien:${origen}` })).error, 'anotar la entrada');
  }
  return respuesta(200, { access_token, refresh_token, role: { id: rol.id, name: rol.name, permissions: rol.permissions } });
});

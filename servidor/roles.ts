// Administración de roles y códigos, solo para quien puede personalizar el sitio. Nunca devuelve un código.
// GET: lista. POST: crear. PATCH ?id=: cambiar (sin `pin`, el código queda igual). DELETE ?id=: borrar.
import {
  esCodigo, esCodigoFacil, exige, leerCuerpo, mismoCodigo, mismoOrigen, protegida, puedeSitio, respuesta, rolDeLaSesion, servicio,
  type FilaRol, type FilaRolConCodigo, type Servicio,
} from './equipo';

const COLUMNAS = 'id, name, permissions';
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const PAGINA_DE_INICIO = '__home_page'; // ROLE_HOME_PAGE_META_KEY en constants

const leerPermisos = (valor: unknown): Record<string, string> | null => {
  if (!valor || typeof valor !== 'object' || Array.isArray(valor)) return null;
  const pares = Object.entries(valor);
  const bien = pares.length <= 60 && pares.every(([clave, nivel]) =>
    clave.length <= 80 && typeof nivel === 'string'
    && (clave === PAGINA_DE_INICIO ? /^\/[\w/-]{0,79}$/.test(nivel) : ['editor', 'readonly', 'none'].includes(nivel)));
  return bien ? (valor as Record<string, string>) : null;
};

const cerrarSesiones = async (db: Servicio, rolId: string) => {
  const { error } = await db.auth.admin.deleteUser(rolId); // se crea otra vez en la próxima entrada
  if (error && error.status !== 404) exige(error, 'cerrar las sesiones del rol');
};

export const atender = protegida('roles', async peticion => {
  if (!mismoOrigen(peticion)) return respuesta(403, { message: 'Origen no permitido' });
  const db = servicio(peticion.env);
  const sesion = await rolDeLaSesion(db, peticion.request.headers.get('authorization') ?? undefined);
  if (!sesion) return respuesta(401, { message: 'Tu sesión terminó. Ingresa otra vez.' });
  if (!puedeSitio(sesion.rol)) return respuesta(403, { message: 'Tu rol no puede administrar los roles.' });

  const metodo = peticion.request.method;
  if (metodo === 'GET') {
    const { data, error } = await db.from('roles').select(COLUMNAS).order('name');
    exige(error, 'listar los roles');
    return respuesta(200, { data });
  }

  const id = new URL(peticion.request.url).searchParams.get('id')?.toLowerCase() ?? '';
  if (!['POST', 'PATCH', 'DELETE'].includes(metodo)) return respuesta(405, { message: 'Método no permitido' });
  const actuales = await db.from('roles').select(`${COLUMNAS}, pin`).returns<FilaRolConCodigo[]>();
  exige(actuales.error, 'leer los roles');
  const todos = actuales.data ?? [];
  const rol = metodo === 'POST' ? undefined : todos.find(r => r.id === id);
  if (metodo !== 'POST' && (!UUID.test(id) || !rol)) return respuesta(404, { message: 'Ese rol ya no existe.' });
  const propio = id === sesion.rol.id;
  /** ¿Queda alguien que pueda entrar y administrar los roles si este rol pasa a ser `futuro` (o se borra)? */
  const quedaAdministrador = (futuro?: FilaRolConCodigo) =>
    [...todos.filter(r => r.id !== id), ...(futuro ? [futuro] : [])].some(r => puedeSitio(r) && esCodigo(r.pin));

  if (metodo === 'DELETE') {
    if (propio) return respuesta(400, { message: 'No puedes borrar tu propio rol.' });
    if (!quedaAdministrador()) return respuesta(400, { message: 'Tiene que quedar un administrador.' });
    exige((await db.from('roles').delete().eq('id', id)).error, 'borrar el rol');
    await cerrarSesiones(db, id);
    return respuesta(200, {});
  }

  const entrada = await leerCuerpo(peticion);
  const cambios: { name?: string; pin?: string; permissions?: Record<string, string> } = {};
  if (entrada.name !== undefined) {
    const nombre = typeof entrada.name === 'string' ? entrada.name.trim() : '';
    if (!nombre || nombre.length > 60) return respuesta(400, { message: 'Escribe un nombre de 1 a 60 letras.' });
    cambios.name = nombre;
  }
  if (entrada.permissions !== undefined) {
    const permisos = leerPermisos(entrada.permissions);
    if (!permisos) return respuesta(400, { message: 'Los permisos no son válidos.' });
    cambios.permissions = permisos;
  }
  if (entrada.pin !== undefined && entrada.pin !== '') {
    const { pin } = entrada;
    if (!esCodigo(pin)) return respuesta(400, { message: 'El código tiene 6 números.' });
    if (esCodigoFacil(pin)) return respuesta(400, { message: 'Ese código es muy fácil de adivinar. Elige otro.' });
    if (todos.some(r => r.id !== id && mismoCodigo(r.pin, pin))) return respuesta(409, { message: 'Ese código ya se usa. Elige otro.' });
    cambios.pin = pin; // aunque sea el mismo: guardarlo otra vez cierra las sesiones, por si la primera vez se cortó
  }

  if (metodo === 'POST' && (!cambios.name || !cambios.pin)) return respuesta(400, { message: 'Faltan el nombre o el código.' });
  if (rol) {
    const futuro = { ...rol, ...cambios };
    if (propio && !puedeSitio(futuro)) return respuesta(400, { message: 'No puedes quitarte el permiso de administrar.' });
    if (!quedaAdministrador(futuro)) return respuesta(400, { message: 'Tiene que quedar un administrador.' });
    if (!Object.keys(cambios).length) return respuesta(200, { data: { id: rol.id, name: rol.name, permissions: rol.permissions } });
  }

  const consulta = rol ? db.from('roles').update(cambios).eq('id', id) : db.from('roles').insert({ permissions: {}, ...cambios });
  const { data, error } = await consulta.select(COLUMNAS).single<FilaRol>();
  if (error?.code === '23505') return respuesta(409, { message: 'Ese código ya se usa. Elige otro.' });
  exige(error, 'guardar el rol');

  // Código guardado: los aparatos que entraron con el anterior tienen que volver a entrar.
  // Los permisos no lo necesitan: la base los lee en cada consulta.
  if (rol && cambios.pin) {
    if (propio) exige((await db.auth.admin.signOut(sesion.token, 'others')).error, 'cerrar las otras sesiones');
    else await cerrarSesiones(db, id);
  }
  return respuesta(200, { data });
});

import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { onRequest as acceso } from '../functions/api/acceso';
import { onRequest as roles } from '../functions/api/roles';
import configuracion from '../vite.config';

const SITIO = 'https://sitio.test';
const leer = (archivo: string) => readFileSync(new URL(`../${archivo}`, import.meta.url), 'utf8');
const pide = (ruta: string, { metodo = 'POST', origen = SITIO, cuerpo = '{"pin":"482915"}', ip = '203.0.113.7' } = {}) =>
  new Request(`${SITIO}/api/${ruta}`, {
    method: metodo,
    headers: { ...(origen ? { origin: origen } : {}), 'cf-connecting-ip': ip },
    ...(metodo === 'GET' ? {} : { body: cuerpo }),
  });
const env = { VITE_SUPABASE_URL: 'https://base.test', SUPABASE_SERVICE_ROLE_KEY: 'clave-de-prueba' };

describe('funciones en Cloudflare', () => {
  afterEach(() => vi.restoreAllMocks());

  it('se niegan a otro sitio, a otro método y a un código mal escrito, sin llamar a la base', async () => {
    const red = vi.spyOn(globalThis, 'fetch');
    expect((await acceso({ request: pide('acceso', { metodo: 'GET' }), env })).status).toBe(405);
    expect((await acceso({ request: pide('acceso', { origen: 'https://otro.test' }), env })).status).toBe(403);
    expect((await acceso({ request: pide('acceso', { origen: '' }), env })).status).toBe(403);
    expect((await acceso({ request: pide('acceso', { cuerpo: '{"pin":"12"}' }), env })).status).toBe(400);
    expect((await roles({ request: pide('roles', { origen: 'https://otro.test' }), env })).status).toBe(403);
    expect(red).not.toHaveBeenCalled();
  });

  it('sin la clave secreta responden 500 sin contar el motivo al visitante', async () => {
    const registro = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const r = await acceso({ request: pide('acceso'), env: { VITE_SUPABASE_URL: env.VITE_SUPABASE_URL } });
    expect(r.status).toBe(500);
    expect(r.headers.get('cache-control')).toBe('no-store');
    expect(await r.text()).not.toMatch(/SUPABASE/);
    expect(registro.mock.calls.flat().join(' ')).toContain('SUPABASE_SERVICE_ROLE_KEY');
  });

  it('cuentan los intentos por la dirección que pone Cloudflare', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const enviado: string[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, opciones) => {
      enviado.push(String(opciones?.body ?? ''));
      return new Response('{"message":"no"}', { status: 500 });
    });
    await acceso({ request: pide('acceso', { ip: '2001:db8:0:7::9' }), env });
    expect(enviado[0]).toContain('2001:db8:0:7::/64');
  });

  it('sin esa dirección no dejan pasar: todos compartirían el mismo freno', async () => {
    const registro = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const red = vi.spyOn(globalThis, 'fetch');
    expect((await acceso({ request: pide('acceso', { ip: '' }), env })).status).toBe(500);
    expect(registro.mock.calls.flat().join(' ')).toContain('dirección del visitante');
    expect(red).not.toHaveBeenCalled();
  });

  it('terminan lo empezado aunque el aparato se desconecte', async () => {
    for (const [nombre, funcion] of [['acceso', acceso], ['roles', roles]] as const) {
      const waitUntil = vi.fn<(trabajo: Promise<unknown>) => void>();
      const respuesta = await funcion({ request: pide(nombre, { origen: 'https://otro.test' }), env, waitUntil });
      expect(waitUntil, nombre).toHaveBeenCalledTimes(1);
      expect(await waitUntil.mock.calls[0]?.[0]).toBe(respuesta);
    }
  });

  it('no leen un envío enorme', async () => {
    const red = vi.spyOn(globalThis, 'fetch');
    const cuerpo = JSON.stringify({ pin: '482915', relleno: 'x'.repeat(50_000) });
    expect((await acceso({ request: pide('acceso', { cuerpo }), env })).status).toBe(400);
    expect(red).not.toHaveBeenCalled();
  });
});

describe('construcción en Cloudflare', () => {
  afterEach(() => vi.unstubAllEnvs());
  const jwt = (role: string) => ['{"alg":"HS256"}', JSON.stringify({ role }), 'firma'].map(t => Buffer.from(t).toString('base64url')).join('.');
  const construye = (clave: string) => {
    vi.stubEnv('CF_PAGES', '1');
    const control = (configuracion.plugins ?? []).flat().find(p => p && 'name' in p && p.name === 'check-env') as unknown as { configResolved: (c: unknown) => void };
    return () => control.configResolved({ env: { VITE_SUPABASE_URL: 'x', VITE_SUPABASE_ANON_KEY: clave, VITE_CLOUDINARY_CLOUD_NAME: 'x', VITE_CLOUDINARY_UPLOAD_PRESET: 'x' } });
  };

  it('se detiene si una clave secreta, nueva o antigua, está en una variable pública', () => {
    expect(construye('sb_secret_prueba')).toThrow('VITE_SUPABASE_ANON_KEY');
    expect(construye(jwt('service_role'))).toThrow('VITE_SUPABASE_ANON_KEY');
  });

  it('acepta la clave pública, nueva o antigua', () => {
    expect(construye('sb_publishable_prueba')).not.toThrow();
    expect(construye(jwt('anon'))).not.toThrow();
  });
});

describe('direcciones en Cloudflare', () => {
  const reglas = leer('public/_redirects').split(/\r?\n/).filter(l => l.trim() && !l.startsWith('#')).map(l => l.trim().split(/\s+/));
  const regla = (origen: string) => reglas.find(r => r[0] === origen);

  it('cada pantalla del equipo abre la aplicación', () => {
    const lista = /STAFF_PATHS = \[([^\]]+)\]/.exec(leer('vite.config.ts'))?.[1] ?? '';
    const pantallas = [...lista.matchAll(/'([^']+)'/g)].map(m => m[1] as string);
    expect(pantallas).toContain('/login');
    for (const p of [...pantallas, ...pantallas.map(x => `${x}/`), '/commande/*']) expect(regla(p), p).toEqual([p, '/app', '200']);
  });

  it('la dirección vieja de pedidos lleva a la página del cliente', () => {
    for (const p of ['/commande-client', '/commande-client/']) expect(regla(p), p).toEqual([p, '/', '301']);
  });

  it('no hay regla general: Cloudflare ya sirve la página del cliente y avisaría de un bucle', () => {
    expect(regla('/*')).toBeUndefined();
  });

  it('protege las páginas y guarda las imágenes', () => {
    const cabeceras = leer('public/_headers');
    for (const c of ['X-Content-Type-Options: nosniff', 'X-Frame-Options: SAMEORIGIN', 'Referrer-Policy: strict-origin-when-cross-origin']) expect(cabeceras).toContain(c);
    expect(cabeceras).toMatch(/\/cliente\/\*\r?\n\s+Cache-Control: public, max-age=604800/);
  });
});

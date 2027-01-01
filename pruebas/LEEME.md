# Ensayos

Todo se hace contra una base simulada en memoria, en 127.0.0.1. Nada toca la base real.

**Todo de una vez:** `python pruebas/todo.py` (dos filas a la vez, unos 3 minutos y medio). Con palabras, solo esos: `python pruebas/todo.py retirar sql`.
Resumen BIEN o MAL por ensayo; el detalle y las capturas quedan en `D:/CLAUDE-temp/ensayos-v3/`.

| Orden | Para qué |
|---|---|
| `node pruebas/base-simulada.mjs` | base simulada en el puerto 54329. Opciones: `--carta-v3`, `--sin-selected-extras`, `--puerto=` |
| `node pruebas/construir.mjs --servir` | construye el sitio con `env.pruebas` (fuera de `dist/`) y lo sirve en 4173 |
| `python pruebas/recorrido.py http://127.0.0.1:4173` | ANTERIOR a los permisos por rol: ya no pasa. Usar `acceso/recorrido-pedido.py` |
| `node pruebas/comprobar-base.mjs` | `services/api.ts` y `cliente/base.js` reales contra la base simulada |
| `node pruebas/promociones/probar-js.mjs` | cálculo de promociones: `casos.json` y pedidos al azar contra `cliente/cuentas.js` |
| `node pruebas/promociones/probar-sql.mjs` | ejecuta las migraciones v3 en un Postgres en memoria (PGlite, fuera del proyecto: variable `PGLITE_DIR`) y prueba pedidos, promociones, accesos y retorno atrás |

La base simulada responde también a `rpc/crear_pedido`, `rpc/validar_codigo`, `rpc/promociones_publicas` y `rpc/leer_pedido`
(`funciones-simuladas.mjs`). Con `--carta-v3` trae las cuatro promociones de salida.

## Con las migraciones y los permisos de verdad

`node pruebas/acceso/servir.mjs` levanta el sitio completo sobre un Postgres en memoria (PGlite) con todas las migraciones v3:
sitio en 5220, órdenes del ensayo en 5221 (consultas SQL, apagar con `{"salir":true}`), Supabase de ensayo en 54380.
Con la variable `TANDA=1`, `2`… los puertos cambian (5230/5231/54381, 5240/5241/54382…): así dos ensayos corren a la vez sin molestarse.
`rest-pg.mjs` hace de PostgREST y avisa los cambios en tiempo real. Los códigos de cada rol se crean en cada arranque y quedan en `ensayo.json`.

| Orden | Para qué |
|---|---|
| `node pruebas/acceso/probar-funciones.mjs` | entrada, códigos y funciones `/api/acceso` y `/api/roles` |
| `node pruebas/acceso/probar-direcciones.mjs` | cada dirección del sitio abre la página correcta (solo con `WRANGLER_DIR`) |
| `node pruebas/acceso/probar-caja.mjs` | la caja con el rol Mesero contra las reglas de la base, y las trampas rechazadas |
| `python pruebas/acceso/recorrido-acceso.py` | entrada del personal en Chrome (con `servir.mjs` encendido) |
| `python pruebas/acceso/recorrido-roles.py` | qué ve y qué puede hacer cada rol, en pantalla y contra la base |
| `python pruebas/acceso/recorrido-retirar.py` | quitar un plato ya enviado: el Mesero solo antes de que la cocina empiece, el Admin siempre, y el aviso «ANULADO» en la cocina |
| `python pruebas/acceso/recorrido-pedido.py` | pedido completo: cliente, pago confirmado por el Admin, cocina, entrega (vacía los pedidos antes) |
| `python pruebas/acceso/recorrido-rechazo.py` | el Admin rechaza un pedido en línea (existencias, aviso al cliente) y el sonido de los pedidos nuevos (vacía los pedidos antes) |
| `python pruebas/acceso/recorrido-nuevo-rol.py` | el Admin crea un rol, el rol entra con su código y se elimina |

Para trabajar con `vite` en desarrollo, pasar las variables de `env.pruebas` en el entorno.

## Códigos inventados (solo base simulada)

| Rol | Código | Página |
|---|---|---|
| Admin | 100001 | todas |
| Mesero | 200002 | /ventes, /para-llevar ; mira /cocina |
| Cocina | 300003 | /cocina ; mira /ventes |
| Caja | 400004 | /para-llevar, /dashboard, /ventes, /resume-ventes |

La base simulada no tiene tiempo real (websocket): las pantallas se actualizan al recargar o por sondeo.
`GET /__estado` muestra las tablas, los envíos y las peticiones rechazadas; `POST /__reset` la reinicia.

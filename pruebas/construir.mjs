// Construye el sitio contra la base simulada (valores de env.pruebas), fuera de dist/.
// Uso: node pruebas/construir.mjs [--servir] [--puerto=4173] [--puerto-base=54329] [--salida=D:/CLAUDE-temp/ouioui-pruebas/dist]
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { build, preview } from 'vite';

const args = process.argv.slice(2);
const opcion = (nombre, defecto) => args.find(a => a.startsWith(`--${nombre}=`))?.split('=')[1] ?? defecto;
const raiz = fileURLToPath(new URL('..', import.meta.url));
const salida = opcion('salida', 'D:/CLAUDE-temp/ouioui-pruebas/dist');
const puertoBase = opcion('puerto-base', '54329');

// Las variables ya presentes en el entorno tienen prioridad sobre cualquier archivo .env.
for (const linea of readFileSync(new URL('./env.pruebas', import.meta.url), 'utf8').split(/\r?\n/)) {
  const m = linea.match(/^(\w+)=(.*)$/);
  if (m) process.env[m[1]] = m[2].replace(':54329', `:${puertoBase}`);
}

const comun = { root: raiz, configFile: `${raiz}vite.config.ts`, envDir: fileURLToPath(new URL('.', import.meta.url)) };
await build({ ...comun, build: { outDir: salida, emptyOutDir: true } });
if (args.includes('--servir')) {
  const servidor = await preview({ ...comun, build: { outDir: salida }, preview: { host: '127.0.0.1', port: Number(opcion('puerto', 4173)), strictPort: true } });
  servidor.printUrls();
}

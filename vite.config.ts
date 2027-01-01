import { fileURLToPath } from 'node:url';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

// Adresses de l'application du personnel (mêmes règles que public/_redirects).
const STAFF_PATHS = [
  '/login',
  '/dashboard',
  '/ventes',
  '/cocina',
  '/para-llevar',
  '/produits',
  '/ingredients',
  '/promotions',
  '/resume-ventes',
  '/site-customizer',
];

const rewrite = (req: IncomingMessage, res: ServerResponse, next: () => void) => {
  const [rawPath = '/', query] = (req.url ?? '/').split('?');
  const path = rawPath.length > 1 ? rawPath.replace(/\/+$/, '') : rawPath;
  const suffix = query === undefined ? '' : `?${query}`;

  if (path === '/commande-client') {
    res.statusCode = 301;
    res.setHeader('Location', `/${suffix}`);
    res.end();
    return;
  }

  if (STAFF_PATHS.includes(path) || path.startsWith('/commande/')) {
    req.url = `/app.html${suffix}`;
  }

  next();
};

const staffRoutes = (): Plugin => ({
  name: 'staff-routes',
  configureServer(server) {
    server.middlewares.use(rewrite);
  },
  configurePreviewServer(server) {
    server.middlewares.use(rewrite);
  },
});

/** Clé secrète de Supabase, nouvelle (`sb_secret_…`) ou ancienne (jeton dont le rôle est `service_role`). */
const isSecretKey = (value: unknown): boolean => {
  const key = String(value).trim();
  if (key.startsWith('sb_secret_')) return true;
  try {
    return JSON.parse(Buffer.from(key.split('.')[1] ?? '', 'base64url').toString()).role === 'service_role';
  } catch {
    return false;
  }
};

// Chez Cloudflare, une variable absente donnerait un site publié mais mort : la construction s'arrête et la nomme.
const checkEnv = (): Plugin => ({
  name: 'check-env',
  apply: 'build',
  configResolved({ env }) {
    if (process.env.CF_PAGES !== '1') return;
    const missing = ['VITE_SUPABASE_URL', 'VITE_SUPABASE_ANON_KEY', 'VITE_CLOUDINARY_CLOUD_NAME', 'VITE_CLOUDINARY_UPLOAD_PRESET'].filter(name => !env[name]?.trim());
    if (missing.length) throw new Error(`Variables absentes chez Cloudflare : ${missing.join(', ')}`);
    // Tout ce qui commence par VITE_ est lisible par n'importe quel visiteur.
    const secret = Object.keys(env).filter(name => isSecretKey(env[name]));
    if (secret.length) throw new Error(`Clé secrète dans une variable publique : ${secret.join(', ')}`);
  },
});

const VENDOR_CHUNKS: Record<string, string[]> = {
  'react-vendor': ['react', 'react-dom', 'react-router', 'react-router-dom', 'scheduler'],
  'chart-vendor': ['recharts'],
  'supabase-vendor': ['@supabase'],
};

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [react(), staffRoutes(), checkEnv()],
  build: {
    rollupOptions: {
      input: {
        main: fileURLToPath(new URL('./index.html', import.meta.url)),
        app: fileURLToPath(new URL('./app.html', import.meta.url)),
      },
      output: {
        // Forme fonction : les aides de Vite et Rollup ne doivent pas tomber dans un bloc
        // « vendor », sinon la page client chargerait React.
        manualChunks(id) {
          if (id.includes('vite/preload-helper') || id.includes('vite/modulepreload-polyfill') || id.includes('commonjsHelpers')) {
            return 'helpers';
          }
          const normalized = id.replace(/\\/g, '/');
          return Object.keys(VENDOR_CHUNKS).find(chunk =>
            VENDOR_CHUNKS[chunk]?.some(name => normalized.includes(`/node_modules/${name}/`)),
          );
        },
      },
    },
    chunkSizeWarningLimit: 1000,
    sourcemap: false,
  },
});

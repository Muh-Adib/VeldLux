import { createReadStream, existsSync, statSync } from 'node:fs';
import { extname, resolve } from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const MIME_MAP: Record<string, string> = {
  '.fbx': 'application/octet-stream',
  '.glb': 'model/gltf-binary',
  '.obj': 'text/plain; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.json': 'application/json; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
};

function serveMagicSplashAssets(): Plugin {
  const dataRoot = resolve(__dirname, '../../data/magic-splash');
  const handler = (
    req: { url?: string },
    res: { statusCode: number; setHeader: (k: string, v: string) => void; end: (s?: string) => void },
    next: () => void,
  ) => {
    const rawUrl = req.url?.split('?')[0] ?? '';
    if (!rawUrl.startsWith('/magic-splash/')) return next();
    const rel = decodeURIComponent(rawUrl.slice('/magic-splash/'.length));
    if (rel.includes('..')) {
      res.statusCode = 403;
      res.end('Forbidden');
      return;
    }
    const target = resolve(dataRoot, rel);
    if (!existsSync(target) || !statSync(target).isFile()) {
      return next();
    }
    const ext = extname(target).toLowerCase();
    res.statusCode = 200;
    res.setHeader('Content-Type', MIME_MAP[ext] ?? 'application/octet-stream');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    createReadStream(target).pipe(res as unknown as NodeJS.WritableStream);
  };

  return {
    name: 'serve-magic-splash-assets',
    configureServer(server) {
      server.middlewares.use(handler);
    },
    configurePreviewServer(server) {
      server.middlewares.use(handler);
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), serveMagicSplashAssets()],
  server: {
    port: 5175,
    host: '127.0.0.1',
  },
});

import { execSync } from 'node:child_process';
import { createReadStream, existsSync, statSync, writeFileSync } from 'node:fs';
import { extname, resolve } from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

function resolveBuildMeta(): { app: 'veldlux'; sha: string; builtAt: string } {
  const envSha = (process.env.VITE_BUILD_SHA || process.env.SOURCE_COMMIT || '').trim();
  let sha = envSha && envSha !== 'unknown' ? envSha.slice(0, 7) : '';
  if (!sha) {
    try {
      sha = execSync('git rev-parse --short HEAD', { cwd: resolve(__dirname, '../..'), stdio: ['ignore', 'pipe', 'ignore'] })
        .toString('utf8')
        .trim();
    } catch {
      sha = 'dev';
    }
  }
  return {
    app: 'veldlux',
    sha: sha || 'dev',
    builtAt: new Date().toISOString(),
  };
}

function buildVersionPlugin(meta: { app: 'veldlux'; sha: string; builtAt: string }): Plugin {
  const payload = `${JSON.stringify(meta, null, 2)}\n`;
  const serve = (
    req: { url?: string },
    res: { statusCode: number; setHeader: (k: string, v: string) => void; end: (s?: string) => void },
    next: () => void,
  ) => {
    const rawUrl = req.url?.split('?')[0] ?? '';
    if (rawUrl !== '/version.json') return next();
    res.statusCode = 200;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.end(payload);
  };
  return {
    name: 'veldlux-build-version',
    configureServer(server) {
      server.middlewares.use(serve);
    },
    configurePreviewServer(server) {
      server.middlewares.use(serve);
    },
    closeBundle() {
      const distDir = resolve(__dirname, 'dist');
      if (existsSync(distDir)) {
        writeFileSync(resolve(distDir, 'version.json'), payload, 'utf8');
      }
    },
  };
}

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

function serveSampleProjectMedia(): Plugin {
  // Real looping show videos from `Sample Project Test/` served at /show-media/
  // so Play Dock can assign LOOPING KANAN / KIRI / Floor.mp4 without copying files.
  const mediaRoot = resolve(__dirname, '../../Sample Project Test');
  const handler = (
    req: { url?: string },
    res: { statusCode: number; setHeader: (k: string, v: string) => void; end: (s?: string) => void },
    next: () => void,
  ) => {
    const rawUrl = req.url?.split('?')[0] ?? '';
    if (!rawUrl.startsWith('/show-media/')) return next();
    const rel = decodeURIComponent(rawUrl.slice('/show-media/'.length));
    if (rel.includes('..')) {
      res.statusCode = 403;
      res.end('Forbidden');
      return;
    }
    const target = resolve(mediaRoot, rel);
    if (!target.startsWith(mediaRoot + '/') || !existsSync(target) || !statSync(target).isFile()) {
      res.statusCode = 404;
      res.end('Not found');
      return;
    }
    const ext = extname(target).toLowerCase();
    res.setHeader('Content-Type', ext === '.mp4' ? 'video/mp4' : ext === '.webm' ? 'video/webm' : 'application/octet-stream');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.setHeader('Accept-Ranges', 'bytes');
    const stat = statSync(target);
    const rangeHeader = (req as unknown as { headers?: Record<string, string | undefined> }).headers?.range;
    if (rangeHeader) {
      const m = /bytes=(\d*)-(\d*)/.exec(rangeHeader);
      if (m) {
        const start = m[1] ? parseInt(m[1], 10) : 0;
        const end = m[2] ? Math.min(parseInt(m[2], 10), stat.size - 1) : stat.size - 1;
        if (start >= stat.size || start > end) {
          res.statusCode = 416;
          res.setHeader('Content-Range', `bytes */${stat.size}`);
          res.end();
          return;
        }
        res.statusCode = 206;
        res.setHeader('Content-Range', `bytes ${start}-${end}/${stat.size}`);
        res.setHeader('Content-Length', String(end - start + 1));
        createReadStream(target, { start, end }).pipe(res as unknown as NodeJS.WritableStream);
        return;
      }
    }
    res.statusCode = 200;
    res.setHeader('Content-Length', String(stat.size));
    createReadStream(target).pipe(res as unknown as NodeJS.WritableStream);
  };
  return {
    name: 'serve-sample-project-media',
    configureServer(server) {
      server.middlewares.use(handler);
    },
    configurePreviewServer(server) {
      server.middlewares.use(handler);
    },
  };
}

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
    if (!target.startsWith(dataRoot + '/') && target !== dataRoot) {
      res.statusCode = 403;
      res.end('Forbidden');
      return;
    }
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

const buildMeta = resolveBuildMeta();

export default defineConfig({
  define: {
    __VELDLUX_BUILD_SHA__: JSON.stringify(buildMeta.sha),
    __VELDLUX_BUILD_TIME__: JSON.stringify(buildMeta.builtAt),
  },
  plugins: [react(), tailwindcss(), buildVersionPlugin(buildMeta), serveMagicSplashAssets(), serveSampleProjectMedia()],
  server: {
    port: 5175,
    host: '127.0.0.1',
    // Cloudflare quick-tunnel domains rotate on every `cloudflared tunnel --url`
    // run, so the host allowlist must stay open for public preview links.
    allowedHosts: true,
  },
});

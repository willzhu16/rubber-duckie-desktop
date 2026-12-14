import { createReadStream } from 'node:fs';
import { realpath, stat } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { extname, resolve, sep } from 'node:path';
import { pipeline } from 'node:stream/promises';

const contentTypes: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.glb': 'model/gltf-binary',
  '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon',
};

/** Serves only built client files, without source transforms, file watching, or access outside the build. */
export function createStaticClient(directory: string) {
  const root = resolve(directory);
  return async (request: IncomingMessage, response: ServerResponse) => {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      response.writeHead(405, { Allow: 'GET, HEAD' }); response.end(); return;
    }
    try {
      const base = await realpath(root);
      const pathname = decodeURIComponent(new URL(request.url ?? '/', 'http://local').pathname);
      const requested = resolve(base, '.' + (pathname === '/' ? '/index.html' : pathname));
      if (!requested.startsWith(base + sep)) throw new Error('Outside client root.');
      const file = await realpath(requested);
      if (!file.startsWith(base + sep)) throw new Error('Outside client root.');
      const info = await stat(file);
      if (!info.isFile() || info.size > 20 * 1024 * 1024) throw new Error('Invalid client file.');
      response.writeHead(200, { 'Content-Type': contentTypes[extname(file)] ?? 'application/octet-stream',
        'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; "
          + "img-src 'self' data: blob:; connect-src 'self' ipc: http://ipc.localhost; media-src 'self' blob:; "
          + "worker-src 'self' blob:; object-src 'none'; frame-src 'none'; base-uri 'none'; form-action 'none'",
        'Content-Length': info.size, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-cache' });
      if (request.method === 'HEAD') { response.end(); return; }
      await pipeline(createReadStream(file), response);
    } catch {
      if (!response.headersSent) { response.writeHead(404); response.end(); }
      else response.destroy();
    }
  };
}

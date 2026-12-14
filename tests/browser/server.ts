import { createServer } from 'node:http';
import { createServer as createVite } from 'vite';
import { fileURLToPath } from 'node:url';
import { createProviderGateway, loadProviders } from '../../server/providers.ts';

const origin = 'http://127.0.0.1:5191';
const providers = await loadProviders({ DUCKIE_PROVIDERS_MODULE: fileURLToPath(new URL('./providers.ts', import.meta.url)) });
const gateway = createProviderGateway(origin, providers, () => {});
const server = createServer((request, response) => {
  if (request.headers.host !== '127.0.0.1:5191') { response.writeHead(403); response.end(); return; }
  if (request.url?.startsWith('/api/')) void gateway(request, response);
  else vite.middlewares(request, response);
});
const vite = await createVite({ configFile: false, envDir: false, appType: 'spa',
  server: { middlewareMode: true, hmr: false, watch: null, ws: { server } },
  optimizeDeps: { entries: ['index.html'] }, resolve: { dedupe: ['three'] } });
async function close() { server.closeAllConnections(); server.close(); await vite.close(); }
process.once('SIGINT', () => { void close(); }); process.once('SIGTERM', () => { void close(); });
server.listen(5191, '127.0.0.1');

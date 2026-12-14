import { createServer } from 'node:http';
import { resolve } from 'node:path';
import { createStaticClient } from './static-client.ts';
import { loadProviders, createProviderGateway, stopProviders } from './providers.ts';
import { createEngineLease } from './engine-lease.ts';

/** Shares one owned local gateway between the browser preview and transparent desktop host. */
export async function startDevelopmentServer(env: NodeJS.ProcessEnv, fixture = false, built = false) {
  const port = Number(env.DUCKIE_PORT ?? 5180);
  if (!Number.isInteger(port) || (port !== 0 && port < 1024) || port > 65535) {
    throw new Error('Invalid DUCKIE_PORT.');
  }
  const providers = await loadProviders(env);
  const stopEngines = () => stopProviders(providers);
  const lease = createEngineLease(stopEngines);
  process.once('exit', stopEngines);
  let origin = '';
  let gateway: ReturnType<typeof createProviderGateway> | undefined;
  const server = createServer((request, response) => {
    if (!gateway) { response.writeHead(503); response.end(); return; }
    if (request.headers.host !== new URL(origin).host) { response.writeHead(403); response.end(); return; }
    if (request.url?.startsWith('/api/')) void gateway(request, response);
    else client.middlewares(request, response);
  });
  const client = built ? { middlewares: createStaticClient(resolve('dist')), close: async () => {} }
    : await (await import('vite')).createServer({ ...(fixture ? { configFile: false, envDir: false } : {}),
    server: { middlewareMode: true, ws: { server },
      watch: { ignored: ['**/artifacts/**', '**/test-results/**', '**/playwright-report/**', '**/coverage/**',
        '**/src-tauri/target/**', '**/src-tauri/runtime/**', '**/src-tauri/gen/**'] } },
    resolve: { dedupe: ['three'] } }).catch((error) => {
    lease.dispose(); stopEngines(); process.removeListener('exit', stopEngines); throw error;
  });
  let closed = false;
  async function close() {
    if (closed) return;
    closed = true; lease.dispose(); stopEngines(); process.removeListener('exit', stopEngines);
    server.closeAllConnections(); server.close(); await client.close();
  }
  try {
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject); server.listen(port, '127.0.0.1', resolve);
    });
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Local gateway did not bind a port.');
    origin = `http://127.0.0.1:${address.port}`;
    gateway = createProviderGateway(origin, providers, lease.heartbeat);
    return { origin, close };
  } catch (error) { await close(); throw error; }
}

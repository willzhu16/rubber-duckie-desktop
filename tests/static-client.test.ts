import { createServer } from 'node:http';
import { resolve } from 'node:path';
import { expect, it } from 'vitest';
import { createStaticClient } from '../server/static-client';

it('serves built files and rejects source, traversal and mutation requests', async () => {
  const serve = createStaticClient(resolve('tests/fixtures/site'));
  const server = createServer((request, response) => { void serve(request, response); });
  await new Promise<void>((ready) => server.listen(0, '127.0.0.1', ready));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('No test port');
  const origin = `http://127.0.0.1:${address.port}`;
  try {
    const response = await fetch(origin);
    expect(response.headers.get('content-type')).toContain('text/html');
    expect(response.headers.get('content-security-policy')).toContain("frame-src 'none'");
    expect(await response.text()).toContain('Static fixture');
    for (const path of ['/src/main.ts', '/.env', '/..%2f..%2fpackage.json', '/%00']) {
      expect((await fetch(origin + path)).status).toBe(404);
    }
    expect((await fetch(origin, { method: 'POST' })).status).toBe(405);
    expect(await (await fetch(origin, { method: 'HEAD' })).text()).toBe('');
  } finally {
    server.closeAllConnections();
    await new Promise<void>((done) => server.close(() => done()));
  }
});

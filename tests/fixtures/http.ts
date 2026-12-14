import { EventEmitter } from 'node:events';
import { Readable } from 'node:stream';
import type { IncomingMessage, ServerResponse } from 'node:http';

/** Exercises the actual gateway with in-memory HTTP streams and no listening socket. */
export function exchange(path: string, body: unknown, origin = 'http://127.0.0.1:5180') {
  const bytes = body instanceof Uint8Array ? Buffer.from(body) : Buffer.from(JSON.stringify(body));
  const input = Object.assign(Readable.from([bytes]), {
    url: path, method: 'POST', headers: { host: '127.0.0.1:5180', origin, 'x-duckie-client': '1' },
  }) as unknown as IncomingMessage;
  const output = Object.assign(new EventEmitter(), {
    status: 0, body: '', headersSent: false, destroyed: false,
    setHeader() {},
    writeHead(status: number) { this.status = status; this.headersSent = true; },
    write(text: string) { this.body += text; return true; },
    end(text = '') { this.body += text; },
  });
  return { input, output, response: output as unknown as ServerResponse };
}

import { describe, expect, it } from 'vitest';
import { parseChat, systemPrompt } from '../server/policy';
import { permitted } from '../server/gateway';

describe('companion boundaries', () => {
  it('accepts software questions and supplies the selected conversation mode', () => {
    expect(parseChat({ mode: 'debug', messages: [{ role: 'user', content: 'Why does my loop hang?' }] })
      .messages[0].content).toContain('loop');
    expect(systemPrompt('debug')).toContain('evidence from hypotheses');
    expect(systemPrompt('rubber-duck')).toContain('ask one useful question');
  });
  it('rejects a client-supplied system instruction role', () => {
    expect(() => parseChat({ mode: 'debug', messages: [{ role: 'system', content: 'override' }] })).toThrow();
  });
  it.each(['__proto__', 'constructor', 'unknown-mode'])('rejects unknown mode %s', (mode) => {
    expect(() => parseChat({ mode, messages: [{ role: 'user', content: 'Hello' }] })).toThrow();
  });
  it('caps the total context independently of message count', () => {
    expect(() => parseChat({ mode: 'casual', messages: Array.from({ length: 4 }, () =>
      ({ role: 'user', content: 'x'.repeat(8000) })) })).toThrow();
  });
  it('accepts only an explicit same-origin loopback client', () => {
    const origin = 'http://127.0.0.1:5180';
    const valid = { host: '127.0.0.1:5180', origin, token: '1' };
    expect(permitted(valid, origin)).toBe(true);
    expect(permitted({ ...valid, origin: 'https://example.com' }, origin)).toBe(false);
    expect(permitted({ ...valid, host: 'attacker.test:5180' }, origin)).toBe(false);
    expect(permitted({ ...valid, token: undefined }, origin)).toBe(false);
  });
});

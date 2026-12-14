import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const picomatch = require('picomatch') as (pattern: string) => (input: string) => boolean;

describe('GHSA-fc5q-39xc-vjpf local mitigation', () => {
  it.each(['+(a*)', '*(a*)', '+(ab*)'])('treats risky repeated wildcard %s literally', (pattern) => {
    expect(picomatch(pattern)('aaaa')).toBe(false);
    expect(picomatch(pattern)(pattern)).toBe(true);
  });
  it('preserves normal source globs', () => {
    const match = picomatch('src/**/*.ts');
    expect(match('src/main.ts')).toBe(true);
    expect(match('src/audio/capture.ts')).toBe(true);
    expect(match('src/main.css')).toBe(false);
  });
});

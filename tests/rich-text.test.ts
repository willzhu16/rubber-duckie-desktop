import { describe, expect, it } from 'vitest';
import { parseRichText, speechText } from '../src/rich-text';

describe('message formatting', () => {
  it('separates prose, inline code and a fenced block with its language', () => {
    expect(parseRichText('Try `npm ci` first:\n```bash\nnpm ci\nnpm test\n```\nThen retry.')).toEqual([
      { kind: 'text', text: 'Try ' }, { kind: 'code', text: 'npm ci' }, { kind: 'text', text: ' first:\n' },
      { kind: 'block', language: 'bash', text: 'npm ci\nnpm test' }, { kind: 'text', text: '\nThen retry.' },
    ]);
  });

  it('renders a fence that is still streaming as code', () => {
    expect(parseRichText('Look:\n```ts\nconst x')).toEqual([
      { kind: 'text', text: 'Look:\n' }, { kind: 'block', language: 'ts', text: 'const x' },
    ]);
  });

  it('keeps markup and unmatched backticks as literal text', () => {
    expect(parseRichText('<img src=x onerror=alert(1)> and a stray ` tick')).toEqual([
      { kind: 'text', text: '<img src=x onerror=alert(1)> and a stray ` tick' },
    ]);
    expect(parseRichText('')).toEqual([]);
  });
});

describe('speech text', () => {
  it('replaces code with a short spoken note and drops backticks', () => {
    expect(speechText('Run `npm ci`.\n```bash\nnpm ci\n```\nDone.'))
      .toBe('Run npm ci.\n The code is in the chat. \nDone.');
  });

  it('only ever grows at the end while a reply streams in', () => {
    const reply = 'First `step`. ```js\nconst answer = 42;\n``` Then `check` it. ```py\nprint(1)';
    let previous = '';
    for (let length = 0; length <= reply.length; length++) {
      const current = speechText(reply.slice(0, length));
      expect(current.startsWith(previous), `prefix at ${length}: ${JSON.stringify(current)}`).toBe(true);
      previous = current;
    }
  });
});

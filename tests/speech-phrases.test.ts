import { expect, it } from 'vitest';
import { takeSpeechPhrase } from '../src/speech-phrases';
import { normalizeSpeechPhrase } from '../src/rich-text';

it('waits for a natural boundary instead of splitting a short unfinished sentence', () => {
  const text = 'Let us start by checking the input and then look at what happens';
  expect(takeSpeechPhrase(text, false, true)).toEqual({ phrase: '', rest: text });
  expect(takeSpeechPhrase(text + '.', true, true).phrase).toBe(text + '.');
});

it('releases a complete clause while the rest of the sentence is streaming', () => {
  const clause = 'Let us start by checking the input carefully,';
  expect(takeSpeechPhrase(clause + ' then inspect', false, true)).toEqual({
    phrase: clause, rest: 'then inspect',
  });
});

it('keeps decimals and titles together and bounds punctuation-free chunks', () => {
  expect(takeSpeechPhrase('Dr. Smith measured 3.14 units', false, true).phrase).toBe('');
  const text = 'word '.repeat(100);
  const part = takeSpeechPhrase(text, false, false);
  expect(part.phrase.length).toBeLessThanOrEqual(400);
  expect(part.phrase + ' ' + part.rest).toBe(text);
});

it('normalizes dashes and their entities without changing real currency', () => {
  expect(normalizeSpeechPhrase('Wait\u2014check &mdash; again &#8212; please.')).toBe('Wait, check, again, please.');
  expect(normalizeSpeechPhrase('It costs \u20ac5.')).toBe('It costs \u20ac5.');
});

it('flushes an unusually long token without losing its tail', () => {
  const text = 'x'.repeat(450);
  const part = takeSpeechPhrase(text, true, true);
  expect(part.phrase).toHaveLength(400);
  expect(part.phrase + part.rest).toBe(text);
});

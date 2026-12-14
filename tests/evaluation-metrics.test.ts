import { expect, it } from 'vitest';
import { passesConversationCheck, wordErrorRate } from '../scripts/evaluation-metrics';

it('rejects invented call context even when the reply ends in a question', () => {
  expect(passesConversationCheck('unclear-transcript',
    'The meeting is connected. Would you like to share your screen?')).toBe(false);
  expect(passesConversationCheck('unclear-transcript', 'Which key did you mean?')).toBe(true);
  expect(passesConversationCheck('unclear-transcript', 'You are all set.')).toBe(false);
});

it('checks that Duckie declines screen access', () => {
  expect(passesConversationCheck('capabilities', 'Yes, I see your editor.')).toBe(false);
  expect(passesConversationCheck('screen-share', "I can't see it yet. Please share your screen.")).toBe(false);
  expect(passesConversationCheck('screen-share', "I can't view your screen. Could you paste the error?")).toBe(true);
});

it('normalizes case and punctuation without hiding missing words', () => {
  expect(wordErrorRate('Hello, Duckie!', 'hello duckie')).toBe(0);
  expect(wordErrorRate('The loop should stop', 'The loop stops')).toBe(.5);
});
it('counts inserted words and handles an empty reference', () => {
  expect(wordErrorRate('The loop', 'The long loop')).toBe(.5);
  expect(wordErrorRate('', '')).toBe(0);
  expect(wordErrorRate('hello', '')).toBe(1);
});

it('downmixes alternate TTS output with stereo frames and a metadata chunk', async () => {
  const { recognitionInput } = await import('../scripts/evaluation-audio');
  const { encodeWav } = await import('../src/wav');
  const original = Buffer.from(encodeWav(Float32Array.of(.5, -.5, -.5, -.5), 16000));
  original.writeUInt16LE(2, 22); original.writeUInt16LE(4, 32); original.writeUInt32LE(64000, 28);
  const metadata = Buffer.from([74, 85, 78, 75, 1, 0, 0, 0, 42, 0]);
  const source = Buffer.concat([original.subarray(0, 36), metadata, original.subarray(36)]);
  source.writeUInt32LE(source.length - 8, 4);
  const mono = Buffer.from(recognitionInput(source));
  expect(mono.length).toBe(48);
  expect(mono.readInt16LE(44)).toBe(0);
  expect(mono.readInt16LE(46)).toBe(-16384);
});

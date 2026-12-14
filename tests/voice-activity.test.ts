import { expect, it } from 'vitest';
import { createVoiceActivity } from '../src/voice-activity';

it('allows a thinking pause within an utterance', () => {
  const sample = createVoiceActivity(0);
  sample(.05, 0); sample(.05, 200);
  expect(sample(0, 1700)).toBe('listening');
  expect(sample(.05, 1800)).toBe('listening');
});

it('ends a sustained utterance after a pause, not mid-word', () => {
  const sample = createVoiceActivity(0);
  expect(sample(.05, 0)).toBe('listening');
  expect(sample(.05, 200)).toBe('listening');
  expect(sample(0, 1000)).toBe('listening');
  expect(sample(.05, 1050)).toBe('listening');
  expect(sample(0, 3549)).toBe('listening');
  expect(sample(0, 3550)).toBe('speech');
});
it('does not send a click, silence, or low background noise as a turn', () => {
  const sample = createVoiceActivity(0);
  sample(.1, 10); sample(0, 60);
  expect(sample(.005, 14999)).toBe('listening');
  expect(sample(.005, 15000)).toBe('silence');
});

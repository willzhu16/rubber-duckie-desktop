import { expect, it } from 'vitest';
import { createPcmVoiceActivity, createVoiceActivity } from '../src/voice-activity';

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

it.each([16000, 44100, 48000])('recognizes a short utterance in queued audio blocks at %i Hz', (rate) => {
  const detect = createPcmVoiceActivity(rate);
  const recording = new Float32Array(rate * 3.2);
  recording.fill(.07, 0, rate * .7);
  for (let offset = 0; offset < recording.length - 1; offset += 4096) {
    expect(detect(recording.subarray(offset, Math.min(offset + 4096, recording.length - 1)))).toBe('listening');
  }
  expect(detect(recording.subarray(-1))).toBe('speech');
});

it('ignores a short click and times out after 15 seconds of captured audio', () => {
  const detect = createPcmVoiceActivity(16000);
  expect(detect(new Float32Array(1600).fill(.1))).toBe('listening');
  expect(detect(new Float32Array(238399))).toBe('listening');
  expect(detect(Float32Array.of(0))).toBe('silence');
});

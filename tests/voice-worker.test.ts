import { expect, it, vi } from 'vitest';
import { createVoice } from '../server/local-voice';

it.each([undefined, '3'])('forces UTF-8 for the voice worker (speaker %s)', async (speaker) => {
  const launch = vi.fn<NonNullable<Parameters<typeof createVoice>[1]>>(() => {
    throw new Error('Fixture launch stopped.');
  });
  const voice = createVoice({ python: 'python', modelDirectory: 'models', speaker }, launch);
  await expect(voice.prepare(new AbortController().signal)).rejects.toThrow('Fixture launch stopped.');
  const [, args, options] = launch.mock.calls[0];
  expect(args?.slice(0, 3)).toEqual(['-X', 'utf8', '-u']);
  expect(options?.env?.PYTHONIOENCODING).toBe('utf-8');
  expect(args?.[3]).toMatch(speaker ? /kokoro_speaker\.py$/ : /kokoro_worker\.py$/);
  if (speaker) expect(args?.at(-1)).toBe(speaker);
  voice.stop();
});

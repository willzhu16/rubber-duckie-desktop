import { afterEach, expect, it, vi } from 'vitest';
import { createCharacterSlot, type Character } from '../src/character';

afterEach(() => vi.unstubAllGlobals());

it('keeps the active renderer through a failed or superseded mount and disposes every retired renderer', async () => {
  vi.stubGlobal('document', { createElement: () => ({ style: {}, remove: vi.fn() }) });
  const host = { append: vi.fn() } as unknown as HTMLElement;
  const lifetime = new AbortController();
  const slot = createCharacterSlot(host, lifetime.signal);
  const first = { act: vi.fn(), dispose: vi.fn() };
  await slot.select({ label: 'first', mount: async () => first });
  const failure = slot.select({ label: 'broken', async mount() { throw new Error('Missing asset'); } });
  await expect(failure).rejects.toThrow('Missing asset');
  let complete!: (character: Character) => void;
  const late = slot.select({ label: 'slow', mount: () => new Promise((resolve) => { complete = resolve; }) });
  slot.act('speaking');
  expect(first.act).toHaveBeenCalledWith('speaking');
  expect(first.dispose).not.toHaveBeenCalled();
  const last = { act: vi.fn(), dispose: vi.fn() };
  await slot.select({ label: 'last', mount: async () => last });
  const discarded = { act: vi.fn(), dispose: vi.fn() };
  complete(discarded);
  await expect(late).rejects.toMatchObject({ name: 'AbortError' });
  expect(first.dispose).toHaveBeenCalledOnce();
  expect(discarded.dispose).toHaveBeenCalledOnce();
  expect(last.act).toHaveBeenCalledWith('speaking');
  expect(last.dispose).not.toHaveBeenCalled();
  lifetime.abort();
  expect(last.dispose).toHaveBeenCalledOnce();
});

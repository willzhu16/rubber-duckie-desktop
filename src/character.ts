import type { Phase } from './types';

export interface AnimationBindings {
  names: readonly string[];
  assignments: Readonly<Partial<Record<Phase, string>>>;
  bind(phase: Phase, clip?: string): void;
}
export interface Character {
  animations?: AnimationBindings;
  act(phase: Phase): void;
  dispose(): void;
}
export interface CharacterProvider {
  label: string;
  mount(host: HTMLElement, signal: AbortSignal): Promise<Character>;
}

/** Stage a replacement while the current character keeps responding. Only the latest load can win. */
export function createCharacterSlot(host: HTMLElement, lifetime: AbortSignal) {
  let current: { character: Character; stage: HTMLElement; controller: AbortController } | undefined;
  let loading: AbortController | undefined;
  let phase: Phase | undefined;
  function unmount() {
    if (!current) return;
    current.controller.abort();
    current.character.dispose();
    current.stage.remove();
    current = undefined;
  }
  lifetime.addEventListener('abort', () => { loading?.abort(); unmount(); }, { once: true });
  return {
    act(next: Phase) { phase = next; current?.character.act(next); },
    async select(provider: CharacterProvider) {
      lifetime.throwIfAborted();
      loading?.abort();
      const controller = new AbortController();
      loading = controller;
      const stage = document.createElement('span');
      stage.className = 'character-stage';
      stage.style.visibility = 'hidden';
      host.append(stage);
      controller.signal.addEventListener('abort', () => stage.remove(), { once: true });
      let character: Character | undefined;
      try {
        character = await provider.mount(stage, controller.signal);
        controller.signal.throwIfAborted();
        if (phase) character.act(phase);
        unmount();
        current = { character, stage, controller };
        stage.style.visibility = '';
        return character.animations;
      } catch (error) {
        controller.abort();
        character?.dispose();
        throw error;
      } finally { if (loading === controller) loading = undefined; }
    },
  };
}

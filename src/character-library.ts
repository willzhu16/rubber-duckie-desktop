import type { CharacterProvider } from './character';
import type { ClipMap } from './glb-character';

// Renderers (and Three.js) load on first mount, so the conversation panel is usable before 3D arrives.
const duckie: CharacterProvider = { label: 'Duckie',
  mount: async (host, signal) => (await import('./shared-character')).createCharacter(host, signal) };

/** A GLB character whose renderer loads on first mount. Clip assignments persist across remounts. */
export function lazyGlbCharacter(label: string, model: File | string, clips?: ClipMap): CharacterProvider {
  let provider: Promise<CharacterProvider> | undefined;
  return { label, async mount(host, signal) {
    provider ??= import('./glb-character').then((module) => module.glbCharacter(label, model, clips));
    return (await provider).mount(host, signal);
  } };
}

export const characters = new Map<string, CharacterProvider>([['duckie', duckie]]);
interface ModelProfile { label: string; model: string; animations?: ClipMap }
const profiles = import.meta.glob<ModelProfile>('./characters/*.json', { eager: true, import: 'default' });
const adapters = import.meta.glob<CharacterProvider>('./characters/*.ts', { eager: true, import: 'default' });
for (const [path, entry] of Object.entries({ ...profiles, ...adapters })) {
  const id = path.slice(path.lastIndexOf('/') + 1, path.lastIndexOf('.'));
  if (characters.has(id)) throw new Error(`Duplicate character ID: ${id}`);
  characters.set(id, 'mount' in entry ? entry : lazyGlbCharacter(entry.label, entry.model, entry.animations));
}

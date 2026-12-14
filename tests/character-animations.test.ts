import { AnimationClip, NumberKeyframeTrack, Object3D } from 'three';
import { expect, it } from 'vitest';
import { characterAnimations } from '../src/glb-character';

it('drives a foreign rig with its mapped clips, keeps playback across repeated states and falls back to idle', () => {
  const root = new Object3D();
  const clip = (name: string, amplitude: number) => new AnimationClip(name, 1, [
    new NumberKeyframeTrack('.position[x]', [0, 1], [0, amplitude]),
  ]);
  const player = characterAnimations(root, [clip('Float', 2), clip('Pulse', 8)], { idle: 'Float', speaking: 'Pulse' });
  player.update(.5); expect(root.position.x).toBeCloseTo(1);
  player.act('speaking'); player.update(.25); expect(root.position.x).toBeCloseTo(2);
  player.act('speaking'); player.update(.25); expect(root.position.x).toBeCloseTo(4);
  player.act('listening'); player.update(.25); expect(root.position.x).toBeCloseTo(.5);
  player.bindings.bind('listening', 'Pulse'); player.update(.5); expect(root.position.x).toBeCloseTo(4);
  player.dispose();
});

it('supports static models and identifies a missing authored clip', () => {
  const root = new Object3D();
  const player = characterAnimations(root, [], {});
  player.act('thinking'); player.update(1); player.dispose();
  expect(() => characterAnimations(root, [], { idle: 'Float' })).toThrow('Float');
});

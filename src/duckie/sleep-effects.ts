import * as THREE from 'three';
import type { Pose } from './types';
import type { createBox } from './box';

/** Creates small, drifting cartoon Zs and a springy cardboard reaction. */
export function createSleepEffects(box: ReturnType<typeof createBox>) {
  const root = new THREE.Group();
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const context = canvas.getContext('2d')!;
  context.font = 'bold 92px Georgia';
  context.fillStyle = '#637768';
  context.textAlign = 'center';
  context.fillText('Z', 64, 98);
  const texture = new THREE.CanvasTexture(canvas);
  const letters = [0, 1, 2].map(() => {
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, transparent: true, depthWrite: false }));
    root.add(sprite);
    return sprite;
  });
  return { root, apply(pose: Pose, time: number) {
    box.apply(pose, time);
    root.visible = pose.sleepZ > .001;
    letters.forEach((sprite, index) => {
      const phase = ((time * .26 + index / 3) % 1 + 1) % 1;
      sprite.position.set(.85 + phase * .42, .72 + phase * 1.15, -.55);
      sprite.scale.setScalar(.19 + phase * .19);
      sprite.material.opacity = pose.sleepZ * Math.sin(phase * Math.PI);
    });
  }, dispose() {
    texture.dispose();
    letters.forEach((sprite) => sprite.material.dispose());
  } };
}

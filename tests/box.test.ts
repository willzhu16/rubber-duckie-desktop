import { Box3, Mesh, Vector3 } from 'three';
import { expect, it } from 'vitest';
import { createBox } from '../src/duckie/box';
import { samplePose, NAP_DURATION, WAKE_DURATION } from '../src/duckie/behavior';

it('curves the wall outward during entry, narrows during exit, then restores it', () => {
  const box = createBox();
  const wall = box.root.children[1] as Mesh;
  const size = () => new Box3().setFromObject(wall, true).getSize(new Vector3());
  box.apply(samplePose('idle', 0, 0, true), 0);
  const neutral = size();
  box.apply(samplePose('sleeping', 4.52, 4.52), 0);
  expect(size().x).toBeGreaterThan(neutral.x * 1.2);
  const points = wall.geometry.attributes.position;
  const displaced = new Vector3();
  let middleDepth = 0;
  let bottomDepth = 0;
  for (let index = 0; index < points.count; index += 1) {
    wall.getVertexPosition(index, displaced);
    if (points.getY(index) > .3 && points.getY(index) < .4) middleDepth = Math.max(middleDepth, Math.abs(displaced.z));
    if (points.getY(index) < .02) bottomDepth = Math.max(bottomDepth, Math.abs(displaced.z));
  }
  expect(middleDepth).toBeGreaterThan(bottomDepth + .1);
  box.apply(samplePose('waking', .76, .76), 0);
  let narrowedMiddle = 0;
  for (let index = 0; index < points.count; index += 1) {
    if (points.getY(index) < .3 || points.getY(index) > .4) continue;
    wall.getVertexPosition(index, displaced);
    narrowedMiddle = Math.max(narrowedMiddle, Math.abs(displaced.x));
  }
  // The bottom stays planted at its original width; the middle walls pull inward.
  expect(narrowedMiddle).toBeLessThan(.4);
  for (const [state, time] of [['sleeping', NAP_DURATION], ['waking', WAKE_DURATION]] as const) {
    box.apply(samplePose(state, time, time), 0);
    expect(size().distanceTo(neutral)).toBeLessThan(1e-7);
  }
});

import { readFileSync, statSync } from 'node:fs';
import { Bone, Box3, Group, Mesh, SkinnedMesh, Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { beforeAll, expect, it } from 'vitest';
import { FLIP_DURATION, NAP_DURATION, WAKE_DURATION, PECK_DURATION, FLIGHT_DURATION,
  PREEN_DURATION, SNEEZE_DURATION, samplePose } from '../src/duckie/behavior';
import { createDuck } from '../src/duckie/character';
import { addTravel, createIdleMotion } from '../src/duckie/idle-motion';

let duck: ReturnType<typeof createDuck>;
beforeAll(async () => {
  const path = new URL('../src/duckie/duckie-pebble-v3.glb', import.meta.url);
  expect(statSync(path).size).toBeLessThan(1024 * 1024);
  const bytes = readFileSync(path);
  const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  const asset = await new GLTFLoader().parseAsync(buffer, '');
  duck = createDuck(asset.scene);
});

function bounds() {
  duck.root.updateMatrixWorld(true);
  duck.root.traverse((object) => {
    if (object instanceof SkinnedMesh) object.skeleton.update();
  });
  return new Box3().setFromObject(duck.root, true);
}

it('rejects an incomplete character asset with a useful error', () => {
  expect(() => createDuck(new Group())).toThrow('missing bone: Body');
});

it('lets the animated character cast and receive shadows', () => {
  const surfaces: Mesh[] = [];
  duck.root.traverse((object) => { if (object instanceof Mesh) surfaces.push(object); });
  expect(surfaces.length).toBeGreaterThan(0);
  expect(surfaces.every((mesh) => mesh.castShadow && mesh.receiveShadow)).toBe(true);
});

it('spreads both wings away from the body when fluttering', () => {
  const wings: SkinnedMesh[] = [];
  duck.root.traverse((object) => {
    if (object instanceof SkinnedMesh && object.name.startsWith('Wing_')) wings.push(object);
  });
  expect(wings).toHaveLength(2);
  const width = () => {
    bounds();
    const combined = new Box3();
    wings.forEach((wing) => combined.union(new Box3().setFromObject(wing, true)));
    return combined.max.x - combined.min.x;
  };
  const neutral = samplePose('idle', 0, 0, true);
  duck.apply(neutral);
  const folded = width();
  duck.apply({ ...neutral, wing: 1.2 });
  expect(width()).toBeGreaterThan(folded + .1);
});

it('lowers the actual eye surface for deadpan and restores the open expression', () => {
  const neutral = samplePose('idle', 0, 0, true);
  const eye = duck.root.getObjectByName('Eye_R')!;
  duck.apply(neutral);
  bounds();
  const open = new Box3().setFromObject(eye, true);
  duck.apply({ ...neutral, deadpan: 1 });
  bounds();
  const deadpan = new Box3().setFromObject(eye, true);
  expect(deadpan.max.y).toBeLessThan(open.max.y - .03);
  duck.apply(neutral);
  bounds();
  expect(new Box3().setFromObject(eye, true).max.y).toBeCloseTo(open.max.y, 7);
});

it('keeps the authored duck above the floor through ordinary states', () => {
  for (const state of ['idle', 'listening', 'thinking', 'speaking', 'sleeping'] as const) {
    for (let time = 0; time < 8; time += .2) {
      duck.apply(samplePose(state, time, time));
      expect(bounds().min.y, `${state} at ${time}`).toBeGreaterThanOrEqual(-.025);
    }
  }
});

it.each([['pecking', PECK_DURATION], ['flying', FLIGHT_DURATION],
  ['preening', PREEN_DURATION], ['sneezing', SNEEZE_DURATION]] as const)(
  'keeps the actual mesh above the floor throughout %s and restores its pose', (state, duration) => {
    duck.apply(samplePose('idle', 0, 0, true));
    const neutral = bounds().clone();
    for (let time = 0; time <= duration; time += 1 / 60) {
      duck.apply(samplePose(state, time, time));
      expect(bounds().min.y, `${state} at ${time}`).toBeGreaterThanOrEqual(-.025);
    }
    duck.apply(samplePose(state, duration, duration));
    const restored = bounds();
    expect(restored.min.distanceTo(neutral.min)).toBeLessThan(1e-7);
    expect(restored.max.distanceTo(neutral.max)).toBeLessThan(1e-7);
  },
);

it('brings the bill to the ground on the hard peck while keeping both feet planted', () => {
  duck.apply(samplePose('pecking', 2.4, 2.4));
  bounds();
  const bill = new Box3().setFromObject(duck.root.getObjectByName('Bill_upper')!, true);
  expect(bill.min.y).toBeGreaterThanOrEqual(-.025);
  expect(bill.min.y).toBeLessThan(.08);
  for (const name of ['Foot_L_1', 'Foot_R_1']) {
    const foot = new Box3().setFromObject(duck.root.getObjectByName(name)!, true);
    expect(foot.min.y).toBeCloseTo(.03, 3);
  }
});

it('keeps the deformed mesh clear of the floor throughout the flip and landing', () => {
  for (const outcome of ['failure', 'success'] as const) {
    for (let time = 0; time <= FLIP_DURATION; time += 1 / 60) {
      duck.apply(samplePose('performing', time, time, false, outcome));
      expect(bounds().min.y, `${outcome} at ${time}`).toBeGreaterThanOrEqual(-.025);
    }
  }
});

it('resets the skeleton and facial expression after a performance', () => {
  duck.apply(samplePose('idle', 0, 0, true));
  const neutral = bounds().clone();
  duck.apply(samplePose('performing', 2.5, 2.5));
  duck.apply(samplePose('sleeping', 2, 2));
  duck.apply(samplePose('idle', 0, 0, true));
  const restored = bounds();
  expect(restored.min.distanceTo(neutral.min)).toBeLessThan(1e-7);
  expect(restored.max.distanceTo(neutral.max)).toBeLessThan(1e-7);
});

it('keeps the squeezed mesh inside the box before hiding it', () => {
  duck.apply(samplePose('sleeping', 4.72, 4.72));
  const inside = bounds();
  expect(duck.root.visible).toBe(true);
  expect(inside.max.y).toBeLessThan(.58);
  expect(inside.min.y).toBeGreaterThan(.03);
  expect(inside.min.x).toBeGreaterThan(.47);
  expect(inside.max.x).toBeLessThan(1.23);
  expect(inside.min.z).toBeGreaterThan(-.88);
  expect(inside.max.z).toBeLessThan(-.22);
  duck.apply(samplePose('sleeping', NAP_DURATION, NAP_DURATION));
  expect(duck.root.visible).toBe(false);
});

it('keeps the mesh above the floor through nap entry and the flutter landing', () => {
  for (const [state, duration] of [['sleeping', NAP_DURATION], ['waking', WAKE_DURATION]] as const) {
    for (let time = 0; time <= duration; time += 1 / 60) {
      duck.apply(samplePose(state, time, time));
      expect(bounds().min.y, `${state} at ${time}`).toBeGreaterThanOrEqual(-.025);
    }
  }
});

it('emerges head first and clears the rim before expanding to full size', () => {
  duck.apply(samplePose('waking', .57, .57));
  bounds();
  const head = new Box3().setFromObject(duck.root.getObjectByName('Eye_R')!, true);
  const foot = new Box3().setFromObject(duck.root.getObjectByName('Foot_R')!, true);
  expect(duck.root.visible).toBe(true);
  expect(head.min.y).toBeGreaterThan(.58);
  expect(foot.max.y).toBeLessThan(.58);
  duck.apply(samplePose('waking', .76, .76));
  expect(bounds().min.y).toBeGreaterThan(.58);
  duck.apply(samplePose('waking', WAKE_DURATION, WAKE_DURATION));
  const landed = bounds();
  duck.apply(samplePose('idle', 0, 0, true));
  expect(bounds().min.distanceTo(landed.min)).toBeLessThan(1e-7);
  expect(bounds().max.distanceTo(landed.max)).toBeLessThan(1e-7);
});

it('keeps the actual mesh above the floor during a waddle and restores both foot transforms', () => {
  const motion = createIdleMotion(() => .5);
  const neutral = samplePose('idle', 0, 0, true);
  duck.apply(neutral);
  const original = bounds().clone();
  motion.preview();
  for (let frame = 0; frame < 240; frame += 1) {
    duck.apply(addTravel(neutral, motion.tick(1 / 60, true)));
    expect(bounds().min.y, `waddle frame ${frame}`).toBeGreaterThanOrEqual(-.025);
  }
  duck.apply(neutral);
  const restored = bounds();
  expect(restored.min.distanceTo(original.min)).toBeLessThan(1e-7);
  expect(restored.max.distanceTo(original.max)).toBeLessThan(1e-7);
});

it('holds the supporting foot bone in world space during stepping turns and forward travel', () => {
  const motion = createIdleMotion(() => .5);
  motion.preview();
  const feet: Bone[] = [];
  duck.root.traverse((object) => {
    if (object instanceof Bone && /^Foot_[LR]$/.test(object.name)) feet.push(object);
  });
  expect(feet).toHaveLength(2);
  let previous = motion.tick(0, true);
  duck.apply(addTravel(samplePose('idle', 0, 0, true), previous));
  duck.root.updateMatrixWorld(true);
  let anchors = feet.map((foot) => foot.getWorldPosition(new Vector3()));
  let contacts = 0;
  for (let frame = 0; frame < 240; frame += 1) {
    const pose = motion.tick(1 / 60, true);
    duck.apply(addTravel(samplePose('idle', 0, 0, true), pose));
    duck.root.updateMatrixWorld(true);
    const positions = feet.map((foot) => foot.getWorldPosition(new Vector3()));
    (['left', 'right'] as const).forEach((side, index) => {
      if (pose[`${side}FootLift`] < 1e-8 && previous[`${side}FootLift`] < 1e-8) {
        expect(positions[index].distanceTo(anchors[index]), `frame ${frame} ${side}`).toBeLessThan(1e-6);
        contacts += 1;
      }
    });
    anchors = positions; previous = pose;
  }
  expect(contacts).toBeGreaterThan(100);
});

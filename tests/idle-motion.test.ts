import { expect, it } from 'vitest';
import { addTravel, createIdleMotion, sampleWaddle } from '../src/duckie/idle-motion';
import { neutralPose } from '../src/duckie/types';

function advance(motion: ReturnType<typeof createIdleMotion>, seconds: number,
  canWander = true, gentle = false) {
  let pose = motion.tick(0, canWander, gentle);
  for (let index = 0; index < Math.round(seconds * 60); index += 1) {
    pose = motion.tick(1 / 60, canWander, gentle);
  }
  return pose;
}

it('stays quiet initially, then explores only the bounded area away from the box', () => {
  const motion = createIdleMotion(() => .5);
  expect(advance(motion, 10).x).toBe(0);
  const positions: number[] = [];
  for (let index = 0; index < 12000; index += 1) {
    const pose = motion.tick(1 / 60, true);
    expect(Object.values(pose).every(Number.isFinite)).toBe(true);
    positions.push(pose.x);
  }
  expect(Math.min(...positions)).toBeLessThan(-.4);
  expect(Math.min(...positions)).toBeGreaterThanOrEqual(-.6);
  expect(Math.max(...positions)).toBe(0);
});

it('freezes travel immediately and finishes planting her feet when conversation takes attention', () => {
  const motion = createIdleMotion(() => .5);
  motion.preview();
  const walking = advance(motion, 1.6);
  expect(walking.x).toBeLessThan(-.1);
  const interrupted = motion.tick(1 / 60, false);
  expect(interrupted.x).toBe(walking.x);
  expect(Math.abs(interrupted.leftFootLift - walking.leftFootLift)).toBeLessThan(.02);
  expect(Math.abs(interrupted.rightFootLift - walking.rightFootLift)).toBeLessThan(.02);
  const attentive = advance(motion, 30, false);
  expect(attentive.x).toBe(walking.x);
  expect(attentive.yaw).toBeCloseTo(0);
  expect(attentive.leftFootLift).toBeLessThan(1e-8);
  expect(attentive.rightFootLift).toBeLessThan(1e-8);
});

it('returns home continuously and faces forward before releasing a queued performance', () => {
  const motion = createIdleMotion(() => .5);
  motion.preview();
  const walking = advance(motion, 2.8);
  motion.returnHome();
  expect(motion.atHome()).toBe(false);
  expect(motion.tick(0, true).x).toBe(walking.x);
  const home = advance(motion, 6);
  expect(motion.atHome()).toBe(true);
  expect(addTravel(neutralPose, home)).toEqual(neutralPose);
  expect(advance(motion, 60).x).toBe(0);
});

it('does not march in place when addressed while already resting', () => {
  const motion = createIdleMotion(() => .5);
  for (let frame = 0; frame < 90; frame += 1) {
    const pose = motion.tick(1 / 60, false);
    expect(pose.leftFootLift).toBe(0);
    expect(pose.rightFootLift).toBe(0);
    expect(pose.bodySway).toBeCloseTo(0);
  }
});

it('preserves weight shift at the instant a step is interrupted', () => {
  const motion = createIdleMotion(() => .5);
  motion.preview();
  const walking = advance(motion, 1.32);
  const stopped = motion.tick(0, false);
  expect(stopped.bodySway).toBeCloseTo(walking.bodySway, 8);
  expect(stopped.bodyLean).toBeCloseTo(walking.bodyLean, 8);
});

it('finishes the settling step when attention is released before the foot lands', () => {
  const motion = createIdleMotion(() => .5);
  motion.preview();
  advance(motion, 1.32);
  const interrupted = motion.tick(1 / 60, false);
  expect(interrupted.leftFootLift + interrupted.rightFootLift).toBeGreaterThan(.01);
  expect(motion.tick(0, true)).toEqual(interrupted);
  const settled = advance(motion, 1);
  expect(settled.yaw).toBeCloseTo(0);
  expect(settled.leftFootLift + settled.rightFootLift).toBe(0);
});

it('lets a conversation interrupt homecoming and resumes from that location later', () => {
  const motion = createIdleMotion(() => .5);
  motion.preview(); advance(motion, 2.7); motion.returnHome();
  const returning = advance(motion, 1);
  motion.release();
  expect(advance(motion, 5, false).x).toBe(returning.x);
  expect(advance(motion, 2).x).toBe(returning.x);
  expect(advance(motion, 8).x).toBeCloseTo(0);
});

it('gentle mode suppresses travel without repeatedly restarting or moving the character', () => {
  const motion = createIdleMotion(() => .5);
  expect(advance(motion, 100, true, true).x).toBe(0);
  motion.preview();
  const walking = advance(motion, 2);
  const quiet = advance(motion, 100, true, true);
  expect(quiet.x).toBe(walking.x);
  expect(quiet.height).toBe(0);
  expect(quiet.leftFootLift).toBe(0);
  expect(quiet.rightFootLift).toBe(0);
});

it('reset clears travel transforms before animation inspection', () => {
  const motion = createIdleMotion(() => .5);
  motion.preview(); advance(motion, 2);
  motion.reset();
  expect(addTravel(neutralPose, motion.tick(0, true))).toEqual(neutralPose);
});

it('alternates lifted feet instead of lifting both together', () => {
  const motion = createIdleMotion(() => .5);
  motion.preview();
  let leftSteps = 0;
  let rightSteps = 0;
  for (let index = 0; index < 240; index += 1) {
    const pose = motion.tick(1 / 60, true);
    expect(pose.leftFootLift * pose.rightFootLift).toBe(0);
    if (pose.leftFootLift > .03) leftSteps += 1;
    if (pose.rightFootLift > .03) rightSteps += 1;
  }
  expect(leftSteps).toBeGreaterThan(10);
  expect(rightSteps).toBeGreaterThan(10);
});

it('inspection is deterministic and clamps to the review clip bounds', () => {
  expect(sampleWaddle(2)).toEqual(sampleWaddle(2));
  expect(sampleWaddle(-1)).toEqual(sampleWaddle(0));
  expect(sampleWaddle(1000)).toEqual(sampleWaddle(4));
  expect(sampleWaddle(2).x).toBeLessThan(-.1);
});

it('keeps the supporting foot stationary on the floor while the body advances', () => {
  const motion = createIdleMotion(() => .5);
  motion.preview();
  let previous = motion.tick(0, true);
  let contacts = 0;
  for (let frame = 0; frame < 240; frame += 1) {
    const next = motion.tick(1 / 60, true);
    if (Math.abs(next.x - previous.x) > .0001 && next.yaw === previous.yaw) {
      for (const side of ['left', 'right'] as const) {
        if (previous[`${side}FootLift`] > 1e-8 || next[`${side}FootLift`] > 1e-8) continue;
        const position = (pose: typeof next) => pose.x
          + Math.sin(pose.yaw) * (.08 + pose[`${side}FootStride`]);
        expect(Math.abs(position(next) - position(previous))).toBeLessThan(.00001);
        contacts += 1;
      }
    }
    previous = next;
  }
  expect(contacts).toBeGreaterThan(30);
});

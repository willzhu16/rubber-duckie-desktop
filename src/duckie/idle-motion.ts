import type { Pose } from './types';
import { createStepPlan } from './footsteps';

export type TravelPose = Pick<Pose, 'x' | 'yaw' | 'height' | 'roll' | 'headYaw'
  | 'leftFootLift' | 'rightFootLift' | 'leftFootStride' | 'rightFootStride'
  | 'leftFootSide' | 'rightFootSide' | 'leftFootYaw' | 'rightFootYaw'
  | 'bodySway' | 'bodyLean' | 'bodyOffset' | 'headTilt' | 'wing'>;
const still = (): TravelPose => ({ x: 0, yaw: 0, height: 0, roll: 0, headYaw: 0,
  leftFootLift: 0, rightFootLift: 0, leftFootStride: 0, rightFootStride: 0,
  leftFootSide: 0, rightFootSide: 0, leftFootYaw: 0, rightFootYaw: 0,
  bodySway: 0, bodyLean: 0, bodyOffset: 0, headTilt: 0, wing: 0 });
type Phase = 'rest' | 'turn' | 'walk' | 'settle';

/** Adds occasional bounded excursions; attention freezes translation and homecoming precedes authored gags. */
export function createIdleMotion(random: () => number = Math.random) {
  let pose = still();
  let phase: Phase = 'rest';
  let elapsed = 0;
  let pause = 12 + random() * 10;
  let start = 0;
  let destination = 0;
  let plan: ReturnType<typeof createStepPlan> | undefined;
  let homeRequested = false;
  let attentive = false;

  function turnTo(target: number) {
    start = pose.x; destination = target;
    plan = createStepPlan(pose, pose.x, Math.sign(target - start) * Math.PI / 2, 2, .24);
    elapsed = 0; phase = 'turn';
  }

  function settle() {
    plan = createStepPlan(pose, pose.x, 0, 2, .24);
    elapsed = 0; phase = 'settle';
  }

  function rest() {
    phase = 'rest'; elapsed = 0;
    pause = pose.x < -.01 ? 4 + random() * 3 : 18 + random() * 12;
    pose = { ...still(), x: pose.x };
  }

  function sampleWalk() {
    pose = plan!.sample(elapsed);
    if (elapsed >= plan!.duration) settle();
  }

  function sampleTurn() {
    pose = plan!.sample(elapsed);
    if (elapsed < plan!.duration) return;
    if (phase === 'settle') rest();
    else {
      phase = 'walk'; elapsed = 0;
      plan = createStepPlan(pose, destination, pose.yaw, Math.max(2, Math.ceil(Math.abs(destination - start) / .16)), .4);
    }
  }

  return {
    tick(delta: number, canWander: boolean, gentle = false): TravelPose {
      const step = Math.max(0, Math.min(.05, delta));
      if (!canWander || gentle) {
        if (!attentive) {
          settle(); attentive = true;
        }
        elapsed += step;
        pose = gentle ? { ...still(), x: pose.x, yaw: pose.yaw } : plan!.sample(elapsed);
        return { ...pose };
      }
      if (attentive) {
        attentive = false;
        if (elapsed >= plan!.duration) rest();
        else phase = 'settle';
      }
      if (homeRequested && phase !== 'walk' && phase !== 'turn' && Math.abs(pose.x) > .001) turnTo(0);
      elapsed += step;
      if (phase === 'rest' && elapsed >= pause && !homeRequested) {
        turnTo(pose.x < -.01 ? 0 : -.42 - random() * .18);
      }
      if (phase === 'walk') sampleWalk();
      else if (phase !== 'rest') sampleTurn();
      return { ...pose };
    },
    returnHome() {
      homeRequested = true;
      if (Math.abs(pose.x) > .001) turnTo(0);
      else settle();
    },
    atHome() { return Math.abs(pose.x) < .001 && Math.abs(pose.yaw) < .001 && phase === 'rest'; },
    release() { homeRequested = false; },
    reset() { pose = still(); phase = 'rest'; elapsed = 0; pause = 12 + random() * 10;
      homeRequested = false; attentive = false; },
    preview() { homeRequested = false; attentive = false; turnTo(pose.x < -.01 ? 0 : -.54); },
  };
}

/** Composes travel after pose blending so stopping cannot produce a trailing positional slide. */
export function addTravel(pose: Pose, travel: TravelPose): Pose {
  return { ...pose, x: pose.x + travel.x, yaw: pose.yaw + travel.yaw,
    height: pose.height + travel.height, roll: pose.roll + travel.roll, headYaw: pose.headYaw + travel.headYaw,
    leftFootLift: travel.leftFootLift, rightFootLift: travel.rightFootLift,
    leftFootStride: travel.leftFootStride, rightFootStride: travel.rightFootStride,
    leftFootSide: travel.leftFootSide, rightFootSide: travel.rightFootSide,
    leftFootYaw: travel.leftFootYaw, rightFootYaw: travel.rightFootYaw,
    bodySway: travel.bodySway, bodyLean: travel.bodyLean, bodyOffset: pose.bodyOffset + travel.bodyOffset,
    headTilt: pose.headTilt + travel.headTilt, wing: pose.wing + travel.wing };
}

/** Provides a deterministic four-second inspection of one excursion without changing the live controller. */
export function sampleWaddle(time: number): TravelPose {
  const motion = createIdleMotion(() => .5);
  motion.preview();
  const duration = Math.max(0, Math.min(4, time));
  let pose = motion.tick(0, true);
  for (let elapsed = 0; elapsed < duration; elapsed += 1 / 60) {
    pose = motion.tick(Math.min(1 / 60, duration - elapsed), true);
  }
  return pose;
}

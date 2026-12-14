import { neutralPose, NAP_DURATION, WAKE_DURATION, WAKE_SPEED, PECK_DURATION, FLIGHT_DURATION,
  PREEN_DURATION, SNEEZE_DURATION } from './types';
import type { FlipOutcome, Pose } from './types';

type Keyframe = [number, Partial<Pose>];

function complete(frames: Keyframe[]): Array<[number, Pose]> {
  let previous = { ...neutralPose };
  return frames.map(([time, changes]) => {
    previous = { ...previous, ...changes };
    return [time, previous];
  });
}

const failure = complete([
  [0, {}], [.5, { bodyOffset: -.14, squash: .94, headPitch: -.08, wing: .12 }],
  [.68, { height: .15, bodyOffset: 0, squash: 1.04, headPitch: 0, wing: .4 }],
  [1.05, { height: 1.22, pitch: -1, squash: 1, wing: .65, feet: -.25 }],
  [1.3, { height: 1.05, pitch: -1.8, wing: .8 }],
  [1.62, { height: .3, pitch: -Math.PI / 2, wing: .45, scaleZ: 1 }],
  [1.72, { height: -.10, scaleX: 1.16, scaleZ: .65, eyes: .06, wing: .7 }],
  [1.88, { height: .75, pitch: -1.4, scaleX: .94, scaleZ: 1.05, eyes: 1 }],
  [2.14, { height: .95, pitch: -.45, scaleX: 1, scaleZ: 1, wing: .45 }],
  [2.46, { height: 0, pitch: 0, bodyOffset: -.12, squash: .92, feet: 0, wing: .15 }],
  [2.68, { bodyOffset: 0, squash: 1, wing: 0 }],
  [3.1, { deadpan: 1, headTilt: .10, headYaw: -.14 }],
  [4.4, { deadpan: 1, headTilt: .10, headYaw: -.14 }],
  [5.2, { ...neutralPose }],
]);

const success = complete([
  [0, {}], [.5, { bodyOffset: -.14, squash: .94, headPitch: -.08, wing: .12 }],
  [.68, { height: .15, bodyOffset: 0, squash: 1.04, headPitch: 0, wing: .4 }],
  [1.04, { height: 1.45, pitch: -1.7, squash: 1, wing: .55, feet: -.2 }],
  [1.3, { height: 1.55, pitch: -4.4 }],
  [1.65, { height: 0, pitch: -Math.PI * 2, bodyOffset: -.12, squash: .93, feet: 0, wing: .1 }],
  [1.9, { bodyOffset: 0, squash: 1, wing: 0 }],
  [2.25, { wing: .85, beak: .65, headPitch: -.08 }],
  [2.6, { wing: .55, beak: .2, headYaw: -.16 }],
  [3.1, { wing: .85, beak: .6, headYaw: .16 }],
  [3.6, { wing: .4, beak: .2, headYaw: 0 }],
  [4.4, { wing: .25, beak: .1, headPitch: -.04 }],
  [5.2, { ...neutralPose, pitch: -Math.PI * 2 }],
]);

const nap = complete([
  [0, {}], [.35, { yaw: 1.9, headYaw: .12 }],
  [1.2, { x: .50, z: -.15, yaw: 1.9, headYaw: 0 }],
  [1.65, { x: .75, z: -.25, height: .65, pitch: .65, wing: .25 }],
  [2.05, { x: 1.43, z: -.67, height: 1.05, pitch: Math.PI, yaw: 0, wing: .05 }],
  [2.45, { height: .30, squeeze: .95, scaleY: .85, eyes: .2, boxWobble: .6, boxBulge: .6 }],
  [4.35, { height: .30, squeeze: .95, scaleY: .85, boxWobble: .6 }],
  [4.52, { height: .37, scaleX: 1.12, scaleZ: 1.12, boxWobble: 1, boxBulge: 1 }],
  [4.72, { height: -.44, scaleX: .18, scaleY: .18, scaleZ: .18, boxWobble: 1, boxBulge: .9 }],
  [4.9, { hidden: 1, boxWobble: -.4, eyes: .03, boxBulge: .35 }],
  [5.3, { boxWobble: 0, sleepZ: 1, boxBulge: 0 }],
  [NAP_DURATION, { sleepZ: 1 }],
]);

const waking = complete([
  [0, { ...nap[nap.length - 1][1], sleepZ: 0 }],
  [.18, { pitch: 0, squeeze: 0, eyes: 1, boxBulge: .45 }],
  [.38, { hidden: 0, scaleX: .28, scaleY: .24, scaleZ: .28, boxBulge: .9 }],
  [.57, { height: -.27, scaleX: .36, scaleY: .65, scaleZ: .36, wing: .15, boxBulge: 1 }],
  [.76, { height: .64, scaleX: .7, scaleY: 1.08, scaleZ: .7, wing: .9, boxBulge: -.65 }],
  [.98, { height: 1.2, scaleX: 1, scaleY: 1, scaleZ: 1, wing: .9, boxBulge: -.4 }],
  [1.3, { x: 1.17, z: -.5, height: 1.15, pitch: .06, boxBulge: .18 }],
  [1.65, { x: .75, z: -.25, height: .88, roll: .05, boxBulge: -.06 }],
  [1.95, { boxBulge: 0 }],
  [2.15, { x: .2, z: -.05, height: .35, roll: -.03, pitch: 0 }],
  [2.5, { x: 0, z: 0, height: 0, roll: 0, wing: .2, bodyOffset: -.1, squash: .94 }],
  [2.75, { ...neutralPose }], [WAKE_DURATION, {}],
]);

const pecking = complete([
  [0, {}], [.5, { headPitch: .2, headTilt: .08 }],
  [.9, { bodyPitch: .5, headPitch: .2, headTilt: 0, wing: .1 }],
  [1.16, { bodyPitch: 1.08, headPitch: .14 }],
  [1.43, { bodyPitch: .65, headPitch: .12 }],
  [1.8, { bodyPitch: 1.08, headPitch: .14 }],
  [2.15, { bodyPitch: .38, headPitch: -.08, wing: .22 }],
  [2.4, { bodyPitch: 1.12, headPitch: .18, bodyOffset: .06, eyes: .08 }],
  [2.55, { bodyPitch: .8, headPitch: -.18, bodyOffset: 0, wing: .45 }],
  [2.92, { bodyPitch: 0, headPitch: -.08, wing: 0, eyes: .5, headTilt: -.15 }],
  [3.3, { rightWing: 2.15, headTilt: -.24, headYaw: .12, deadpan: .8 }],
  [4.8, {}], [5.3, { rightWing: 0, headTilt: .1, headYaw: -.12, eyes: 1, deadpan: 1 }],
  [5.8, {}], [PECK_DURATION, { ...neutralPose }],
]);

const flying = complete([
  [0, {}], [.55, { headPitch: -.18, wing: .35 }],
  [.95, { bodyOffset: -.14, squash: .94, wing: .65 }],
  [1.18, { height: .28, bodyOffset: 0, squash: 1.04, wing: 1.1, feet: -.15 }],
  [1.5, { height: .65, squash: 1, wing: 1.1, headPitch: -.12 }],
  [1.95, { height: .59, headPitch: .05 }],
  [2.25, { height: .36, headPitch: .18, eyes: 1 }],
  [2.55, { height: 0, bodyOffset: -.14, squash: .93, feet: 0, wing: .6, eyes: .1 }],
  [2.8, { height: .12, bodyOffset: 0, squash: 1, wing: .35, eyes: 1 }],
  [3.05, { height: 0, wing: 0, headPitch: 0 }],
  [3.5, { deadpan: 1, headTilt: .12, headYaw: -.12 }],
  [4.65, {}], [FLIGHT_DURATION, { ...neutralPose }],
]);

const preening = complete([
  [0, {}], [.55, { headYaw: .4, headPitch: .15, headTilt: -.1 }],
  [1.05, { rightWing: 1.45, headYaw: .68, headPitch: .27, headTilt: -.15, eyes: .7 }],
  [1.4, { headPitch: .32, beak: .16 }], [1.65, { headPitch: .2, beak: 0 }],
  [1.95, { headPitch: .32, beak: .12 }], [2.2, { headPitch: .2, beak: 0 }],
  [2.65, { rightWing: 0, headYaw: 0, headPitch: 0, headTilt: 0, eyes: 1 }],
  [2.95, { wing: .4, squash: .97, bodyOffset: -.03, eyes: .3 }],
  [3.55, { wing: 0, squash: 1, bodyOffset: 0, eyes: 1 }],
  [3.95, { headPitch: -.1, headTilt: .1, deadpan: .35 }],
  [4.75, {}], [PREEN_DURATION, { ...neutralPose }],
]);

const sneezing = complete([
  [0, {}], [.65, { headPitch: -.12, eyes: .7, beak: .12 }],
  [1.15, { headPitch: -.22, headTilt: -.06, eyes: .4, beak: .32, wing: .12 }],
  [1.5, { headPitch: -.06, headTilt: 0, eyes: .8, beak: 0, wing: .04 }],
  [1.95, { headPitch: -.27, eyes: .3, beak: .4, wing: .16, squash: 1.02 }],
  [2.13, { bodyPitch: .24, headPitch: .32, eyes: .03, beak: .85,
    wing: .7, squash: .94, bodyOffset: -.06 }],
  [2.36, { bodyPitch: 0, headPitch: -.08, eyes: 1, beak: .15,
    wing: .22, squash: 1.02, bodyOffset: 0 }],
  [2.65, { headPitch: 0, beak: 0, wing: 0, squash: 1 }],
  [3.05, { headYaw: -.25, headTilt: .08 }],
  [3.5, { headYaw: .22, headTilt: -.05 }],
  [3.95, { headYaw: 0, headTilt: .08, deadpan: .85 }],
  [4.3, {}], [SNEEZE_DURATION, { ...neutralPose }],
]);

function sample(frames: Array<[number, Pose]>, time: number): Pose {
  const index = frames.findIndex(([at]) => at >= time);
  if (index === 0) return { ...frames[0][1] };
  if (index < 0) return { ...frames[frames.length - 1][1] };
  const [startTime, start] = frames[index - 1];
  const [endTime, end] = frames[index];
  const fraction = (time - startTime) / (endTime - startTime);
  const weight = fraction * fraction * (3 - 2 * fraction);
  const result = { ...start };
  for (const key of Object.keys(result) as Array<keyof Pose>) {
    result[key] += (end[key] - start[key]) * weight;
  }
  return result;
}

/** Samples either authored gag without choosing a new random outcome per frame. */
export function sampleFlip(time: number, outcome: FlipOutcome): Pose {
  return sample(outcome === 'success' ? success : failure, time);
}

/** Samples two curious taps, an overcommitted peck, and a one-wing headache rub. */
export function samplePeck(time: number): Pose {
  const pose = sample(pecking, time);
  if (time > 3.3 && time < 4.8) {
    const rub = Math.sin((time - 3.3) / 1.5 * Math.PI);
    pose.rightWing += Math.sin((time - 3.3) * 13) * .13 * rub;
    pose.headTilt += Math.sin((time - 3.3) * 13) * .035 * rub;
  }
  return pose;
}

/** Samples an eager takeoff, frantic airborne flutter, and a small defeated rebound. */
export function sampleFlight(time: number): Pose {
  const pose = sample(flying, time);
  if (time > .95 && time < 2.55) {
    const flutter = Math.sin((time - .95) / 1.6 * Math.PI);
    pose.wing += Math.sin((time - .95) * 38) * .7 * flutter;
    pose.paddle = Math.sin((time - .95) * 22) * .15 * flutter;
  }
  return pose;
}

/** Samples a fussy wing tidy, a feather shake and a small self-satisfied pose. */
export function samplePreen(time: number): Pose {
  const pose = sample(preening, time);
  if (time > 2.95 && time < 3.55) {
    const ruffle = Math.sin((time - 2.95) / .6 * Math.PI);
    pose.bodyPitch = Math.sin((time - 2.95) * 32) * .035 * ruffle;
    pose.headYaw += Math.sin((time - 2.95) * 32 - .6) * .09 * ruffle;
    pose.wing += Math.sin((time - 2.95) * 32) * .12 * ruffle;
  }
  return pose;
}

/** Samples a false-start sneeze, a planted-foot recoil and a discreet look around. */
export function sampleSneeze(time: number): Pose {
  return sample(sneezing, time);
}

/** Samples approach, rim struggle, squeeze-through and settled sleep at the box. */
export function sampleNap(time: number, waking = false): Pose {
  const pose = sample(nap, time);
  const walking = time > .35 && time < 1.2 ? Math.sin((time - .35) / .85 * Math.PI) : 0;
  const struggling = time > 2.45 && time < 4.35 ? Math.sin((time - 2.45) / 1.9 * Math.PI) : 0;
  pose.paddle = Math.sin(time * (waking ? 8 : 21)) * (.22 * walking + .65 * struggling);
  pose.height += Math.abs(Math.sin(time * 16)) * .035 * walking;
  pose.height += Math.sin(time * 14) * .025 * struggling;
  pose.boxWobble += Math.sin(time * 21) * .15 * struggling;
  pose.boxBulge += Math.sin(time * 21) * .07 * struggling;
  if (waking) { pose.sleepZ = 0; pose.eyes = 1; }
  return pose;
}

/** Keeps early cancellations short; once committed, Duckie goes through and emerges head first. */
export function wakeDuration(wakeFrom: number): number {
  if (wakeFrom < 1.2) return wakeFrom / WAKE_SPEED;
  return Math.max(0, (4.9 - wakeFrom) / WAKE_SPEED) + WAKE_DURATION;
}

/** Samples an upright pop, rapid wing flutter, soft landing, and the box's narrowing recoil. */
export function sampleWake(elapsed: number, wakeFrom: number): Pose {
  if (wakeFrom < 1.2) return sampleNap(Math.max(0, wakeFrom - elapsed * WAKE_SPEED), true);
  const lead = Math.max(0, (4.9 - wakeFrom) / WAKE_SPEED);
  if (elapsed < lead) return sampleNap(wakeFrom + elapsed * WAKE_SPEED);
  const time = elapsed - lead;
  const pose = sample(waking, time);
  if (time < .18) {
    const start = sampleNap(Math.max(4.9, wakeFrom));
    const fraction = time / .18;
    const remaining = 1 - fraction * fraction * (3 - 2 * fraction);
    pose.boxBulge += start.boxBulge * remaining;
    pose.boxWobble += start.boxWobble * remaining;
    pose.sleepZ = start.sleepZ * remaining;
  }
  const flutter = time > .76 && time < 2.5 ? Math.sin((time - .76) / 1.74 * Math.PI) : 0;
  pose.wing += Math.sin((time - .76) * 32) * .55 * flutter;
  pose.paddle = Math.sin(time * 19) * .12 * flutter;
  return pose;
}

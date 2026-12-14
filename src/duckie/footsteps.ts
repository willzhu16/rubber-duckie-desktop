import type { TravelPose } from './idle-motion';

interface Foot { x: number; z: number; yaw: number; lift: number }
interface Frame { x: number; yaw: number; feet: [Foot, Foot] }
const ease = (value: number) => {
  const progress = Math.max(0, Math.min(1, value));
  return progress * progress * (3 - 2 * progress);
};
const mix = (start: number, end: number, weight: number) => start + (end - start) * weight;
const moving = (from: Foot, to: Foot) => Math.hypot(from.x - to.x, from.z - to.z) > 1e-6
  || Math.abs(from.yaw - to.yaw) > 1e-6 || from.lift > 1e-6;

function footAt(x: number, yaw: number, side: number, stride = 0): Foot {
  return { x: x + Math.cos(yaw) * side + Math.sin(yaw) * (.08 + stride),
    z: -Math.sin(yaw) * side + Math.cos(yaw) * (.08 + stride), yaw, lift: 0 };
}

function frameFrom(pose: TravelPose): Frame {
  const feet = (['left', 'right'] as const).map((side, index) => {
    const foot = footAt(pose.x, pose.yaw, (index ? .34 : -.34) + pose[`${side}FootSide`],
      pose[`${side}FootStride`]);
    return { ...foot, yaw: pose.yaw + pose[`${side}FootYaw`], lift: pose[`${side}FootLift`] };
  }) as [Foot, Foot];
  return { x: pose.x, yaw: pose.yaw, feet };
}

function toPose(base: TravelPose, frame: Frame): TravelPose {
  const pose = { ...base, x: frame.x, yaw: frame.yaw, height: 0, roll: 0 };
  (['left', 'right'] as const).forEach((side, index) => {
    const foot = frame.feet[index];
    const offset = foot.x - frame.x;
    pose[`${side}FootSide`] = Math.cos(frame.yaw) * offset - Math.sin(frame.yaw) * foot.z
      - (index ? .34 : -.34);
    pose[`${side}FootStride`] = Math.sin(frame.yaw) * offset + Math.cos(frame.yaw) * foot.z - .08;
    pose[`${side}FootLift`] = foot.lift;
    pose[`${side}FootYaw`] = foot.yaw - frame.yaw;
  });
  return pose;
}

function interpolate(start: Frame, end: Frame, footIndex: number, progress: number): Frame {
  const swing = ease((progress - .16) / .68);
  const from = start.feet[footIndex];
  const to = end.feet[footIndex];
  const feet: [Foot, Foot] = [{ ...start.feet[0] }, { ...start.feet[1] }];
  feet[footIndex] = { x: mix(from.x, to.x, swing), z: mix(from.z, to.z, swing),
    yaw: mix(from.yaw, to.yaw, swing), lift: from.lift * (1 - swing)
      + (moving(from, to) ? Math.sin(Math.PI * swing) * .075 : 0) };
  return { x: mix(start.x, end.x, ease(progress)), yaw: mix(start.yaw, end.yaw, ease(progress)), feet };
}

/** Plans alternating support contacts in world space, including a final gathering step at the destination. */
export function createStepPlan(from: TravelPose, x: number, yaw: number, steps: number, stepSeconds: number) {
  const frames = [frameFrom(from)];
  const first = from.rightFootLift > Math.max(1e-5, from.leftFootLift) ? 1 : 0;
  for (let index = 0; index <= steps; index += 1) {
    const progress = Math.min(1, (index + 1) / steps);
    const next = { x: mix(from.x, x, progress), yaw: mix(from.yaw, yaw, progress),
      feet: [...frames[index].feet] as [Foot, Foot] };
    const swing = (index + first) % 2;
    next.feet[swing] = footAt(next.x, next.yaw, swing ? .34 : -.34);
    frames.push(next);
  }
  const duration = (frames.length - 1) * stepSeconds;
  return { duration, sample(time: number): TravelPose {
    const bounded = Math.max(0, Math.min(duration, time));
    const index = Math.min(frames.length - 2, Math.floor(bounded / stepSeconds));
    const progress = Math.min(1, (bounded - index * stepSeconds) / stepSeconds);
    const swing = (index + first) % 2;
    const pose = toPose(from, interpolate(frames[index], frames[index + 1], swing, progress));
    const weight = moving(frames[index].feet[swing], frames[index + 1].feet[swing])
      ? Math.sin(Math.PI * progress) ** 2 : 0;
    const carry = index === 0 ? 1 - ease(progress / .4) : 0;
    pose.bodySway = (swing ? -.065 : .065) * weight + from.bodySway * carry;
    pose.bodyLean = (swing ? .045 : -.045) * weight + from.bodyLean * carry;
    pose.bodyOffset = .012 * weight + from.bodyOffset * carry;
    pose.headTilt = -(swing ? .045 : -.045) * weight * .7 + from.headTilt * carry;
    pose.headYaw = -pose.yaw * .10;
    pose.wing = .08 * weight + from.wing * carry;
    return pose;
  } };
}

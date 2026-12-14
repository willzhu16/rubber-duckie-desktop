import { neutralPose, FLIP_DURATION, SPEECH_DURATION, NAP_DURATION, SUCCESS_CHANCE,
  PECK_DURATION, FLIGHT_DURATION, PREEN_DURATION, SNEEZE_DURATION } from './types';
import type { State, Pose, FlipOutcome } from './types';
import { sampleFlip, sampleNap, sampleWake, wakeDuration, samplePeck, sampleFlight,
  samplePreen, sampleSneeze } from './clips';
export * from './types';

/** Owns turn identity so interrupted work can never restart Duckie's speech. Times are seconds. */
export function createBehavior(random: () => number = Math.random) {
  let state: State = 'idle';
  let startedAt = 0;
  let generation = 0;
  let outcome: FlipOutcome = 'failure';
  let wakeFrom = 0;
  let afterWake: State = 'idle';
  let pending: { id: number; due: number } | undefined;
  function enter(next: State, now: number) {
    state = next;
    startedAt = now;
  }
  function act(next: State, now: number, forced?: FlipOutcome) {
    generation += 1;
    pending = undefined;
    if (next === 'waking') {
      wakeFrom = NAP_DURATION;
      afterWake = 'idle';
      enter('waking', now);
      return;
    }
    if (next === 'performing') outcome = forced ?? (random() < SUCCESS_CHANCE ? 'success' : 'failure');
    if (state === 'sleeping' && next !== 'sleeping') {
      wakeFrom = Math.min(NAP_DURATION, Math.max(0, now - startedAt));
      afterWake = next;
      enter('waking', now);
    } else if (state === 'waking') afterWake = next;
    else enter(next, now);
  }
  function acceptReply(id: number, now: number) {
    if (id !== generation || state !== 'thinking') return false;
    pending = undefined;
    enter('speaking', now);
    return true;
  }
  return {
    act,
    acceptReply,
    beginReply(now: number, delay: number) {
      act('thinking', now);
      pending = { id: generation, due: now + Math.max(0, delay) };
      return generation;
    },
    tick(now: number) {
      if (state === 'waking' && now >= startedAt + wakeDuration(wakeFrom)) enter(afterWake, now);
      if (pending && now >= pending.due) acceptReply(pending.id, now);
      if (state === 'speaking' && now >= startedAt + SPEECH_DURATION) enter('idle', now);
      if (state === 'performing' && now >= startedAt + FLIP_DURATION) enter('idle', now);
      if (state === 'pecking' && now >= startedAt + PECK_DURATION) enter('idle', now);
      if (state === 'flying' && now >= startedAt + FLIGHT_DURATION) enter('idle', now);
      if (state === 'preening' && now >= startedAt + PREEN_DURATION) enter('idle', now);
      if (state === 'sneezing' && now >= startedAt + SNEEZE_DURATION) enter('idle', now);
      return { state, elapsed: Math.max(0, now - startedAt), generation, outcome, wakeFrom };
    },
  };
}

function smooth(value: number) {
  const clamped = Math.max(0, Math.min(1, value));
  return clamped * clamped * (3 - 2 * clamped);
}

function blink(time: number) {
  const phase = ((time % 8.3) + 8.3) % 8.3;
  const pulses = [2.7, 6.4, 6.72].map((start) => Math.max(0, 1 - Math.abs(phase - start) / .09));
  return 1 - .97 * Math.max(...pulses);
}

function heldGlance(time: number) {
  const phase = ((time % 13) + 13) % 13;
  return .09 * smooth((phase - 4) / .65) * (1 - smooth((phase - 6.4) / .7));
}

/** Samples state-driven motion; optional audio energy controls only the speaking pose. */
export function samplePose(state: State, elapsed: number, time: number, gentle = false,
  outcome: FlipOutcome = 'failure', wakeFrom = NAP_DURATION, voice?: number): Pose {
  const pose = { ...neutralPose };
  if (gentle) return { ...pose, headTilt: state === 'listening' ? 0.12 : 0,
    eyes: state === 'sleeping' ? 0.07 : 1 };
  if (state === 'performing') return sampleFlip(elapsed, outcome);
  if (state === 'pecking') return samplePeck(elapsed);
  if (state === 'flying') return sampleFlight(elapsed);
  if (state === 'preening') return samplePreen(elapsed);
  if (state === 'sneezing') return sampleSneeze(elapsed);
  if (state === 'sleeping') return sampleNap(elapsed);
  if (state === 'waking') return sampleWake(elapsed, wakeFrom);
  pose.squash = 1 + Math.sin(time * 1.5) * .004;
  pose.headYaw = heldGlance(time);
  pose.eyes = blink(time);
  if (state === 'listening') Object.assign(pose, {
    headTilt: .11 + .04 * (1 - smooth(elapsed / 1.2)),
    headPitch: .06 * Math.sin(Math.PI * smooth(elapsed / .9)), headYaw: .025,
  });
  if (state === 'thinking') Object.assign(pose, {
    headTilt: -.07, headPitch: -.07, headYaw: -.14 * smooth(elapsed / .6),
  });
  if (state === 'speaking') Object.assign(pose, {
    beak: voice === undefined
      ? Math.max(0, Math.sin(elapsed * 13)) * (0.3 + 0.7 * Math.abs(Math.sin(elapsed * 2.8)))
      : Math.min(1, Math.max(0, voice * 5)),
    headTilt: Math.sin(elapsed * 1.8) * 0.06, headPitch: Math.sin(elapsed * 3) * 0.025,
    wing: Math.sin(elapsed * 1.5) * 0.08,
  });
  return pose;
}

/** Blends in seconds, keeping the same response at different display refresh rates. */
export function blendPose(current: Pose, target: Pose, delta: number): Pose {
  const weight = 1 - Math.exp(-Math.max(0, delta) * 13);
  const result = { ...current };
  for (const key of Object.keys(current) as Array<keyof Pose>) {
    const difference = key === 'pitch'
      ? Math.atan2(Math.sin(target[key] - current[key]), Math.cos(target[key] - current[key]))
      : target[key] - current[key];
    result[key] += difference * weight;
  }
  return result;
}

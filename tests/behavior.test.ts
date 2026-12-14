import { describe, expect, it } from 'vitest';
import { blendPose, createBehavior, FLIP_DURATION, NAP_DURATION, samplePose, SPEECH_DURATION } from '../src/duckie/behavior';

describe('conversation ownership', () => {
  it('acknowledges a reply immediately while holding speech for its simulated delay', () => {
    const behavior = createBehavior();
    behavior.beginReply(10, 2);
    expect(behavior.tick(10).state).toBe('thinking');
    expect(behavior.tick(11.99).state).toBe('thinking');
    expect(behavior.tick(12).state).toBe('speaking');
  });
  it('rejects delayed output after the user interrupts', () => {
    const behavior = createBehavior();
    const oldTurn = behavior.beginReply(0, 2);
    behavior.act('listening', 1);
    expect(behavior.acceptReply(oldTurn, 3)).toBe(false);
    expect(behavior.tick(5).state).toBe('listening');
  });
  it('a newer reply supersedes an older turn', () => {
    const behavior = createBehavior();
    const oldTurn = behavior.beginReply(0, 4);
    const newTurn = behavior.beginReply(1, 2);
    expect(behavior.acceptReply(oldTurn, 2)).toBe(false);
    expect(behavior.acceptReply(newTurn, 2)).toBe(true);
    expect(behavior.acceptReply(newTurn, 3)).toBe(false);
  });
  it('stops active speech on listening, without a later automatic restart', () => {
    const behavior = createBehavior();
    behavior.beginReply(0, 0);
    behavior.tick(0);
    behavior.act('listening', 0.5);
    expect(behavior.tick(30).state).toBe('listening');
  });
  it('sleep cancels a pending reply and persists until an explicit action', () => {
    const behavior = createBehavior();
    behavior.beginReply(0, 1);
    behavior.act('sleeping', 0.5);
    expect(behavior.tick(100).state).toBe('sleeping');
    behavior.act('idle', 101);
    expect(behavior.tick(101).state).toBe('waking');
    expect(behavior.tick(104).state).toBe('idle');
  });
  it('returns to idle after speech and after a complete gag', () => {
    const behavior = createBehavior();
    behavior.beginReply(0, 0);
    behavior.tick(0);
    expect(behavior.tick(SPEECH_DURATION).state).toBe('idle');
    behavior.act('performing', 10);
    expect(behavior.tick(10 + FLIP_DURATION).state).toBe('idle');
  });
});

describe('motion', () => {
  it('uses audio energy only for speech and preserves authored gag expressions', () => {
    expect(samplePose('speaking', .8, .8, false, 'failure', NAP_DURATION, 0).beak).toBe(0);
    expect(samplePose('speaking', .8, .8, false, 'failure', NAP_DURATION, .1).beak).toBe(.5);
    expect(samplePose('speaking', .8, .8, true, 'failure', NAP_DURATION, .1).beak).toBe(0);
    for (const [state, time] of [['preening', 1.4], ['sneezing', 2.13], ['performing', 2.25]] as const) {
      const authored = samplePose(state, time, time, false, 'success');
      expect(samplePose(state, time, time, false, 'success', NAP_DURATION, 0).beak).toBe(authored.beak);
      expect(authored.beak).toBeGreaterThan(0);
    }
  });
  it('reserves the deadpan expression for the embarrassed beat, then releases it', () => {
    expect(samplePose('idle', 2.5, 2.5).deadpan).toBe(0);
    expect(samplePose('performing', 1, 1).deadpan).toBe(0);
    expect(samplePose('performing', 3.2, 3.2).deadpan).toBeGreaterThan(.8);
    expect(samplePose('performing', FLIP_DURATION, 0).deadpan).toBe(0);
    expect(samplePose('performing', 2.5, 2.5, true).deadpan).toBe(0);
  });
  it('keeps idle feet planted instead of bobbing the entire character', () => {
    for (let time = 0; time < 20; time += 0.1) {
      const pose = samplePose('idle', time, time);
      expect(pose.height).toBe(0);
      expect(pose.roll).toBe(0);
    }
  });
  it('gentle mode suppresses flips, bobbing, and simulated speech motion', () => {
    const still = samplePose('idle', 0, 0, true);
    for (const state of ['idle', 'thinking', 'speaking', 'performing'] as const) {
      expect(samplePose(state, 0.8, 13, true)).toEqual(still);
    }
  });
  it('blends with the same response over equal time at 30 and 120 FPS', () => {
    const start = samplePose('idle', 0, 1, true);
    const target = samplePose('listening', 0, 1, true);
    const integrate = (frames: number) => {
      let pose = start;
      for (let index = 0; index < frames; index += 1) pose = blendPose(pose, target, 1 / frames);
      return pose.headTilt;
    };
    expect(integrate(30)).toBeCloseTo(integrate(120), 10);
  });
  it('recovers from a full rotation without reversing through another whole spin', () => {
    const end = samplePose('performing', FLIP_DURATION, 0);
    const next = blendPose(end, samplePose('idle', 0, 0), 1 / 60);
    expect(Math.abs(next.pitch - end.pitch)).toBeLessThan(0.01);
  });
  it('all sampled poses remain finite with positive scale and visible eyes', () => {
    for (let index = 0; index <= 340; index += 1) {
      for (const state of ['idle', 'listening', 'thinking', 'speaking', 'performing', 'sleeping'] as const) {
        const pose = samplePose(state, index / 100, index / 100);
        expect(Object.values(pose).every(Number.isFinite)).toBe(true);
        expect(pose.squash).toBeGreaterThan(0);
        expect(pose.eyes).toBeGreaterThan(0);
      }
    }
  });
});

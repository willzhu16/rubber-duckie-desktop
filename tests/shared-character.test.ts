import { afterEach, expect, it, vi } from 'vitest';
import { createCharacter } from '../src/shared-character';
import type { State, Moment } from '../src/duckie/types';
import type { TravelPose } from '../src/duckie/idle-motion';

const render = vi.hoisted(() => vi.fn());
vi.mock('../src/duckie/scene', () => ({ createScene: async () => ({ render, dispose() {} }) }));

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  render.mockReset();
});

async function mount() {
  let time = 0;
  let frame: FrameRequestCallback;
  const motion = { matches: false };
  vi.spyOn(Math, 'random').mockReturnValue(.5);
  vi.spyOn(performance, 'now').mockImplementation(() => time);
  vi.stubGlobal('matchMedia', () => motion);
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => { frame = callback; return 1; });
  vi.stubGlobal('cancelAnimationFrame', vi.fn());
  const actions: State[] = [];
  let state: State = 'idle';
  let x = 0;
  let walked = false;
  render.mockImplementation((moment: Moment, _time, _delta, _gentle, _inspect, _voice, travel?: TravelPose) => {
    x = travel?.x ?? 0;
    if (x < -.1) walked = true;
    if (state !== moment.state && ['preening', 'pecking', 'sneezing', 'flying'].includes(moment.state)) {
      expect(x).toBeCloseTo(0);
      actions.push(moment.state);
    }
    state = moment.state;
  });
  const duck = await createCharacter({} as HTMLElement, new AbortController().signal);
  function advance(seconds: number) {
    for (let i = 0; i < seconds * 30; i++) { time += 1000 / 30; frame(time); }
    return { state, walked, x };
  }
  return { duck, advance, actions, motion };
}

it('waddles after waking and cycles through all four idle clips without consecutive repeats', async () => {
  const { advance, actions } = await mount();
  expect(advance(10).walked).toBe(false);
  expect(advance(45).walked).toBe(true);
  expect(actions).toHaveLength(1);
  advance(240);
  expect(new Set(actions.slice(0, 4))).toEqual(new Set(['preening', 'pecking', 'sneezing', 'flying']));
  expect(actions.length).toBeGreaterThan(4);
  expect(actions.every((action, i) => action !== actions[i - 1])).toBe(true);
});

it('interrupts a clip for conversation and waits for quiet after long replies', async () => {
  const { duck, advance, actions } = await mount();
  for (let i = 0; i < 60 && !actions.length; i++) advance(1);
  expect(actions).toHaveLength(1);
  for (const phase of ['listening', 'thinking', 'speaking'] as const) {
    duck.act(phase);
    expect(advance(1).state).toBe(phase);
    expect(advance(60).state).toBe(phase);
  }
  duck.act('idle');
  expect(advance(10).state).toBe('idle');
  expect(actions).toHaveLength(1);
  advance(45);
  expect(actions).toHaveLength(2);
});

it('respects reduced motion and resumes only after a fresh idle interval', async () => {
  const { motion, advance, actions } = await mount();
  motion.matches = true;
  expect(advance(90).walked).toBe(false);
  motion.matches = false;
  expect(advance(10).walked).toBe(false);
  expect(actions).toEqual([]);
  advance(45);
  expect(actions).toHaveLength(1);
});

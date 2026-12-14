import { createScene } from './duckie/scene';
import { createBehavior } from './duckie/behavior';
import { createIdleMotion } from './duckie/idle-motion';
import { createIdleGags } from './duckie/idle-gags';
import modelUrl from './duckie/duckie-pebble-v3.glb?url';
import type { State } from './duckie/types';

/** Adapts the shared renderer and pose contract to the companion interface. */
export async function createCharacter(host: HTMLElement, signal: AbortSignal) {
  const scene = await createScene(host, modelUrl, signal, true);
  const behavior = createBehavior();
  const travel = createIdleMotion();
  const gags = createIdleGags();
  const gentle = matchMedia('(prefers-reduced-motion: reduce)');
  let previous = performance.now() / 1000;
  let frame = 0;
  let disposed = false;
  let requested: State = 'waking';
  let stateStarted = previous;
  function draw() {
    const now = performance.now() / 1000;
    const delta = Math.min(now - previous, .1);
    let moment = behavior.tick(now);
    if (requested === 'speaking' && moment.state === 'idle') {
      moment.state = 'speaking'; moment.elapsed = now - stateStarted;
    }
    const action = gags.tick(delta, moment.state === 'idle' && !gentle.matches, travel.atHome());
    if (action) {
      behavior.act(action, now);
      moment = behavior.tick(now);
    }
    const movement = travel.tick(delta, moment.state === 'idle', gentle.matches);
    scene.render(moment, now, delta, gentle.matches, false, undefined, movement);
    previous = now;
    frame = requestAnimationFrame(draw);
  }
  function dispose() {
    if (disposed) return;
    disposed = true;
    cancelAnimationFrame(frame);
    scene.dispose();
  }
  behavior.act('waking', previous);
  signal.addEventListener('abort', dispose, { once: true });
  draw();
  return { act(state: State) {
    if (state === requested) return;
    requested = state; stateStarted = performance.now() / 1000;
    behavior.act(state, stateStarted);
  }, dispose };
}

interface DesktopBridge {
  quit(): void;
  interactive(value: boolean): void;
  expand(value: boolean): void;
  resize(scale: number): void;
  beginMove(): void;
  endMove(): void;
  setPushToTalk(enabled: boolean): Promise<void>;
  onPushToTalk(callback: (action: 'press' | 'release' | 'lost') => void): () => void;
  onInterrupt(callback: () => void): () => void;
}

declare global { interface Window { duckieDesktop?: DesktopBridge; } }

/** Enables native window interactions only when the isolated desktop preload supplies its narrow bridge. */
export function installDesktopControls(pet: HTMLElement) {
  const bridge = window.duckieDesktop;
  if (!bridge) return;
  document.documentElement.classList.add('desktop');
  const quit = document.getElementById('quit-duckie');
  if (quit && bridge.quit) {
    quit.hidden = false;
    quit.addEventListener('click', () => bridge.quit());
  }
  const hint = document.getElementById('duckie-hint');
  if (hint) hint.textContent = 'Click to talk · Drag to move';
  let interactive = false;
  const update = (target: EventTarget | null) => {
    const next = target instanceof Element && Boolean(target.closest('.panel, #duckie-toggle'));
    if (next !== interactive) { interactive = next; bridge.interactive(next); }
  };
  window.addEventListener('pointermove', (event) => update(event.target));
  document.documentElement.addEventListener('pointerleave', () => update(null));
  installPetDrag(pet, bridge);
}

function installPetDrag(pet: HTMLElement, bridge: DesktopBridge) {
  let start: { x: number; y: number } | undefined;
  let dragging = false;
  let suppressClick = false;
  let scale = 1;
  pet.addEventListener('wheel', (event) => {
    if (!event.deltaY || dragging) return;
    event.preventDefault();
    scale = Math.max(.6, Math.min(1.8, Math.round((scale - Math.sign(event.deltaY) * .1) * 10) / 10));
    document.documentElement.style.setProperty('--pet-scale', String(scale));
    bridge.resize(scale);
    if (start) { suppressClick = true; start = undefined; }
  }, { passive: false });
  const finish = () => { if (dragging) bridge.endMove(); start = undefined; dragging = false; };
  pet.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return;
    suppressClick = false; start = { x: event.clientX, y: event.clientY };
    pet.setPointerCapture(event.pointerId);
  });
  pet.addEventListener('pointermove', (event) => {
    if (!start || dragging || Math.hypot(event.clientX - start.x, event.clientY - start.y) < 5) return;
    dragging = true; suppressClick = true; bridge.beginMove();
  });
  pet.addEventListener('pointerup', finish);
  pet.addEventListener('pointercancel', finish);
  window.addEventListener('blur', finish);
  pet.addEventListener('click', (event) => {
    if (suppressClick) { event.stopImmediatePropagation(); event.preventDefault(); suppressClick = false; }
  }, { capture: true });
}

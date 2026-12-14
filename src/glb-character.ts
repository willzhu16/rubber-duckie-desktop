import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import type { CharacterProvider } from './character';
import { readCharacterModel } from './character-input';
import type { Phase } from './types';

export type ClipMap = Partial<Record<Phase, string>>;

function release(root: THREE.Object3D) {
  const resources = new Set<{ dispose(): void }>();
  const images = new Set<ImageBitmap>();
  root.traverse((node) => {
    if (!(node instanceof THREE.Mesh)) return;
    resources.add(node.geometry);
    if (node instanceof THREE.SkinnedMesh) resources.add(node.skeleton);
    for (const material of ([] as THREE.Material[]).concat(node.material)) {
      resources.add(material);
      for (const value of Object.values(material)) {
        if (!(value instanceof THREE.Texture)) continue;
        resources.add(value);
        if (typeof ImageBitmap !== 'undefined' && value.image instanceof ImageBitmap) images.add(value.image);
      }
    }
  });
  resources.forEach((resource) => resource.dispose());
  images.forEach((bitmap) => bitmap.close());
}

export function characterAnimations(root: THREE.Object3D, animations: THREE.AnimationClip[], clips: ClipMap) {
  for (const name of Object.values(clips)) {
    if (!animations.some((clip) => clip.name === name)) throw new Error(`Unknown animation clip: ${name}`);
  }
  const mixer = new THREE.AnimationMixer(root);
  const clipFor = (phase: Phase) => animations.find((clip) => clips[phase] !== undefined
    ? clip.name === clips[phase] : clip.name.toLowerCase() === phase);
  let active: THREE.AnimationAction | undefined;
  let currentPhase: Phase = 'idle';
  function act(phase: Phase) {
    currentPhase = phase;
    const clip = clipFor(phase) ?? clipFor('idle') ?? animations[0];
    if (!clip) return;
    const next = mixer.clipAction(clip);
    if (active !== next) { active?.stop(); active = next; next.reset().play(); }
  }
  act('idle');
  const bindings = {
    names: animations.map((clip) => clip.name), assignments: clips,
    bind(phase: Phase, name?: string) {
      if (name && !animations.some((clip) => clip.name === name)) throw new Error(`Unknown animation clip: ${name}`);
      if (name) clips[phase] = name;
      else delete clips[phase];
      act(currentPhase);
    },
  };
  return { act, bindings, update: (delta: number) => mixer.update(delta),
    dispose() { mixer.stopAllAction(); mixer.uncacheRoot(root); } };
}

/** Render an embedded glTF 2.0 asset using its own nodes, skeleton and animation clips. */
export function glbCharacter(label: string, model: File | string, clips: ClipMap = {}): CharacterProvider {
  const assignments = { ...clips };
  return { label, async mount(host, signal) {
    const bytes = await readCharacterModel(model, signal);
    signal.throwIfAborted();
    const manager = new THREE.LoadingManager();
    manager.setURLModifier((url) => {
      if (url.startsWith('blob:') || url.startsWith('data:')) return url;
      throw new Error('Export the GLB with buffers and textures embedded.');
    });
    const asset = await new GLTFLoader(manager).parseAsync(bytes, '');
    const root = asset.scene;
    let motion: ReturnType<typeof characterAnimations> | undefined;
    let renderer: THREE.WebGLRenderer | undefined;
    let observer: ResizeObserver | undefined;
    let frame = 0;
    function dispose() {
      cancelAnimationFrame(frame);
      observer?.disconnect();
      motion?.dispose();
      release(root);
      renderer?.dispose();
      // Browsers cap live WebGL contexts; release ours now instead of waiting for garbage collection.
      renderer?.forceContextLoss();
      renderer?.domElement.remove();
    }
    try {
      signal.throwIfAborted();
      const animation = motion = characterAnimations(root, asset.animations, assignments);
      const scene = new THREE.Scene();
      scene.add(root, new THREE.HemisphereLight(0xffffff, 0x777777, 2));
      const light = new THREE.DirectionalLight(0xffffff, 2);
      light.position.set(3, 4, 5); scene.add(light);
      const bounds = new THREE.Box3().setFromObject(root);
      if (bounds.isEmpty()) throw new Error('The character has no visible geometry.');
      const sphere = bounds.getBoundingSphere(new THREE.Sphere());
      const radius = Math.max(sphere.radius, .001);
      const camera = new THREE.PerspectiveCamera(35, 1, radius / 100, radius * 1000);
      const surface = renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
      surface.setPixelRatio(Math.min(devicePixelRatio, 2));
      surface.domElement.setAttribute('role', 'img');
      surface.domElement.setAttribute('aria-label', label);
      host.append(surface.domElement);
      const resize = () => {
        const width = Math.max(host.clientWidth, 1), height = Math.max(host.clientHeight, 1);
        camera.aspect = width / height;
        const distance = 1.15 * radius / Math.sin(THREE.MathUtils.degToRad(camera.fov / 2));
        camera.position.copy(sphere.center).z += distance / Math.min(camera.aspect, 1);
        camera.lookAt(sphere.center); camera.updateProjectionMatrix();
        surface.setSize(width, height);
      };
      observer = new ResizeObserver(resize); observer.observe(host); resize();
      const gentle = matchMedia('(prefers-reduced-motion: reduce)');
      let previous = performance.now();
      function draw(now: number) {
        animation.update(gentle.matches ? 0 : Math.min((now - previous) / 1000, .1));
        previous = now;
        surface.render(scene, camera);
        frame = requestAnimationFrame(draw);
      }
      frame = requestAnimationFrame(draw);
      return { act: animation.act, animations: animation.bindings, dispose };
    } catch (error) { dispose(); throw error; }
  } };
}

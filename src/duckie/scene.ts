import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { blendPose, samplePose } from './behavior';
import type { Moment } from './types';
import { createDuck } from './character';
import { createBox } from './box';
import { createSleepEffects } from './sleep-effects';
import { addTravel } from './idle-motion';
import type { TravelPose } from './idle-motion';

function addLighting(scene: THREE.Scene, shadowSize: number) {
  scene.add(new THREE.HemisphereLight(0xfff8e9, 0xb7a790, .45));
  const key = new THREE.DirectionalLight(0xfff4e7, 2.5);
  key.position.set(-4, 7, 5);
  key.castShadow = true;
  key.shadow.mapSize.set(shadowSize, shadowSize);
  Object.assign(key.shadow.camera, { left: -4, right: 4, top: 5, bottom: -3, near: 0.1, far: 20 });
  key.shadow.normalBias = 0.025;
  key.shadow.bias = -0.0001;
  key.shadow.radius = 4;
  scene.add(key);
  const rim = new THREE.DirectionalLight(0xffffff, .6);
  rim.position.set(3, 4, -4);
  scene.add(rim);
}

function addFloor(scene: THREE.Scene, transparent: boolean) {
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(200, 200),
    transparent ? new THREE.ShadowMaterial({ color: 0x211a12, opacity: .23 })
      : new THREE.MeshStandardMaterial({ color: 0xeae5d8, roughness: 1 }));
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -0.025;
  floor.receiveShadow = true;
  scene.add(floor);
}

function setupRenderer(container: HTMLElement, transparent: boolean) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: transparent });
  if (transparent) renderer.setClearColor(0x000000, 0);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 1;
  renderer.domElement.setAttribute('aria-label', 'A small golden duck beside its cardboard home');
  renderer.domElement.setAttribute('role', 'img');
  container.replaceChildren(renderer.domElement);
  return renderer;
}

/** Creates the local Three.js preview. Behavior and the clock are supplied by the caller. */
export async function createScene(container: HTMLElement,
  assetUrl: string, signal?: AbortSignal,
  transparent = false) {
  signal?.throwIfAborted();
  const asset = await new GLTFLoader().loadAsync(assetUrl);
  if (signal?.aborted) { disposeScene(asset.scene); signal.throwIfAborted(); }
  let duck: ReturnType<typeof createDuck>;
  let renderer: THREE.WebGLRenderer;
  try {
    duck = createDuck(asset.scene);
    renderer = setupRenderer(container, transparent);
  } catch (error) { disposeScene(asset.scene); throw error; }
  const scene = new THREE.Scene();
  if (!transparent) {
    scene.background = new THREE.Color(0xeae5d8);
    scene.fog = new THREE.Fog(0xeae5d8, 14, 30);
  }
  const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 50);
  let view = 'three-quarter';
  const gl = renderer.getContext();
  const info = gl.getExtension('WEBGL_debug_renderer_info');
  const software = info && /SwiftShader|llvmpipe|Microsoft Basic Render Driver/i.test(
    gl.getParameter(info.UNMASKED_RENDERER_WEBGL));
  const environment = new RoomEnvironment();
  const generator = new THREE.PMREMGenerator(renderer);
  const lighting = generator.fromScene(environment, .04, .1, 100, { size: software ? 64 : 256 });
  scene.environment = lighting.texture;
  scene.environmentIntensity = .32;
  environment.dispose();
  generator.dispose();
  addLighting(scene, software ? 512 : 2048);
  addFloor(scene, transparent);
  const box = createBox();
  const sleep = createSleepEffects(box);
  scene.add(duck.root, box.root, sleep.root);
  let pose = samplePose('idle', 0, 1);
  const resize = () => {
    const { width, height } = container.getBoundingClientRect();
    camera.aspect = width / Math.max(height, 1);
    const distance = transparent ? Math.max(7.4, 7.4 / Math.max(camera.aspect, .5))
      : camera.aspect < .9 ? 11 : 9.3;
    const angle = view === 'front' ? 0 : view === 'profile' ? Math.PI / 2 : .35;
    camera.position.set(-.35 + Math.sin(angle) * distance, 3.2, Math.cos(angle) * distance);
    camera.lookAt(-.35, 1.65, 0);
    camera.updateProjectionMatrix();
    renderer.setSize(width, height);
  };
  const observer = new ResizeObserver(resize);
  observer.observe(container);
  resize();
  let disposed = false;
  return { setView(next: string) { view = next; resize(); },
  render(moment: Moment, time: number, delta: number, gentle: boolean, inspect = false,
    voice?: number, travel?: TravelPose) {
    const { state, elapsed, outcome, wakeFrom } = moment;
    const target = samplePose(state, elapsed, time, gentle, outcome, wakeFrom, voice);
    const authored = ['performing', 'sleeping', 'waking', 'pecking', 'flying', 'preening', 'sneezing'].includes(state);
    pose = (authored && !gentle) || inspect ? target : blendPose(pose, target, delta);
    duck.apply(travel ? addTravel(pose, travel) : pose);
    sleep.apply(pose, time);
    renderer.render(scene, camera);
  }, dispose() {
    if (disposed) return;
    disposed = true;
    observer.disconnect();
    renderer.dispose();
    renderer.domElement.remove();
    lighting.dispose();
    sleep.dispose();
    disposeScene(scene);
  } };
}

function disposeScene(scene: THREE.Object3D) {
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  scene.traverse((object) => {
    if (object instanceof THREE.DirectionalLight) object.shadow.dispose();
    if (!(object instanceof THREE.Mesh)) return;
    geometries.add(object.geometry);
    const surfaces = Array.isArray(object.material) ? object.material : [object.material];
    surfaces.forEach((surface) => materials.add(surface));
  });
  geometries.forEach((geometry) => geometry.dispose());
  materials.forEach((surface) => surface.dispose());
}

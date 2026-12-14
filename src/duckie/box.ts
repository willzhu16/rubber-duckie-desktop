import * as THREE from 'three';
import type { Pose } from './types';

type Vector = [number, number, number];

function addBulge(geometry: THREE.BoxGeometry) {
  const expanded = geometry.clone();
  const points = expanded.attributes.position;
  for (let index = 0; index < points.count; index += 1) {
    const height = THREE.MathUtils.clamp(points.getY(index) / .74, 0, 1);
    const width = 1 + .32 * Math.sin(height * Math.PI) + .1 * height;
    points.setXYZ(index, points.getX(index) * width, points.getY(index) * .94,
      points.getZ(index) * width);
  }
  expanded.computeVertexNormals();
  geometry.morphAttributes.position = [points.clone()];
  geometry.morphAttributes.normal = [expanded.attributes.normal.clone()];
  expanded.dispose();
}

function panel(parent: THREE.Group, size: Vector, position: Vector,
  surface: THREE.Material, rotation = 0) {
  const geometry = new THREE.BoxGeometry(...size, 12, 12, 12);
  geometry.rotateZ(rotation);
  geometry.translate(...position);
  addBulge(geometry);
  const mesh = new THREE.Mesh(geometry, surface);
  mesh.castShadow = mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

/** Creates an elastic cardboard home with curved walls and a planted base. */
export function createBox() {
  const root = new THREE.Group();
  const cardboard = new THREE.MeshStandardMaterial({ color: 0xb68e65, roughness: .95 });
  const inside = new THREE.MeshStandardMaterial({ color: 0x9d7955, roughness: 1 });
  const tape = new THREE.MeshStandardMaterial({ color: 0xc6a579, roughness: .8 });
  const panels = [panel(root, [1, .04, .85], [0, .02, 0], inside)];
  for (const side of [-1, 1]) {
    panels.push(panel(root, [1, .69, .035], [0, .35, side * .425], cardboard));
    panels.push(panel(root, [.035, .69, .85], [side * .5, .35, 0], cardboard));
    panels.push(panel(root, [.4, .025, .85], [side * .68, .74, 0], cardboard, side * .24));
  }
  panels.push(panel(root, [.14, .4, .004], [0, .2, .446], tape));
  root.scale.setScalar(.82);
  root.position.set(.85, .015, -.55);
  root.rotation.y = -.22;
  return { root, apply(pose: Pose, time: number) {
    panels.forEach((mesh) => { mesh.morphTargetInfluences![0] = pose.boxBulge; });
    root.rotation.z = Math.sin(time * 18) * .015 * pose.boxWobble;
  } };
}

import * as THREE from 'three';
import type { Pose } from './behavior';

function joint(model: THREE.Object3D, name: string) {
  const bone = model.getObjectByName(name);
  if (!(bone instanceof THREE.Bone)) throw new Error(`Duckie asset is missing bone: ${name}`);
  return { bone, position: bone.position.clone(), rotation: bone.quaternion.clone() };
}

function rotate(target: ReturnType<typeof joint>, x: number, y = 0, z = 0) {
  target.bone.quaternion.copy(target.rotation).multiply(
    new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z)));
}

function bindExpressions(model: THREE.Group) {
  const expressions: Array<{ mesh: THREE.Mesh; index: number; deadpan: number }> = [];
  model.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    object.castShadow = true;
    object.receiveShadow = true;
    const index = object.morphTargetDictionary?.Blink;
    const deadpan = object.morphTargetDictionary?.Deadpan;
    if (index !== undefined && deadpan !== undefined) expressions.push({ mesh: object, index, deadpan });
  });
  if (expressions.length !== 4) throw new Error('Duckie asset requires four Blink and Deadpan shapes');
  return expressions;
}

/** Binds the authored GLB skeleton and facial shapes to the provider-independent pose contract. */
export function createDuck(model: THREE.Group) {
  const root = new THREE.Group();
  const body = joint(model, 'Body');
  const head = joint(model, 'Head');
  const jaw = joint(model, 'Jaw');
  const wings = ['Wing_L', 'Wing_R'].map((name) => joint(model, name));
  const feet = ['Foot_L', 'Foot_R'].map((name) => joint(model, name));
  const expressions = bindExpressions(model);
  const squeezes: Array<{ mesh: THREE.Mesh; index: number }> = [];
  model.traverse((mesh) => {
    if (!(mesh instanceof THREE.Mesh)) return;
    const index = mesh.morphTargetDictionary?.BoxSqueeze;
    if (index !== undefined) squeezes.push({ mesh, index });
  });
  model.position.y = -0.8;
  root.position.set(-0.58, 0.8, 0.12);
  root.add(model);
  return { root, apply(pose: Pose) {
    root.position.set(-.58 + pose.x, .8 + pose.height, .12 + pose.z);
    root.rotation.set(pose.pitch, pose.yaw, pose.roll);
    root.scale.set(pose.scaleX, pose.scaleY, pose.scaleZ);
    root.visible = pose.hidden < .99;
    body.bone.position.y = body.position.y + pose.bodyOffset;
    body.bone.position.x = body.position.x + pose.bodySway;
    rotate(body, pose.bodyPitch, 0, pose.bodyLean);
    body.bone.scale.set(1 / Math.sqrt(pose.squash), pose.squash, 1 / Math.sqrt(pose.squash));
    rotate(head, pose.headPitch, pose.headYaw, pose.headTilt);
    rotate(jaw, pose.beak * 0.32);
    wings.forEach((wing, index) => rotate(wing, 0, 0, index ? pose.wing + pose.rightWing : -pose.wing));
    feet.forEach((foot, index) => {
      rotate(foot, pose.feet + (index ? -1 : 1) * pose.paddle,
        index ? pose.rightFootYaw : pose.leftFootYaw);
      foot.bone.position.x = foot.position.x + (index ? pose.rightFootSide : pose.leftFootSide);
      foot.bone.position.y = foot.position.y + (index ? pose.rightFootLift : pose.leftFootLift);
      foot.bone.position.z = foot.position.z + pose.footForward
        + (index ? pose.rightFootStride : pose.leftFootStride);
    });
    squeezes.forEach(({ mesh, index }) => { mesh.morphTargetInfluences![index] = pose.squeeze; });
    expressions.forEach(({ mesh, index, deadpan }) => {
      mesh.morphTargetInfluences![index] = 1 - pose.eyes;
      mesh.morphTargetInfluences![deadpan] = pose.deadpan * pose.eyes;
    });
  } };
}

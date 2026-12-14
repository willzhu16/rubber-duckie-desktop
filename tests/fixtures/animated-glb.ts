/** A triangle with one authored translation clip and no Duckie nodes or morph targets. */
export function animatedGlb() {
  const data = Buffer.from(new Float32Array([
    -1, -1, 0, 1, -1, 0, 0, 1, 0,   // vertices
    0, 1,                              // keyframe times
    0, 0, 0, 0, .25, 0,                // keyframe translations
  ]).buffer);
  const json = Buffer.from(JSON.stringify({
    asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }],
    nodes: [{ name: 'Triangle', mesh: 0 }], meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
    buffers: [{ byteLength: data.length }],
    bufferViews: [{ buffer: 0, byteLength: 36 }, { buffer: 0, byteOffset: 36, byteLength: 8 },
      { buffer: 0, byteOffset: 44, byteLength: 24 }],
    accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3', min: [-1,-1,0], max: [1,1,0] },
      { bufferView: 1, componentType: 5126, count: 2, type: 'SCALAR', min: [0], max: [1] },
      { bufferView: 2, componentType: 5126, count: 2, type: 'VEC3' }],
    animations: [{ name: 'Hover', samplers: [{ input: 1, output: 2 }],
      channels: [{ sampler: 0, target: { node: 0, path: 'translation' } }] }],
  }));
  const jsonSize = Math.ceil(json.length / 4) * 4;
  const glb = Buffer.alloc(28 + jsonSize + data.length, 0x20);
  glb.write('glTF'); glb.writeUInt32LE(2, 4); glb.writeUInt32LE(glb.length, 8);
  glb.writeUInt32LE(jsonSize, 12); glb.write('JSON', 16); json.copy(glb, 20);
  glb.writeUInt32LE(data.length, 20 + jsonSize); glb.writeUInt32LE(0x004e4942, 24 + jsonSize);
  data.copy(glb, 28 + jsonSize);
  return glb;
}

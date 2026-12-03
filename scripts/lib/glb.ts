// Minimal reader for the uncompressed Acu361 GLB files (float32 POSITION, uint32 indices, no node transforms).
import fs from 'node:fs';

export interface RawMesh { name: string; group?: string; V: Float32Array; F: Uint32Array }

export function readGlb(file: string): RawMesh[] {
  const buf = fs.readFileSync(file);
  if (buf.readUInt32LE(0) !== 0x46546c67) throw new Error(`${file}: not a GLB file`);
  const jsonLen = buf.readUInt32LE(12);
  const json = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8'));
  const binStart = 20 + jsonLen + 8;
  const bin = buf.subarray(binStart);
  const accessor = (i: number) => {
    const a = json.accessors[i];
    const bv = json.bufferViews[a.bufferView];
    if (bv.byteStride) throw new Error('interleaved buffers not supported');
    const off = (bv.byteOffset ?? 0) + (a.byteOffset ?? 0);
    const n = a.count * ({ SCALAR: 1, VEC3: 3 } as Record<string, number>)[a.type];
    const slice = bin.buffer.slice(bin.byteOffset + off, bin.byteOffset + off + n * 4);
    if (a.componentType === 5126) return new Float32Array(slice);
    if (a.componentType === 5125) return new Uint32Array(slice);
    throw new Error(`componentType ${a.componentType} not supported`);
  };
  const out: RawMesh[] = [];
  for (const node of json.nodes) {
    if (node.mesh === undefined) continue;
    if (node.matrix || node.translation || node.rotation || node.scale) throw new Error('node transforms not supported');
    for (const pr of json.meshes[node.mesh].primitives) {
      out.push({ name: node.name, group: node.extras?.group_en, V: accessor(pr.attributes.POSITION) as Float32Array, F: accessor(pr.indices) as Uint32Array });
    }
  }
  return out;
}

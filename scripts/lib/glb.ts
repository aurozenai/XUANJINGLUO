import { readFileSync, writeFileSync } from 'node:fs'

export interface RawMesh {
  name: string
  V: Float32Array
  F: Uint32Array
  N?: Float32Array
}

interface Accessor {
  bufferView: number
  byteOffset?: number
  componentType: number
  count: number
  type: string
  min?: number[]
  max?: number[]
}

interface BufferView {
  buffer: number
  byteOffset?: number
  byteLength: number
  byteStride?: number
  target?: number
}

interface Primitive {
  indices: number
  attributes: { POSITION: number; NORMAL?: number }
}

interface Header {
  asset: { version: string; copyright?: string }
  nodes: { name: string; mesh?: number; matrix?: unknown; translation?: unknown; rotation?: unknown; scale?: unknown }[]
  meshes: { name: string; primitives: Primitive[] }[]
  accessors: Accessor[]
  bufferViews: BufferView[]
}

export function glbHeader(buffer: Buffer) {
  return JSON.parse(buffer.subarray(20, 20 + buffer.readUInt32LE(12)).toString('utf8')) as Header
}

export function replaceGlbHeader(buffer: Buffer, header: Header) {
  const json = Buffer.from(JSON.stringify(header))
  const jsonChunk = Buffer.alloc(Math.ceil(json.length / 4) * 4, ' ')
  json.copy(jsonChunk)
  const prefix = Buffer.from(buffer.subarray(0, 20))
  const remainder = buffer.subarray(20 + buffer.readUInt32LE(12))
  prefix.writeUInt32LE(prefix.length + jsonChunk.length + remainder.length, 8)
  prefix.writeUInt32LE(jsonChunk.length, 12)
  return Buffer.concat([prefix, jsonChunk, remainder])
}

// Raw Acu361 and HuBMAP inputs use identity nodes and tightly packed accessors.
export function readGlb(file: string): RawMesh[] {
  const buffer = readFileSync(file)
  if (buffer.readUInt32LE(0) !== 0x46546c67) throw new Error(`${file}: not a GLB file`)
  const json = glbHeader(buffer)
  const binary = buffer.subarray(28 + buffer.readUInt32LE(12))

  function accessor(index: number) {
    const { bufferView, byteOffset, componentType, count, type } = json.accessors[index]
    const view = json.bufferViews[bufferView]
    const size = { 5123: 2, 5125: 4, 5126: 4 }[componentType as 5123 | 5125 | 5126]
    const components = { SCALAR: 1, VEC3: 3 }[type as 'SCALAR' | 'VEC3']
    if (!size || !components || (view.byteStride && view.byteStride !== size * components)) throw new Error(`${file}: unsupported accessor ${index}`)
    const start = binary.byteOffset + (view.byteOffset ?? 0) + (byteOffset ?? 0)
    const slice = binary.buffer.slice(start, start + count * components * size)
    if (componentType === 5126) return new Float32Array(slice)
    if (componentType === 5123) return Uint32Array.from(new Uint16Array(slice))
    return new Uint32Array(slice)
  }

  return json.nodes.flatMap((node) => {
    if (node.mesh === undefined) return []
    if (node.matrix || node.translation || node.rotation || node.scale) throw new Error(`${file}: unsupported node transform`)
    return json.meshes[node.mesh].primitives.map(({ indices, attributes }): RawMesh => ({
      name: node.name,
      V: accessor(attributes.POSITION) as Float32Array,
      F: accessor(indices) as Uint32Array,
      N: attributes.NORMAL === undefined ? undefined : accessor(attributes.NORMAL) as Float32Array,
    }))
  })
}

export function positionBounds(positions: Float32Array) {
  const min = [Infinity, Infinity, Infinity]
  const max = [-Infinity, -Infinity, -Infinity]
  positions.forEach((value, index) => {
    const axis = index % 3
    min[axis] = Math.min(min[axis], value)
    max[axis] = Math.max(max[axis], value)
  })
  return { min, max }
}

export function writeGlb(file: string, meshes: RawMesh[], copyright: string) {
  const accessors: Accessor[] = []
  const bufferViews: BufferView[] = []
  const payload: Buffer[] = []
  let byteLength = 0

  function add(data: Float32Array | Uint32Array, kind: 'position' | 'normal' | 'index') {
    const index = accessors.length
    const vertex = kind !== 'index'
    bufferViews.push({ buffer: 0, byteOffset: byteLength, byteLength: data.byteLength, target: vertex ? 34962 : 34963 })
    accessors.push({
      bufferView: index, componentType: vertex ? 5126 : 5125, count: data.length / (vertex ? 3 : 1),
      type: vertex ? 'VEC3' : 'SCALAR',
      ...(kind === 'position' ? positionBounds(data as Float32Array) : {}),
    })
    payload.push(Buffer.from(data.buffer, data.byteOffset, data.byteLength))
    byteLength += data.byteLength
    return index
  }

  const nodes = meshes.map(({ name }, mesh) => ({ name, mesh }))
  const header = {
    asset: { version: '2.0', copyright },
    scene: 0, scenes: [{ nodes: nodes.map(({ mesh }) => mesh) }], nodes,
    meshes: meshes.map(({ name, V, F, N }) => {
      const attributes: Primitive['attributes'] = { POSITION: add(V, 'position') }
      if (N) attributes.NORMAL = add(N, 'normal')
      return { name, primitives: [{ attributes, indices: add(F, 'index') }] }
    }),
    buffers: [{ byteLength }], bufferViews, accessors,
  }

  const prefix = Buffer.alloc(28)
  prefix.writeUInt32LE(0x46546c67, 0)
  prefix.writeUInt32LE(2, 4)
  prefix.writeUInt32LE(0x4e4f534a, 16)
  prefix.writeUInt32LE(byteLength, 20)
  prefix.writeUInt32LE(0x004e4942, 24)
  writeFileSync(file, replaceGlbHeader(Buffer.concat([prefix, ...payload]), header))
}

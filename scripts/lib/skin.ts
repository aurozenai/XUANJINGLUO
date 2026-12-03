import { BufferAttribute, BufferGeometry, Triangle, Vector3 } from 'three'
import { MeshBVH } from 'three-mesh-bvh'
import type { Position } from '../../src/features/atlas/data'
import type { RawMesh } from './glb'

interface QueueEntry {
  vertex: number
  distance: number
  priority: number
}

class VertexQueue {
  private items: QueueEntry[] = []

  push(entry: QueueEntry) {
    const items = this.items
    let index = items.length
    while (index > 0) {
      const parent = Math.floor((index - 1) / 2)
      if (items[parent].priority <= entry.priority) break
      items[index] = items[parent]
      index = parent
    }
    items[index] = entry
  }

  pop() {
    const entry = this.items[0]
    const last = this.items.pop()
    if (!last || !this.items.length) return entry

    let index = 0
    let child = 1
    while (child < this.items.length) {
      if (this.items[child + 1]?.priority < this.items[child].priority) child++
      if (last.priority <= this.items[child].priority) break
      this.items[index] = this.items[child]
      index = child
      child = index * 2 + 1
    }
    this.items[index] = last
    return entry
  }
}

export function createSkin(mesh: RawMesh) {
  const vertices = Array.from({ length: mesh.V.length / 3 }, (_, vertex) =>
    new Vector3().fromArray(mesh.V, vertex * 3),
  )
  let neighbors: Set<number>[] | undefined
  function getNeighbors() {
    if (neighbors) return neighbors
    const graph = vertices.map(() => new Set<number>())
    for (let face = 0; face < mesh.F.length; face += 3) {
      const [a, b, c] = mesh.F.subarray(face, face + 3)
      graph[a].add(b).add(c)
      graph[b].add(a).add(c)
      graph[c].add(a).add(b)
    }

    // The skin is assembled from separate regions whose borders differ by fractions of a millimetre.
    // Rejoin near-coincident vertices for routing without changing the source mesh.
    const seamTolerance = 0.01
    const cells = new Map<string, number[]>()
    for (const [index, vertex] of vertices.entries()) {
      const [x, y, z] = vertex.toArray().map((axis) => Math.floor(axis / seamTolerance))
      for (let dx = -1; dx <= 1; dx++) {
        for (let dy = -1; dy <= 1; dy++) {
          for (let dz = -1; dz <= 1; dz++) {
            for (const candidate of cells.get(`${x + dx},${y + dy},${z + dz}`) ?? []) {
              if (vertex.distanceToSquared(vertices[candidate]) <= seamTolerance ** 2) {
                graph[index].add(candidate)
                graph[candidate].add(index)
              }
            }
          }
        }
      }
      const key = `${x},${y},${z}`
      const cell = cells.get(key) ?? []
      cell.push(index)
      cells.set(key, cell)
    }

    neighbors = graph
    return graph
  }

  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new BufferAttribute(mesh.V, 3))
  const indices = mesh.F.slice()
  geometry.setIndex(new BufferAttribute(indices, 1))
  const bvh = new MeshBVH(geometry)

  function closest(position: Position) {
    const hit = bvh.closestPointToPoint(new Vector3(...position))
    if (!hit) throw new Error(`找不到皮面投影：${position.join(', ')}`)
    const offset = hit.faceIndex * 3
    const face = Array.from(indices.subarray(offset, offset + 3))
    return { point: hit.point, distance: hit.distance, face }
  }

  function faceNormal(face: number[]) {
    const [a, b, c] = face.map((index) => vertices[index])
    return Triangle.getNormal(a, b, c, new Vector3())
  }

  function normalAt(position: Position): Position {
    const { point, face } = closest(position)
    const normal = faceNormal(face)
    if (mesh.N) {
      const [a, b, c] = face.map((index) => vertices[index])
      const weights = Triangle.getBarycoord(point, a, b, c, new Vector3())
      if (weights) {
        const blended = new Vector3()
        face.forEach((index, i) => blended.addScaledVector(new Vector3().fromArray(mesh.N!, index * 3), weights.getComponent(i)))
        if (blended.dot(normal) > 0) normal.copy(blended).normalize()
      }
    }
    if (normal.lengthSq() < 0.9) throw new Error(`皮面法线无效：${position.join(', ')}`)
    return normal.toArray().map((value) => Number(value.toFixed(5))) as Position
  }

  function project(position: Position, lift = 0): Position {
    const hit = closest(position)
    return hit.point.addScaledVector(faceNormal(hit.face), lift).toArray()
  }

  function nearestVertex(position: Position) {
    const { point, face } = closest(position)
    return face.reduce((nearest, vertex) =>
      vertices[vertex].distanceToSquared(point) < vertices[nearest].distanceToSquared(point) ? vertex : nearest,
    )
  }

  function path(from: Position, to: Position): Position[] {
    const graph = getNeighbors()
    const start = nearestVertex(from)
    const goal = nearestVertex(to)
    const distance = new Float64Array(vertices.length).fill(Infinity)
    const previous = new Int32Array(vertices.length).fill(-1)
    const queue = new VertexQueue()
    distance[start] = 0
    queue.push({ vertex: start, distance: 0, priority: vertices[start].distanceTo(vertices[goal]) })

    for (let next = queue.pop(); next; next = queue.pop()) {
      if (next.distance !== distance[next.vertex]) continue
      if (next.vertex === goal) break
      for (const vertex of graph[next.vertex]) {
        const length = next.distance + vertices[next.vertex].distanceTo(vertices[vertex])
        if (length >= distance[vertex]) continue
        previous[vertex] = next.vertex
        distance[vertex] = length
        queue.push({ vertex, distance: length, priority: length + vertices[vertex].distanceTo(vertices[goal]) })
      }
    }
    if (!Number.isFinite(distance[goal])) throw new Error(`皮面上找不到 ${from} → ${to} 的连续路径`)

    const route = [new Vector3(...to)]
    for (let vertex = goal; vertex !== -1; vertex = previous[vertex]) route.push(vertices[vertex])
    route.push(new Vector3(...from))
    route.reverse()

    const samples = [project(from, 1.2)]
    for (let index = 1; index < route.length; index++) {
      const start = route[index - 1]
      const end = route[index]
      const count = Math.ceil(start.distanceTo(end) / 4)
      for (let step = 1; step <= count; step++) {
        samples.push(project(start.clone().lerp(end, step / count).toArray(), 1.2))
      }
    }
    return samples
  }

  return { closest, normalAt, project, path }
}

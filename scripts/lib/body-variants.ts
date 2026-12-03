import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { BufferAttribute, BufferGeometry } from 'three'
import { isCoveredByGarment } from '../../src/features/atlas/acu361-display'
import type { Acupoint, AlternateBody, BodyLayout, BodyPath, Meridian, Position, Side } from '../../src/features/atlas/data'
import { glbHeader, positionBounds, readGlb, writeGlb } from './glb'
import type { RawMesh } from './glb'
import { fitLandmarks } from './landmark-map'
import type { LandmarkPair } from './landmark-map'
import { createSkin } from './skin'

const femaleSource = 'vendor/hra/skin-female-v1.3.glb'
const femaleCopyright = 'Kristen Browne and Heidi Schlehlein, 3D Reference Organ for Skin, Female v1.3, HuBMAP, doi:10.48539/HBM466.LKPQ.876, CC BY 4.0. Repositioned for XuanJingLuo.'

type Transform = (point: Position) => Position

function mapMesh(mesh: RawMesh, map: Transform, recomputeNormals = false): RawMesh {
  const V = new Float32Array(mesh.V.length)
  for (let i = 0; i < V.length; i += 3) V.set(map([mesh.V[i], mesh.V[i + 1], mesh.V[i + 2]]), i)
  if (!recomputeNormals) return { ...mesh, V }
  const geometry = new BufferGeometry()
  geometry.setIndex(new BufferAttribute(mesh.F, 1))
  geometry.setAttribute('position', new BufferAttribute(V, 3))
  geometry.computeVertexNormals()
  return { ...mesh, V, N: geometry.getAttribute('normal').array as Float32Array }
}

function fitShorts(template: RawMesh, surface: ReturnType<typeof createSkin>, transform: Transform, maxClearanceMm = Infinity) {
  const minClearanceMm = 3
  return mapMesh(template, (position) => {
    const mapped = transform(position)
    const nearest = surface.closest(mapped).point.toArray()
    const normal = surface.normalAt(mapped)
    const clearance = normal.reduce((sum, direction, axis) => sum + (mapped[axis] - nearest[axis]) * direction, 0)
    if (clearance >= minClearanceMm && clearance <= maxClearanceMm) return mapped
    const distance = Math.max(minClearanceMm, Math.min(clearance, maxClearanceMm))
    return nearest.map((coordinate, axis) => coordinate + distance * normal[axis]) as Position
  }, true)
}

function maleShortsFit([x, y, z]: Position): Position {
  // The original shorts assumed the front of the skin would be clipped.
  const front = Math.max(0, Math.min(1, (z + 75) / 65))
  const center = front * Math.exp(-((x / 33) ** 2))
  const drop = 36 * center * Math.exp(-(((y - 769) / 52) ** 2))
  const clearance = 101 * center * Math.exp(-(((y - 781) / 55) ** 2))
  return [x, y - drop, z + clearance]
}

function trimNeutralSkin(mesh: RawMesh): RawMesh {
  const covered = new Uint8Array(mesh.V.length / 3)
  for (let i = 0; i < covered.length; i++) {
    const x = mesh.V[3 * i]
    const y = mesh.V[3 * i + 1]
    const z = mesh.V[3 * i + 2]
    covered[i] = Number(isCoveredByGarment(x, y, z))
  }
  const faces: number[] = []
  for (let i = 0; i < mesh.F.length; i += 3) {
    const a = mesh.F[i]
    const b = mesh.F[i + 1]
    const c = mesh.F[i + 2]
    if (!covered[a] && !covered[b] && !covered[c]) faces.push(a, b, c)
  }
  if (faces.length === mesh.F.length) throw new Error('中性体表裁切区域与模型不符')
  return { ...mesh, F: Uint32Array.from(faces) }
}

function mergeSurface(a: RawMesh, b: RawMesh): RawMesh {
  const V = new Float32Array(a.V.length + b.V.length)
  V.set(a.V)
  V.set(b.V, a.V.length)
  const F = new Uint32Array(a.F.length + b.F.length)
  F.set(a.F)
  F.set(b.F.map((index) => index + a.V.length / 3), a.F.length)
  return { name: 'display surface', V, F }
}

function rounded(position: Position): Position {
  return position.map((value) => Number(value.toFixed(3))) as Position
}

function distance(a: Position, b: Position) {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
}

export function buildBodyVariants({ raw, garment, temporary, points, meridians, landmarks, rawPositions, emitModel }: {
  raw: string
  garment: string
  temporary: string
  points: Acupoint[]
  meridians: Meridian[]
  landmarks: Record<string, { pos: Position }>
  rawPositions: Map<string, Position>
  emitModel: (name: string, source: string) => void
}) {
  if (!existsSync(femaleSource)) throw new Error('缺少 HuBMAP 女性体表，请先运行 npm run data:fetch')
  const maleSkin = readGlb(join(raw, 'body/skin.glb'))[0]
  const femaleBase = readGlb(femaleSource)[0]
  const ground = positionBounds(femaleBase.V).min[1] * 1000
  const femaleSkin = mapMesh(femaleBase, ([x, y, z]) => [x * 1000 + 6, y * 1000 - ground, z * 1000 + 65])
  const correspondence = JSON.parse(readFileSync('data/authored/female-landmarks.json', 'utf8')) as {
    midline: Record<string, Position>
    bilateral: Record<string, Position>
  }

  function maleAnchor(key: string) {
    const source = landmarks[key]?.pos ?? rawPositions.get(key)
    if (!source) throw new Error(`体表配准引用了未知标志点：${key}`)
    return source
  }

  const femaleSurface = createSkin(femaleSkin)
  const anchors: LandmarkPair[] = Object.entries(correspondence.midline).map(([name, target]) =>
    ({ source: maleAnchor(name), target: femaleSurface.project(target) }),
  )
  for (const [name, target] of Object.entries(correspondence.bilateral)) {
    anchors.push({ source: maleAnchor(`${name}_L`), target: femaleSurface.project(target) })
    anchors.push({
      source: maleAnchor(`${name}_R`),
      target: femaleSurface.project([-target[0], target[1], target[2]]),
    })
  }
  const femaleMap = fitLandmarks(anchors, 0.015)
  const neutralMap: Transform = ([x, y, z]) => [x * 0.96, y * 0.975, z * 0.97]
  const neutralSkin = mapMesh(trimNeutralSkin(maleSkin), neutralMap, true)
  const garmentTemplate = readGlb(garment)[0]
  const neutralGarment = mapMesh(garmentTemplate, neutralMap, true)
  const neutralSurface = createSkin(mergeSurface(neutralSkin, neutralGarment))

  function copyright(source: string) {
    const notice = glbHeader(readFileSync(source)).asset.copyright
    if (!notice) throw new Error(`模型缺少署名：${source}`)
    return notice
  }

  function emit(name: string, meshes: RawMesh[], notice: string) {
    const source = join(temporary, `${name}.glb`)
    writeGlb(source, meshes, notice)
    emitModel(name, source)
  }

  const variants = [
    { model: 'female', map: femaleMap, surface: femaleSurface, skin: femaleSkin },
    { model: 'neutral', map: neutralMap, surface: neutralSurface, skin: neutralSkin },
  ] as const

  const layouts: BodyLayout[] = []
  for (const { model, map, surface, skin } of variants) {
    let maxStep = 0
    let maxOffset = 0
    const coordinates: BodyLayout['coordinates'] = {}
    const paths: BodyLayout['paths'] = {}
    const surfaceNormals: NonNullable<BodyLayout['surfaceNormals']> = {}
    for (const point of points) {
      coordinates[point.id] = {}
      surfaceNormals[point.id] = {}
      for (const [side, position] of Object.entries(point.coordinates) as [Side, Position][]) {
        const target = rounded(surface.project(map(position)))
        if (!target.every(Number.isFinite) || (side === 'L' && target[0] <= 0) || (side === 'R' && target[0] >= 0)
          || surface.closest(target).distance > 0.1) {
          throw new Error(`${model} 穴位迁移后的坐标或侧别有误：${point.id}/${side} (${target})`)
        }
        coordinates[point.id][side] = target
        surfaceNormals[point.id][side] = surface.normalAt(target)
      }
    }
    for (const meridian of meridians) {
      paths[meridian.id] = meridian.paths.map(({ side, positions }): BodyPath => {
        const projected = positions.map((point) => surface.project(map(point), 1.2))
        const targetPath = [rounded(projected[0])]
        for (let i = 1; i < projected.length; i++) {
          const from = projected[i - 1]
          const to = projected[i]
          if (distance(from, to) > 14.99) {
            targetPath.push(...surface.path(from, to).slice(1, -1).map(rounded))
          }
          targetPath.push(rounded(to))
        }
        for (const [i, point] of targetPath.entries()) {
          maxOffset = Math.max(maxOffset, surface.closest(point).distance)
          const step = i > 0 ? distance(point, targetPath[i - 1]) : 0
          maxStep = Math.max(maxStep, step)
          if (!point.every(Number.isFinite) || step > 15 || maxOffset > 5) {
            throw new Error(`${model} 经络迁移后的走线不连续或偏离体表：${meridian.id}/${side} (${step.toFixed(2)} mm)`)
          }
        }
        return { side, positions: targetPath }
      })
    }
    const heightMm = positionBounds(skin.V).max[1]
    layouts.push({ schemaVersion: 1, model, heightMm, coordinates, paths, surfaceNormals })
    console.log(`${model}: ${Object.keys(coordinates).length} 穴，${Object.keys(paths).length} 经络，最大采样步长 ${maxStep.toFixed(2)} mm`)
  }
  emit('female-skin', [femaleSkin], femaleCopyright)
  emit('male-boxer-shorts', [fitShorts(garmentTemplate, createSkin(maleSkin), maleShortsFit)],
    `${copyright(garment)} Fitted to the complete Acu361 skin for XuanJingLuo.`)
  emit('female-boxer-shorts', [fitShorts(garmentTemplate, femaleSurface, femaleMap, 8)],
    `${copyright(garment)} Fitted to the HuBMAP female skin for XuanJingLuo. ${femaleCopyright}`)
  emit('neutral-skin', [neutralSkin], `${copyright(join(raw, 'body/skin.glb'))} Resized and trimmed for XuanJingLuo.`)
  emit('neutral-garment', [neutralGarment], `${copyright(garment)} Resized for XuanJingLuo.`)
  for (const model of ['female', 'neutral'] satisfies AlternateBody[]) {
    const map = model === 'female' ? femaleMap : neutralMap
    for (const layer of ['bone', 'muscle']) {
      const source = join(raw, 'body', `${layer}.glb`)
      const meshes = readGlb(source).map((mesh) => mapMesh(mesh, map, true))
      emit(`${model}-${layer}`, meshes, `${copyright(source)} Repositioned for XuanJingLuo; approximate anatomy.`)
    }
  }
  return layouts
}

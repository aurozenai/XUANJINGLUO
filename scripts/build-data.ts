import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Acupoint, Atlas, Meridian, Needling, Position, Side, StandardSource } from '../src/features/atlas/data'
import { normalizePointTerm } from '../src/features/atlas/data'
import { glbHeader, readGlb, replaceGlbHeader } from './lib/glb'
import { buildBodyVariants } from './lib/body-variants'
import { createSkin } from './lib/skin'

const vendor = 'vendor/acu361'
const raw = join(vendor, 'data')
const authored = 'data/authored'
const output = 'public/data'
const models = 'public/models'

interface AuthoredPoint {
  code: string
  location: string
  cun?: string
  aliases: string[]
  special?: string[]
  needling?: Needling
  cautions: string[]
  danger?: string | null
}

interface AuthoredExtra extends Omit<AuthoredPoint, 'code'> {
  id: string
  name: string
  pinyin: string
  region: string
  sideType: Acupoint['sideType']
  recipe: { L: Record<string, number>; offsetMm: Position }
}

interface Acu361Point {
  id: string
  code: string
  side: Side
  meridian: string
  name_pinyin: string
  name_zh: string
  pos: Position
}

interface RawLine {
  codes: string[]
  knots: number[]
  points: Position[]
}

interface AuthoredVessel {
  id: string
  name: string
  course: string
  intersections: string[]
  confluent: string
  path: string[]
}

function read<T>(file: string): T {
  return JSON.parse(readFileSync(file, 'utf8')) as T
}

function requireValue<T>(value: T | null | undefined, message: string): T {
  if (value == null) throw new Error(message)
  return value
}

function rounded(position: Position): Position {
  return position.map((value) => Number(value.toFixed(3))) as Position
}

function distance(a: Position, b: Position) {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
}

if (!existsSync(join(raw, 'points.json'))) throw new Error('缺少 Acu361 数据，请先运行 npm run data:fetch')

const skin = createSkin(requireValue(readGlb(join(raw, 'body/skin.glb'))[0], '缺少皮肤网格'))
const upstream = read<{ version: string; points: Acu361Point[] }>(join(raw, 'points.json'))
const pointDrafts = new Map([1, 2, 3, 4].flatMap((group) =>
  read<AuthoredPoint[]>(join(authored, `points/g${group}.json`)).map((point) => [point.code, point] as const),
))
const { landmarks } = read<{ landmarks: Record<string, { pos: Position }> }>(join(raw, 'rulers.json'))
const rawPositions = new Map(upstream.points.map(({ id, pos }) => [id, pos]))
const standardPages = read<Record<string, { standard: string; url: string; pdfPageOffset: number; pages: Record<string, string[]> }>>(
  join(authored, 'standard-pages.json'),
)
const sources = new Map<string, StandardSource>()
for (const { standard, url, pdfPageOffset, pages } of Object.values(standardPages)) {
  for (const [printedPage, codes] of Object.entries(pages)) {
    const page = Number(printedPage)
    for (const code of codes) {
      if (sources.has(code)) throw new Error(`国标页码重复：${code}`)
      sources.set(code, { standard, page, url: `${url}#page=${page + pdfPageOffset}` })
    }
  }
}

const initialPoints = new Map<string, Acupoint>()
for (const row of upstream.points) {
  // LI20 follows the originating Acu361 path ID across the midline. The point picker uses the patient's side.
  const side = row.code === 'LI20' ? (row.pos[0] > 0 ? 'L' : 'R') : row.side
  const existing = initialPoints.get(row.code)
  if (existing) {
    if (existing.coordinates[side]) throw new Error(`体侧坐标重复：${row.id}`)
    existing.coordinates[side] = row.pos
    continue
  }

  const draft = requireValue(pointDrafts.get(row.code), `缺少穴位草稿：${row.code}`)
  const name = row.code === 'TE11' ? '清泠渊' : row.name_zh
  initialPoints.set(row.code, {
    id: row.code, code: row.code, name, pinyin: row.name_pinyin,
    aliases: name === row.name_zh ? draft.aliases : [...draft.aliases, row.name_zh],
    kind: 'meridian', meridian: row.meridian, sideType: side === 'M' ? 'midline' : 'bilateral',
    coordinates: { [side]: row.pos }, accuracy: '待复核',
    source: requireValue(sources.get(row.code), `缺少国标页码：${row.code}`),
    location: draft.location, cun: draft.cun ?? '', special: draft.special ?? [],
    needling: normalizeNeedling(draft.needling), cautions: draft.cautions, danger: draft.danger ?? null,
  })
}
if (upstream.points.length !== 670 || initialPoints.size !== 361 || pointDrafts.size !== 361) {
  throw new Error('预期 Acu361 有 361 个经穴、670 个体侧坐标，并与 361 条草稿一致')
}
const yintang: Acupoint = {
  id: 'GV24+', code: 'GV24+', name: '印堂', pinyin: 'Yintang', aliases: [],
  kind: 'meridian', meridian: 'GV', sideType: 'midline',
  coordinates: { M: rounded(skin.project(landmarks.glabella.pos)) }, accuracy: '待复核',
  source: requireValue(sources.get('GV24+'), '缺少印堂国标页码'),
  location: '眉间凹陷，取左右攒竹连线的中点。', cun: '', special: [],
  needling: null, cautions: [], danger: null,
}

function normalizeNeedling(needling?: Needling): Needling | null {
  if (!needling) return null
  if (needling.depthCun?.every((value) => value === 0)) {
    return { method: '不针刺', note: needling.note, depthCun: null }
  }
  return needling
}

function extraPosition(recipe: AuthoredExtra['recipe']): Position {
  const result = [...recipe.offsetMm] as Position
  let sum = 0
  for (const [anchor, weight] of Object.entries(recipe.L)) {
    const source = anchor.startsWith('landmark:')
      ? landmarks[anchor.slice('landmark:'.length)]?.pos
      : rawPositions.get(anchor)
    requireValue(source, `无法识别的定位锚点：${anchor}`).forEach((axis, index) => {
      result[index] += axis * weight
    })
    sum += weight
  }
  if (Math.abs(sum - 1) > 0.001) throw new Error(`定位锚点权重之和为 ${sum}`)
  return result
}

const extras = read<AuthoredExtra[]>(join(authored, 'extra-points.json')).map((draft): Acupoint => {
  const left = extraPosition(draft.recipe)
  const coordinates = draft.sideType === 'bilateral'
    ? { L: rounded(skin.project(left)), R: rounded(skin.project([-left[0], left[1], left[2]])) }
    : { M: rounded(skin.project(left)) }
  return {
    id: draft.id, code: draft.id, name: draft.name, pinyin: draft.pinyin, aliases: draft.aliases,
    kind: 'extra', meridian: null, region: draft.region, sideType: draft.sideType, coordinates,
    accuracy: '待复核', source: sources.get(draft.id) ?? null,
    location: draft.location, cun: draft.cun ?? '', special: draft.special ?? [],
    needling: normalizeNeedling(draft.needling), cautions: draft.cautions, danger: draft.danger ?? null,
  }
})

const dayuji: Acupoint = {
  id: 'custom-dayuji', code: 'custom-dayuji', name: '大鱼际穴', pinyin: 'Dayuji', aliases: [],
  kind: 'custom', meridian: null, region: '手部', sideType: 'bilateral',
  coordinates: { ...requireValue(initialPoints.get('LU10'), '缺少鱼际').coordinates },
  accuracy: '待复核', source: null, location: '图谱暂以鱼际坐标作参考，位置待专业人员复核。',
  cun: '', special: [], needling: null, cautions: [], danger: null,
}
const points = [...initialPoints.values()]
points.splice(points.findIndex(({ id }) => id === 'GV24') + 1, 0, yintang)
points.push(...extras, dayuji)
const pointById = new Map(points.map((point) => [point.id, point]))
if (pointById.size !== points.length || extras.length !== 50) throw new Error('穴位数量不符或编号重复')

const channels = [
  ['LU', '手太阴肺经', '肺经', '#a17b41'], ['LI', '手阳明大肠经', '大肠经', '#b9503e'],
  ['ST', '足阳明胃经', '胃经', '#a5712c'], ['SP', '足太阴脾经', '脾经', '#73874f'],
  ['HT', '手少阴心经', '心经', '#b34e61'], ['SI', '手太阳小肠经', '小肠经', '#a85739'],
  ['BL', '足太阳膀胱经', '膀胱经', '#455e9c'], ['KI', '足少阴肾经', '肾经', '#3e7784'],
  ['PC', '手厥阴心包经', '心包经', '#9b537a'], ['TE', '手少阳三焦经', '三焦经', '#966449'],
  ['GB', '足少阳胆经', '胆经', '#527848'], ['LR', '足厥阴肝经', '肝经', '#447968'],
  ['GV', '督脉', '督脉', '#7e5e98'], ['CV', '任脉', '任脉', '#b47080'],
] as const

const rawMeridians = read<{ meridians: Record<string, { lines: Partial<Record<Side, RawLine[]>> }> }>(join(raw, 'meridians.json'))
const vesselConfluent = new Map([['GV', 'SI3'], ['CV', 'LU7']])
const meridians: Meridian[] = channels.map(([id, name, shortName, color]) => {
  const { lines } = requireValue(rawMeridians.meridians[id], `缺少经络：${id}`)
  const paths = (Object.entries(lines) as [Side, RawLine[]][]).flatMap(([side, segments]) => {
    const covered = new Set(segments.flatMap((segment) => segment.codes))
    for (const point of initialPoints.values()) {
      if (point.meridian === id && point.coordinates[side] && !covered.has(point.id)) {
        throw new Error(`${id}/${side} 的路径未经过 ${point.id}`)
      }
    }

    return segments.map((segment) => {
      const { codes, knots, points: positions } = segment
      if (codes.length !== knots.length || knots[0] !== 0 || knots.at(-1) !== positions.length - 1) {
        throw new Error(`${id}/${side} 的路径锚点不完整`)
      }
      for (const [index, code] of codes.entries()) {
        const knot = knots[index]
        if (index > 0 && knot <= knots[index - 1]) throw new Error(`${id}/${side} 的路径锚点次序错误：${code}`)
        const refs = code.startsWith('mid:') ? code.split(':').slice(1) : [code]
        const anchors = refs.map((ref) => requireValue(
          rawPositions.get(`${ref}_${side}`) ?? rawPositions.get(`${ref}_M`),
          `${id}/${side} 的路径引用未知穴位：${ref}`,
        ))
        if (anchors.length === 1 && distance(anchors[0], positions[knot]) > 3) {
          throw new Error(`${id}/${side} 的路径锚点与穴位坐标偏差：${code}`)
        }
      }

      if (id === 'GV') {
        const mark = rounded(skin.project(requireValue(yintang.coordinates.M, '缺少印堂坐标'), 1.2))
        const first = knots[codes.indexOf('GV24')] + 1
        const last = knots[codes.indexOf('GV25')]
        let nearest = first
        for (let k = first + 1; k < last; k++) {
          if (distance(positions[k], mark) < distance(positions[nearest], mark)) nearest = k
        }
        positions[nearest] = mark
      }
      return { side, positions }
    })
  })
  const type = id === 'GV' || id === 'CV' ? 'vessel' : 'primary'
  return { id, name, shortName, color, type, schematic: false, paths, intersections: [], confluent: vesselConfluent.get(id) }
})

const vesselColors = ['#87764b', '#369080', '#8c6e9a', '#6374a1', '#a96782', '#647c55']
for (const [index, vessel] of read<AuthoredVessel[]>(join(authored, 'vessels.json')).entries()) {
  for (const id of [...vessel.intersections, vessel.confluent, ...vessel.path]) requireValue(pointById.get(id), `奇经引用未知穴位：${id}`)
  const paths = (['L', 'R'] as const).map((side) => {
    const anchors = vessel.path.map((id) => {
      const coords = requireValue(pointById.get(id), `奇经引用未知穴位：${id}`).coordinates
      return requireValue(coords[side] ?? coords.M, `奇经穴位缺少坐标：${id}/${side}`)
    })
    const positions = anchors.slice(1).flatMap((end, i) => skin.path(anchors[i], end).slice(i === 0 ? 0 : 1).map(rounded))
    return { side, positions }
  })
  meridians.push({
    id: vessel.id, name: vessel.name, shortName: vessel.name, color: vesselColors[index],
    type: 'vessel', schematic: true, paths, intersections: vessel.intersections, confluent: vessel.confluent, course: vessel.course,
  })
}

const combinations: Atlas['combinations'] = [{
  id: 'combo-abdominal-five', name: '腹五针',
  entries: [{ pointId: 'CV12' }, { pointId: 'CV4' }, { pointId: 'ST25', side: 'L' },
    { pointId: 'ST25', side: 'R' }, { pointId: 'CV6' }],
}]
for (const entry of combinations.flatMap((set) => set.entries)) {
  const point = requireValue(pointById.get(entry.pointId), `组合穴引用未知穴位：${entry.pointId}`)
  if (entry.side && !point.coordinates[entry.side]) throw new Error(`组合穴指定了无效体侧：${entry.pointId}/${entry.side}`)
}

const names = new Map<string, Set<string>>()
function registerName(term: string, id: string) {
  const normalized = normalizePointTerm(term)
  if (!normalized) throw new Error(`空穴位名称：${id}`)
  const matches = names.get(normalized) ?? new Set<string>()
  matches.add(id)
  names.set(normalized, matches)
}
for (const point of points) {
  registerName(point.name, point.id)
  for (const alias of point.aliases) registerName(alias, point.id)
}
registerName('阴陵穴', 'SP9')

// 已见于草稿的同名和别名重叠。保留所有候选，发现新冲突时要求人工核对。
const expectedAmbiguities: Record<string, string[]> = {
  天池: ['CV24', 'PC1'], 中都: ['HT7', 'LR6'], 中魁: ['EX-UE4', 'LI5'],
  百劳: ['EX-HN15', 'GV14'], 舌本: ['CV23', 'GV16'], 丹田: ['CV4', 'CV5'],
}
for (const [name, ids] of names) {
  if (ids.size === 1) continue
  if ([...ids].sort().join() !== expectedAmbiguities[name]?.join()) {
    throw new Error(`发现新的重名，请复核 ${name}：${[...ids].join('、')}`)
  }
}

const surfaceNormals: NonNullable<Atlas['surfaceNormals']> = {}
let maxPointDistance = 0
let maxStep = 0
let maxPathOffset = 0
for (const point of points) {
  const expectedSides: Side[] = point.sideType === 'midline' ? ['M'] : ['L', 'R']
  surfaceNormals[point.id] = {}
  if (Object.keys(point.coordinates).length !== expectedSides.length) throw new Error(`穴位侧别不完整：${point.id}`)
  for (const side of expectedSides) {
    const position = requireValue(point.coordinates[side], `穴位缺少坐标：${point.id}/${side}`)
    if (!position.every(Number.isFinite)) throw new Error(`坐标无效：${point.id}/${side}`)
    if ((side === 'L' && position[0] <= 0) || (side === 'R' && position[0] >= 0)) {
      throw new Error(`坐标与患者体侧不符：${point.id}/${side}`)
    }
    const { distance: offset } = skin.closest(position)
    maxPointDistance = Math.max(maxPointDistance, offset)
    if (offset > 0.1) throw new Error(`穴位偏离皮面超过 0.1 mm：${point.id}/${side} (${offset.toFixed(2)} mm)`)
    surfaceNormals[point.id][side] = skin.normalAt(position)
  }
}
for (const meridian of meridians) {
  for (const { positions } of meridian.paths) {
    for (const [index, position] of positions.entries()) {
      const step = index ? distance(position, positions[index - 1]) : 0
      maxStep = Math.max(maxStep, step)
      if (!position.every(Number.isFinite) || step > 15) {
        throw new Error(`经络路径在 ${meridian.id} 第 ${index} 个采样处不连续（${step.toFixed(2)} mm）`)
      }
      const offset = skin.closest(position).distance
      maxPathOffset = Math.max(maxPathOffset, offset)
      if (offset > 5) throw new Error(`经络路径 ${meridian.id} 第 ${index} 个采样偏离皮面超过 5 mm`)
    }
  }
}

function compressModel(name: string, source: string) {
  const destination = join(models, `${name}.glb`)
  const compressed = join(models, `.${name}.${process.pid}.glb`)
  try {
    execFileSync(process.execPath, [
      'node_modules/gltfpack/cli.js', '-i', source, '-o', compressed, '-cc', '-ce', 'ext', '-vp', '16',
    ], { stdio: 'inherit' })

    // gltfpack omits asset.copyright. Restore it so downloaded GLBs carry their attribution.
    const packed = readFileSync(compressed)
    const header = glbHeader(packed)
    header.asset.copyright = glbHeader(readFileSync(source)).asset.copyright
    writeFileSync(compressed, replaceGlbHeader(packed, header))
    renameSync(compressed, destination)
  } finally {
    rmSync(compressed, { force: true })
  }
}

mkdirSync(models, { recursive: true })
const garment = join(vendor, 'site/display/garment.glb')
const variantDirectory = mkdtempSync(join(tmpdir(), 'xuanjingluo-bodies-'))
try {
  const layouts = buildBodyVariants({
    raw, garment, temporary: variantDirectory, points, meridians, landmarks, rawPositions, emitModel: compressModel,
  })
  mkdirSync(output, { recursive: true })
  for (const layout of layouts) {
    const temp = join(output, `.${layout.model}.${process.pid}.json`)
    writeFileSync(temp, JSON.stringify(layout))
    renameSync(temp, join(output, `body-${layout.model}.v1.json`))
  }
} finally {
  rmSync(variantDirectory, { recursive: true, force: true })
}
for (const layer of ['skin', 'muscle', 'bone']) compressModel(layer, join(raw, 'body', `${layer}.glb`))
for (const retired of ['garment.glb', 'female-garment.glb']) rmSync(join(models, retired), { force: true })

const atlas: Atlas = {
  schemaVersion: 1, units: 'mm', acu361Version: upstream.version,
  points, meridians, combinations, surfaceNormals,
  aliases: Object.fromEntries(Array.from(names, ([key, ids]) => [key, [...ids].sort()])),
}
mkdirSync(output, { recursive: true })
const temporary = join(output, `.atlas.v1.${process.pid}.json`)
writeFileSync(temporary, JSON.stringify(atlas))
renameSync(temporary, join(output, 'atlas.v1.json'))
console.log(`已写入 362 经穴、${extras.length} 经外奇穴、1 自定义穴、${meridians.length} 条经脉；最大皮面偏差 ${maxPointDistance.toFixed(2)} mm，最大走线采样步长 ${maxStep.toFixed(2)} mm，走线最大皮面偏差 ${maxPathOffset.toFixed(2)} mm。`)

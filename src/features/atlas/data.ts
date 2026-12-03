export type Position = [number, number, number]
export type Side = 'L' | 'R' | 'M'
export type Layer = 'skin' | 'muscle' | 'bone'
export type Body = 'male' | 'female' | 'neutral'
export type AlternateBody = Exclude<Body, 'male'>
export type Coordinates = Partial<Record<Side, Position>>
export type BodyPath = { side: Side; positions: Position[] }

export interface BodyLayout {
  schemaVersion: 1
  model: AlternateBody
  heightMm: number
  coordinates: Record<string, Coordinates>
  paths: Record<string, BodyPath[]>
  surfaceNormals?: Record<string, Coordinates>
}

export const bodyLabels: Record<Body, string> = { male: '男性', female: '女性', neutral: '中性' }
export type PointKind = 'meridian' | 'extra' | 'custom'

export interface StandardSource {
  standard: string
  page: number
  url: string
}

export interface Needling {
  method: string
  note: string
  depthCun: [number, number] | null
}

export interface Acupoint {
  id: string
  code: string
  name: string
  pinyin: string
  aliases: string[]
  kind: PointKind
  meridian: string | null
  region?: string
  sideType: 'bilateral' | 'midline'
  coordinates: Coordinates
  accuracy: '待复核'
  source: StandardSource | null
  location: string
  cun: string
  special: string[]
  needling: Needling | null
  cautions: string[]
  danger: string | null
}

export interface Meridian {
  id: string
  name: string
  shortName: string
  color: string
  type: 'primary' | 'vessel'
  schematic: boolean
  paths: BodyPath[]
  intersections: string[]
  confluent?: string
  course?: string
}

export interface PointSet {
  id: string
  name: string
  entries: { pointId: string; side?: Side }[]
}

export interface Atlas {
  schemaVersion: 1
  acu361Version: string
  units: 'mm'
  points: Acupoint[]
  surfaceNormals?: Record<string, Coordinates>
  meridians: Meridian[]
  aliases: Record<string, string[]>
  combinations: PointSet[]
}

export const sides: Record<Side, string> = { L: '患者左侧', R: '患者右侧', M: '正中' }
export const dangerLabels: Record<string, string> = {
  lung: '胸膜与肺', vessel: '血管', nerve: '神经', eye: '眼球',
  medulla: '延髓', viscera: '内脏', pregnancy: '妊娠相关',
}

export function normalizePointTerm(value: string) {
  return value.normalize('NFKD').toLowerCase().replace(/[\p{M}\s'’]/gu, '').replace(/穴$/, '')
}

export function assetUrl(path: string) {
  return import.meta.env.BASE_URL + path
}

export function searchPoints(atlas: Atlas, query: string) {
  const term = normalizePointTerm(query.trim())
  if (!term) return []
  const exactAliases = new Set(atlas.aliases[term] ?? [])

  return atlas.points.flatMap((point) => {
    const terms = [point.name, point.code, point.pinyin, ...point.aliases].map(normalizePointTerm)
    if (terms.slice(0, 2).includes(term)) return [{ point, rank: 0 }]
    if (terms.includes(term) || exactAliases.has(point.id)) return [{ point, rank: 1 }]
    if (terms.some((value) => value.startsWith(term))) return [{ point, rank: 2 }]
    if (terms.some((value) => value.includes(term))) return [{ point, rank: 3 }]
    return []
  }).sort((a, b) => a.rank - b.rank).map(({ point }) => point)
}

import { normalizePointTerm } from '../atlas/data'
import type { Acupoint, Atlas, PointSet } from '../atlas/data'
import { isValidNeedleSpec, manipulations } from '../simulation/simulation'
import type { Manipulation, NeedleSpec } from '../simulation/simulation'

export const sideModes = { auto: '默认', single: '单侧', both: '双侧', L: '左侧', R: '右侧' } as const
export type SideMode = keyof typeof sideModes

export interface PlanEntry {
  ref: string
  sideMode: SideMode
  needle?: NeedleSpec
  retentionMs?: number
  manipulation?: Manipulation
}

export interface Plan {
  id: string
  schemaVersion: 1 | 2
  name: string
  tags: string[]
  entries: PlanEntry[]
  sourceText: string
  createdAt: number
  updatedAt: number
}

export type ReviewIssue = 'unknown' | 'ambiguous' | 'negative' | 'custom' | 'duplicate' | 'invalid'
export const reviewLabels: Record<ReviewIssue, string> = {
  unknown: '未识别', ambiguous: '有多个候选', negative: '含否定词',
  custom: '待复核自定义穴', duplicate: '与先前条目重复', invalid: '条目侧别或参数无效',
}
export interface DraftEntry {
  raw: string
  entry: PlanEntry | null
  issues: ReviewIssue[]
  candidates: string[]
  confirmed: boolean
}
export interface PlanDraft {
  name: string
  tags: string[]
  rows: DraftEntry[]
  sourceText: string
}

export interface PlanCatalog {
  points: Map<string, Acupoint>
  sets: Map<string, PointSet>
  matches: (value: string) => string[]
  name: (ref: string) => string
}

export function createCatalog(atlas: Atlas): PlanCatalog {
  const points = new Map(atlas.points.map((point) => [point.id, point]))
  const sets = new Map(atlas.combinations.map((set) => [set.id, set]))
  const terms = new Map<string, Set<string>>()
  const ids = new Map<string, string>()
  for (const [id, item] of [...points, ...sets]) {
    ids.set(normalizePointTerm(id), id)
    const names = 'pinyin' in item ? [item.name, item.pinyin, ...item.aliases] : [item.name]
    for (const name of names) {
      const term = normalizePointTerm(name)
      const matches = terms.get(term) ?? new Set()
      matches.add(id)
      terms.set(term, matches)
    }
  }
  for (const [term, refs] of Object.entries(atlas.aliases)) {
    terms.set(term, new Set([...(terms.get(term) ?? []), ...refs.filter((ref) => points.has(ref))]))
  }
  return {
    points, sets,
    matches: (value) => {
      const term = normalizePointTerm(value)
      const literal = ids.get(term)
      return literal ? [literal] : [...(terms.get(term) ?? [])]
    },
    name: (ref) => points.get(ref)?.name ?? sets.get(ref)?.name ?? ref,
  }
}

const negation = /不宜针刺|不使用|不针刺|不要|不用|不取|不扎|不针|不选|不加|不做|勿针|勿用|勿取|别扎|别针|别用|避免|禁用|禁刺|禁止|去掉|除去|减去|排除|无需|除外|取消|(?:^|\b)(?:not|no)\b/giu
const suffix = /\(\s*(单侧|双侧|左侧|右侧|左|右)\s*\)$/
const sideForText: Record<string, SideMode> = { 单侧: 'single', 双侧: 'both', 左侧: 'L', 右侧: 'R', 左: 'L', 右: 'R' }

export function readEntry(raw: string, catalog: PlanCatalog): DraftEntry {
  const text = raw.normalize('NFKC').trim()
  const withoutNegation = text.replace(negation, '').replace(/\(\s*\)/g, '').trim()
  const annotated = withoutNegation.match(suffix)
  let sideMode = annotated ? sideForText[annotated[1]] : 'auto'
  let name = annotated ? withoutNegation.slice(0, annotated.index).trim() : withoutNegation
  let candidates = catalog.matches(name)
  if (!candidates.length && /^[左右]/.test(name)) {
    if (sideMode === 'auto') sideMode = sideForText[name[0]]
    name = name.slice(1).trim()
    candidates = catalog.matches(name)
  }

  const entry = candidates.length === 1 ? { ref: candidates[0], sideMode } : null
  const issues: ReviewIssue[] = []
  if (withoutNegation !== text) issues.push('negative')
  if (candidates.length === 0) issues.push('unknown')
  if (candidates.length > 1) issues.push('ambiguous')
  if (entry && catalog.points.get(entry.ref)?.kind === 'custom') issues.push('custom')
  if (entry && !validEntry(entry, catalog)) issues.push('invalid')
  return { raw, entry, issues, candidates, confirmed: false }
}

export function effectiveEntries(entry: PlanEntry, catalog: PlanCatalog): PlanEntry[] {
  const set = catalog.sets.get(entry.ref)
  if (!set) return [entry]
  return set.entries.map(({ pointId, side }) => ({
    ...entry, ref: pointId, sideMode: side === 'L' || side === 'R' ? side : entry.sideMode,
  }))
}

export function validEntry(entry: PlanEntry, catalog: PlanCatalog) {
  if (!Object.hasOwn(sideModes, entry.sideMode) || (!catalog.points.has(entry.ref) && !catalog.sets.has(entry.ref))) return false
  if (catalog.points.get(entry.ref)?.sideType === 'midline' && (entry.sideMode === 'L' || entry.sideMode === 'R')) return false
  return (entry.needle === undefined || isValidNeedleSpec(entry.needle))
    && (entry.retentionMs === undefined || (Number.isSafeInteger(entry.retentionMs) && entry.retentionMs > 0))
    && (entry.manipulation === undefined || Object.hasOwn(manipulations, entry.manipulation))
}

export function duplicateRows(rows: DraftEntry[], catalog: PlanCatalog) {
  const duplicate = new Set<number>()
  const seen = new Set<string>()
  rows.forEach(({ entry }, index) => {
    if (!entry) return
    for (const { ref, sideMode } of effectiveEntries(entry, catalog)) {
      const sides = catalog.points.get(ref)?.sideType === 'midline' ? ['M']
        : sideMode === 'L' || sideMode === 'R' ? [sideMode] : ['L', 'R']
      for (const side of sides) {
        const key = `${ref}:${side}`
        if (seen.has(key)) duplicate.add(index)
        seen.add(key)
      }
    }
  })
  return duplicate
}

function tokenize(line: string) {
  const text = line.normalize('NFKC').replace(/\s+\(/g, '(')
  const tokens = text.match(/(?:\([^)]*\)|[^\s、,;，；|()]+|[()])+/g) ?? []
  const result: string[] = []
  let prefix = ''
  for (const token of tokens) {
    if (!token.replace(negation, '')) { prefix += token; continue }
    result.push(prefix + token)
    prefix = ''
  }
  if (prefix) result.push(prefix)
  return result
}

export function parsePlanText(input: string, catalog: PlanCatalog): PlanDraft[] {
  const drafts: PlanDraft[] = []
  let current: PlanDraft | undefined
  for (const line of input.split(/\r?\n/)) {
    const clean = line.trim()
    if (!clean) continue
    const heading = clean.match(/^([0-9０-９]+)[、.．)）]\s*(.+)$/)
    let entries = clean
    if (heading) {
      const split = heading[2].match(/^(.+?)[：:]\s*(.+)$/)
      current = { name: (split?.[1] ?? heading[2]).trim(), tags: [], rows: [], sourceText: line }
      drafts.push(current)
      entries = split?.[2] ?? ''
    } else if (!current) {
      current = { name: '未命名方案', tags: [], rows: [], sourceText: line }
      drafts.push(current)
    } else {
      current.sourceText += `\n${line}`
    }
    current.rows.push(...tokenize(entries).map((token) => readEntry(token, catalog)))
  }
  return drafts
}

export function draftFromPlan(plan: Plan, catalog: PlanCatalog): PlanDraft {
  return {
    name: plan.name, tags: plan.tags, sourceText: plan.sourceText,
    rows: plan.entries.map((entry) => {
      const valid = validEntry(entry, catalog)
      return {
        entry: valid ? entry : null, raw: catalog.name(entry.ref),
        issues: valid ? [] : ['invalid'], candidates: [], confirmed: valid,
      }
    }),
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

function normalizeNeedle(value: unknown, legacy: boolean): unknown {
  if (!isRecord(value) || !('depthCun' in value)) return value
  const { depthCun, ...needle } = value
  // Version 1 used a fixed scale for its animation.
  return { ...needle, depthMm: needle.depthMm ?? (legacy && typeof depthCun === 'number' ? depthCun * 25 : undefined) }
}

export function millimeterPlan(plan: Plan): Plan {
  if (plan.schemaVersion === 2) return plan
  return { ...plan, schemaVersion: 2, entries: plan.entries.map((entry) => ({
    ...entry, needle: normalizeNeedle(entry.needle, true) as NeedleSpec | undefined,
  })) }
}

export function importPlanJson(input: string, catalog: PlanCatalog): PlanDraft[] {
  const parsed: unknown = JSON.parse(input)
  const values = isRecord(parsed) && 'plans' in parsed ? parsed.plans : Array.isArray(parsed) ? parsed : [parsed]
  if (!Array.isArray(values) || values.length === 0) throw new Error('JSON 中没有方案。')
  return values.map((value, index) => {
    if (!isRecord(value) || (value.schemaVersion !== 1 && value.schemaVersion !== 2)
      || typeof value.name !== 'string' || !Array.isArray(value.entries)) {
      throw new Error(`第 ${index + 1} 份方案的 JSON 格式或版本不受支持。`)
    }
    const tags = Array.isArray(value.tags) ? value.tags.filter((tag): tag is string => typeof tag === 'string') : []
    const rows = value.entries.map((row): DraftEntry => {
      if (!isRecord(row) || typeof row.ref !== 'string') throw new Error(`第 ${index + 1} 份方案有缺少编号的条目。`)
      const recognized = readEntry(row.ref, catalog)
      if (!recognized.entry) return recognized
      const entry = {
        ...recognized.entry, sideMode: row.sideMode === undefined ? 'auto' : row.sideMode as SideMode,
        needle: normalizeNeedle(row.needle, value.schemaVersion === 1) as NeedleSpec | undefined,
        retentionMs: row.retentionMs as number | undefined,
        manipulation: row.manipulation as Manipulation | undefined,
      } satisfies PlanEntry
      const issues: ReviewIssue[] = !validEntry(entry, catalog)
        ? [...recognized.issues, 'invalid'] : recognized.issues
      return { ...recognized, raw: catalog.name(entry.ref), entry: issues.includes('invalid') ? null : entry, issues }
    })
    return { name: value.name, tags, rows, sourceText: typeof value.sourceText === 'string' ? value.sourceText : '' }
  })
}

export function canSaveDraft(draft: PlanDraft, catalog: PlanCatalog) {
  const duplicate = duplicateRows(draft.rows, catalog)
  return Boolean(draft.name.trim()) && draft.rows.length > 0 && draft.rows.every((row, index) =>
    row.entry && validEntry(row.entry, catalog) && (row.confirmed || (!row.issues.length && !duplicate.has(index))))
}

export function planText(plans: Plan[], catalog: PlanCatalog) {
  return plans.map((plan, index) => {
    const entries = plan.entries.map(({ ref, sideMode }) => {
      const name = catalog.name(ref)
      const token = catalog.matches(name).length === 1 ? name : ref
      return sideMode === 'auto' ? token : `${token}（${sideModes[sideMode]}）`
    })
    return `${index + 1}、${plan.name}\n${entries.join('、')}`
  }).join('\n')
}

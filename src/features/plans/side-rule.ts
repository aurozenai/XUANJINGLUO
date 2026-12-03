import type { Side } from '../atlas/data'
import { effectiveEntries } from './plan-data'
import type { Plan, PlanCatalog, PlanEntry, SideMode } from './plan-data'

export type PatientSex = 'male' | 'female'
export type Period = 'am' | 'pm'
type LateralSide = 'L' | 'R'
export interface SideRule {
  singles: string[]
  lead: string | null
  cutoff: string
  sides: Record<PatientSex, Record<Period, LateralSide>>
}
export const defaultSideRule: SideRule = {
  singles: ['PC6', 'TE6', 'TE5'],
  lead: 'PC6',
  cutoff: '12:00',
  sides: { male: { am: 'L', pm: 'R' }, female: { am: 'R', pm: 'L' } },
}
export const patientLabels = { male: '男性', female: '女性' } as const
export const periodLabels = { am: '上午', pm: '下午' } as const

export function periodAt(time: Date, cutoff: string): Period {
  const [hour, minute] = cutoff.split(':').map(Number)
  return time.getHours() * 60 + time.getMinutes() < hour * 60 + minute ? 'am' : 'pm'
}

export interface PlanStep {
  pointId: string
  name: string
  side: Side
  originalSide: Side
  entry: PlanEntry
  status: 'pending' | 'placed' | 'skipped'
  changes: { from: Side; to: Side; at: number }[]
  completedAt?: number
}

function modeFor(entry: PlanEntry, rule: SideRule): SideMode {
  return entry.sideMode === 'auto' ? (rule.singles.includes(entry.ref) ? 'single' : 'both') : entry.sideMode
}

export function resolvePlan(plan: Plan, catalog: PlanCatalog, rule: SideRule, sex: PatientSex, period: Period): PlanStep[] {
  const entries = plan.entries.flatMap((entry) => effectiveEntries(entry, catalog))
  const lead = entries.find((entry) => entry.ref === rule.lead)
  const leadMode = lead ? modeFor(lead, rule) : null
  const singleSide = leadMode === 'L' || leadMode === 'R' ? leadMode : rule.sides[sex][period]

  return entries.flatMap((entry) => {
    const point = catalog.points.get(entry.ref)
    if (!point) throw new Error(`穴位库中缺少 ${entry.ref}，请编辑方案后重试。`)
    const mode = modeFor(entry, rule)
    const sides: Side[] = point.sideType === 'midline' ? ['M'] : mode === 'single' ? [singleSide]
      : mode === 'L' || mode === 'R' ? [mode] : ['L', 'R']
    return sides.map((side) => ({
      pointId: point.id, name: point.name, side, originalSide: side, entry, status: 'pending', changes: [],
    }))
  })
}

export function overrideStep(step: PlanStep, side: LateralSide, at: number): PlanStep {
  if (step.status !== 'pending' || step.side === 'M' || step.side === side) return step
  return { ...step, side, changes: [...step.changes, { from: step.side, to: side, at }] }
}

import type { NeedleSpec } from '../simulation/simulation'
import type { Plan } from './plan-data'
import type { PatientSex, Period, PlanStep, SideRule } from './side-rule'

export interface RunSetup {
  sex: PatientSex
  period: Period
  patient?: string
  needle?: NeedleSpec
  retentionMs?: number
}

export interface PlanRun extends RunSetup {
  id: string
  schemaVersion: 1
  plan: Plan
  rule: SideRule
  cursor: number
  steps: PlanStep[]
  status: 'paused' | 'playing' | 'done' | 'cancelled'
  startedAt: number
  finishedAt?: number
}

export function moveCursor(run: PlanRun, now: number): PlanRun {
  const cursor = run.cursor + 1
  return cursor < run.steps.length ? { ...run, cursor }
    : { ...run, cursor, status: 'done', finishedAt: now }
}

export function updateRunStep(run: PlanRun, step: PlanStep) {
  return { ...run, steps: run.steps.map((item, index) => index === run.cursor ? step : item) }
}

import type { Acupoint, Body, Position, Side } from '../atlas/data'
import { dangerLabels } from '../atlas/data'

export const needleDiameters = [0.16, 0.18, 0.20, 0.25, 0.30, 0.35] as const
export const needleLengths = [{ mm: 13, cun: 0.5 }, { mm: 25, cun: 1 }, { mm: 40, cun: 1.5 },
  { mm: 50, cun: 2 }, { mm: 75, cun: 3 }] as const

export const methods = {
  straight: { name: '直刺', angle: 90 },
  oblique: { name: '斜刺', angle: 45 },
  flat: { name: '平刺', angle: 15 },
} as const

export const manipulations = { lift: '提插', twist: '捻转', reinforce: '补法', reduce: '泻法' } as const
export type Method = keyof typeof methods
export type Manipulation = keyof typeof manipulations
export const visualMmPerCun = 25
export const insertionMs = 650
export const withdrawalMs = 420
export const manipulationMs = 2300
const tipClearanceMm = 10

export interface NeedleSpec {
  diameterMm: typeof needleDiameters[number]
  lengthMm: typeof needleLengths[number]['mm']
  method: Method
  angle: number
  azimuth: number
  depthCun: number
}

export interface NeedleTarget {
  body: Body
  pointId: string
  name: string
  side: Side
  origin: Position
  normal: Position
}

export interface NeedleExecution {
  runId: string
  stepIndex: number
}

export interface SimulatedNeedle extends NeedleTarget, NeedleSpec {
  id: string
  execution?: NeedleExecution
  placedAt: number
  deadline: number | null
  withdrawnAt: number | null
  motion?: { type: Manipulation; start: number }
}

export interface SimulationState {
  needles: SimulatedNeedle[]
  globalDeadline: number | null
}

export const initialSimulation: SimulationState = { needles: [], globalDeadline: null }

export type SimulationAction =
  | { type: 'place'; input: NeedleTarget & NeedleSpec; id: string; time: number; durationMs: number | null; execution?: NeedleExecution }
  | { type: 'withdraw'; id?: string; time: number }
  | { type: 'manipulate'; id: string; motion: Manipulation; time: number }
  | { type: 'global'; deadline: number | null }
  | { type: 'prune'; time: number }

export function isValidNeedleSpec(spec: NeedleSpec) {
  const { diameterMm, lengthMm, method, angle, azimuth, depthCun } = spec
  return needleDiameters.includes(diameterMm) && needleLengths.some(({ mm }) => mm === lengthMm)
    && Object.hasOwn(methods, method) && angle > 0 && angle <= 90 && azimuth >= 0 && azimuth <= 360
    && depthCun > 0 && depthCun * visualMmPerCun <= lengthMm
}

export function simulationReducer(state: SimulationState, action: SimulationAction): SimulationState {
  switch (action.type) {
    case 'place': {
      const { input, id, time, durationMs } = action
      if (!isValidNeedleSpec(input) || (durationMs !== null && (!Number.isFinite(durationMs) || durationMs <= 0))
        || state.needles.some((needle) => needle.body === input.body && needle.pointId === input.pointId && needle.side === input.side)) {
        return state
      }
      return { ...state, needles: [...state.needles, {
        ...input, id, execution: action.execution, placedAt: time, deadline: durationMs === null ? null : time + insertionMs + durationMs, withdrawnAt: null,
      }] }
    }
    case 'withdraw':
      return { ...state, globalDeadline: action.id ? state.globalDeadline : null, needles: state.needles.map((needle) => {
        if (needle.withdrawnAt !== null || (action.id && action.id !== needle.id)) return needle
        return { ...needle, withdrawnAt: action.time }
      }) }
    case 'manipulate':
      return { ...state, needles: state.needles.map((needle) => needle.id === action.id && needle.withdrawnAt === null
        ? { ...needle, motion: { type: action.motion, start: Math.max(action.time, needle.placedAt + insertionMs) } }
        : needle) }
    case 'global':
      return { ...state, globalDeadline: action.deadline }
    case 'prune': {
      const needles = state.needles.filter(({ withdrawnAt }) => withdrawnAt === null || action.time < withdrawnAt + withdrawalMs)
      return needles.length === state.needles.length ? state : { ...state, needles }
    }
  }
}

export function pointWarnings(point: Acupoint, depthCun: number) {
  const warnings: string[] = []
  if (point.danger) warnings.push(`危险提示 · ${dangerLabels[point.danger] ?? point.danger}`)
  if (point.needling?.method === '不针刺') warnings.push('资料标记为不针刺。')
  if (point.needling?.depthCun && depthCun > point.needling.depthCun[1]) {
    warnings.push(`模拟深度超过待复核参考上限（${point.needling.depthCun[1]} 寸）。`)
  }
  if (!point.needling?.depthCun && point.needling?.method !== '不针刺') warnings.push('此穴暂无可比对的深度参考。')
  return [...warnings, ...point.cautions]
}

export function parseMinutes(value: string) {
  if (!value.trim()) return null
  const ms = Math.round(Number(value) * 60_000)
  return Number.isSafeInteger(ms) && ms > 0 ? ms : NaN
}

export function remainingSeconds(deadline: number, now: number) {
  return Math.max(0, Math.ceil((deadline - now) / 1000))
}

export function formatCountdown(seconds: number) {
  const sec = String(seconds % 60).padStart(2, '0')
  const min = String(Math.floor(seconds / 60) % 60).padStart(2, '0')
  const hour = Math.floor(seconds / 3600)
  return hour ? `${hour}:${min}:${sec}` : `${min}:${sec}`
}

function eased(progress: number) {
  const t = Math.max(0, Math.min(1, progress))
  return t * t * (3 - 2 * t)
}

export function needleFrame(needle: SimulatedNeedle, now: number, reducedMotion = false) {
  const depth = needle.depthCun * visualMmPerCun
  const sampled = needle.withdrawnAt ?? now
  const inserted = reducedMotion ? 1 : eased((sampled - needle.placedAt) / insertionMs)
  let tipMm = -tipClearanceMm + (depth + tipClearanceMm) * inserted
  let roll = 0
  let moving = !reducedMotion && now < needle.placedAt + insertionMs
  if (!reducedMotion && needle.motion && sampled >= needle.motion.start) {
    const progress = (sampled - needle.motion.start) / manipulationMs
    if (progress < 1) {
      const envelope = Math.sin(Math.PI * progress)
      const cycle = Math.sin(Math.PI * progress * 6) * envelope
      const amplitude = Math.min(4, depth / 3, needle.lengthMm - depth)
      if (needle.motion.type === 'lift' || needle.motion.type === 'reduce') tipMm += cycle * amplitude
      if (needle.motion.type === 'twist' || needle.motion.type === 'reinforce') roll = cycle * 2.4
      if (needle.motion.type === 'reinforce') tipMm += cycle * amplitude * 0.25
      if (needle.motion.type === 'reduce') roll = cycle * 1.2
      moving = true
    }
  } else if (!reducedMotion && needle.motion) {
    moving = true
  }
  if (needle.withdrawnAt !== null) {
    const removed = reducedMotion ? 1 : eased((now - needle.withdrawnAt) / withdrawalMs)
    return { tipMm: tipMm + (-tipClearanceMm - tipMm) * removed, roll: roll * (1 - removed), moving: removed < 1, visible: removed < 1 }
  }
  return { tipMm, roll, moving, visible: true }
}

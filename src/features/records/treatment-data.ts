import type { Side } from '../atlas/data'
import type { Plan } from '../plans/plan-data'
import type { PlanRun } from '../plans/plan-run'
import type { PatientSex } from '../plans/side-rule'
import { insertionMs } from '../simulation/simulation'

export interface NeedleWithdrawal {
  id: string
  runId: string
  stepIndex: number
  at: number
}

export interface UsedPoint {
  pointId: string
  name: string
  side: Side
  retentionMs: number | null
}

export interface TreatmentRecord {
  id: string
  schemaVersion: 1
  runId: string
  patient: string
  sex: PatientSex
  occurredAt: number
  plan: Plan
  points: UsedPoint[]
  retentionMs: number
  retentionSource: 'measured' | 'entered'
  notes: string
  createdAt: number
  updatedAt: number
}

export interface TreatmentFields {
  patient: string
  occurredAt: number
  retentionMs: number | null
  notes: string
}

export function isRecordableRun(run: PlanRun) {
  return (run.status === 'done' || run.status === 'cancelled') && run.steps.some((step) => step.status === 'placed')
}

export function usedPoints(run: PlanRun, withdrawals: NeedleWithdrawal[]): UsedPoint[] {
  const times = new Map(withdrawals.filter(({ runId }) => runId === run.id).map(({ stepIndex, at }) => [stepIndex, at]))
  return run.steps.flatMap((step, index) => {
    if (step.status !== 'placed') return []
    const withdrawnAt = times.get(index)
    const retentionMs = withdrawnAt === undefined || step.completedAt === undefined
      ? null : Math.max(0, withdrawnAt - step.completedAt - insertionMs)
    return [{ pointId: step.pointId, name: step.name, side: step.side, retentionMs }]
  })
}

export function measuredRetention(points: UsedPoint[]) {
  if (points.length === 0 || points.some(({ retentionMs }) => retentionMs === null)) return null
  return points.reduce((max, { retentionMs }) => Math.max(max, retentionMs ?? 0), 0)
}

export function buildTreatment(run: PlanRun, withdrawals: NeedleWithdrawal[], fields: TreatmentFields, now: number, previous?: TreatmentRecord): TreatmentRecord {
  if (!isRecordableRun(run)) throw new Error('请选择已结束且有模拟进针的执行。')
  if (!fields.patient.trim()) throw new Error('请输入患者代号或姓名。')
  if (!Number.isFinite(new Date(fields.occurredAt).getTime())) throw new Error('请选择有效的日期时间。')
  const points = usedPoints(run, withdrawals)
  const retentionMs = fields.retentionMs ?? measuredRetention(points)
  if (retentionMs === null || !Number.isSafeInteger(retentionMs) || retentionMs < 0) {
    throw new Error('请填写实际留针时长，或完成起针后使用计时结果。')
  }
  return {
    id: run.id, runId: run.id, schemaVersion: 1, patient: fields.patient.trim(),
    sex: run.sex, occurredAt: fields.occurredAt, plan: run.plan, points,
    retentionMs, retentionSource: fields.retentionMs === null ? 'measured' : 'entered',
    notes: fields.notes.trim(), createdAt: previous?.createdAt ?? now, updatedAt: now,
  }
}

function dateBound(input: string, advance = 0) {
  const parsed = input.match(/^(\d{4})-(\d{2})-(\d{2})$/)
  if (!parsed) return null
  const date = new Date(0)
  date.setFullYear(Number(parsed[1]), Number(parsed[2]) - 1, Number(parsed[3]) + advance)
  date.setHours(0, 0, 0, 0)
  return date.getTime()
}

const patientTerm = (value: string) => value.normalize('NFKC').trim().toLocaleLowerCase()

export function filterTreatments(records: TreatmentRecord[], patient: string, from: string, through: string) {
  const query = patientTerm(patient)
  const first = dateBound(from)
  const last = dateBound(through, 1)
  return records.filter((record) => patientTerm(record.patient).includes(query)
    && (first === null || record.occurredAt >= first) && (last === null || record.occurredAt < last))
}

export function localDateTime(epoch: number) {
  const date = new Date(epoch)
  const two = (value: number) => String(value).padStart(2, '0')
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}T${two(date.getHours())}:${two(date.getMinutes())}:${two(date.getSeconds())}`
}

export function displayRetention(ms: number) {
  const seconds = Math.floor(ms / 1000)
  return seconds >= 60 ? `${Math.floor(seconds / 60)} 分 ${seconds % 60} 秒` : `${seconds} 秒`
}

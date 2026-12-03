import Dexie from 'dexie'
import type { EntityTable } from 'dexie'
import type { Plan } from './plan-data'
import type { PlanRun } from './plan-run'
import type { NeedleWithdrawal, TreatmentRecord } from '../records/treatment-data'

export const planDb = new Dexie('xuanjingluo') as Dexie & {
  plans: EntityTable<Plan, 'id'>
  runs: EntityTable<PlanRun, 'id'>
  treatments: EntityTable<TreatmentRecord, 'id'>
  withdrawals: EntityTable<NeedleWithdrawal, 'id'>
  appMeta: EntityTable<{ id: 'generation'; value: number }, 'id'>
}

planDb.version(1).stores({ plans: 'id, updatedAt', runs: 'id, startedAt, status' })
planDb.version(2).stores({ treatments: 'id, occurredAt', withdrawals: 'id, runId', appMeta: 'id' })

export function localId() {
  const bytes = crypto.getRandomValues(new Uint8Array(12))
  return Array.from(bytes, (value) => value.toString(16).padStart(2, '0')).join('')
}

export function downloadLocalFile(name: string, content: string, type: 'json' | 'txt') {
  const url = URL.createObjectURL(new Blob([content], { type: type === 'json' ? 'application/json' : 'text/plain;charset=utf-8' }))
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = `${name.replace(/[\\/:*?"<>|]/g, '_')}.${type}`
  anchor.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

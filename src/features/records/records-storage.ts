import type { PlanRun } from '../plans/plan-run'
import { millimeterPlan } from '../plans/plan-data'
import { planDb } from '../plans/plan-storage'
import type { SideRule } from '../plans/side-rule'
import type { NeedleDefaults } from '../simulation/simulation'
import { buildTreatment } from './treatment-data'
import type { NeedleWithdrawal, TreatmentFields } from './treatment-data'

export async function dataGeneration() {
  return (await planDb.appMeta.get('generation'))?.value ?? 0
}

export function persistRun(run: PlanRun, generation: number) {
  return planDb.transaction('rw', planDb.runs, planDb.appMeta, async () => {
    if (await dataGeneration() === generation) await planDb.runs.put(run)
  })
}

export function persistWithdrawals(withdrawals: NeedleWithdrawal[], generation: number) {
  return planDb.transaction('rw', planDb.withdrawals, planDb.appMeta, async () => {
    if (await dataGeneration() !== generation) return
    const previous = await planDb.withdrawals.bulkGet(withdrawals.map(({ id }) => id))
    const newRows = withdrawals.filter((_, i) => !previous[i])
    if (newRows.length) await planDb.withdrawals.bulkAdd(newRows)
  })
}

export function saveTreatment(runId: string, fields: TreatmentFields, generation: number) {
  return planDb.transaction('rw', [planDb.runs, planDb.withdrawals, planDb.treatments, planDb.appMeta], async () => {
    if (await dataGeneration() !== generation) throw new Error('本地数据已清空，请重新打开记录。')
    const run = await planDb.runs.get(runId)
    if (!run) throw new Error('此方案执行记录已不可用。')
    const withdrawals = await planDb.withdrawals.where('runId').equals(runId).toArray()
    const previous = await planDb.treatments.get(runId)
    const record = buildTreatment(run, withdrawals, fields, Date.now(), previous)
    await planDb.treatments.put(record)
    return record
  })
}

export function exportLocalBackup(settings: { dark: boolean; sideRule: SideRule; needleDefaults?: NeedleDefaults; showClothing?: boolean }) {
  return planDb.transaction('r', [planDb.plans, planDb.runs, planDb.withdrawals, planDb.treatments], async () => {
    const [plans, runs, withdrawals, treatments] = await Promise.all([
      planDb.plans.toArray(), planDb.runs.toArray(), planDb.withdrawals.toArray(), planDb.treatments.toArray(),
    ])
    return {
      format: 'xuanjingluo-local-backup', schemaVersion: 1, exportedAt: Date.now(),
      plans: plans.map(millimeterPlan), runs, withdrawals, treatments, settings,
    }
  })
}

export function clearLocalData() {
  return planDb.transaction('rw', [planDb.plans, planDb.runs, planDb.withdrawals, planDb.treatments, planDb.appMeta], async () => {
    const value = await dataGeneration() + 1
    await Promise.all([planDb.plans.clear(), planDb.runs.clear(), planDb.withdrawals.clear(), planDb.treatments.clear()])
    await planDb.appMeta.put({ id: 'generation', value })
  })
}

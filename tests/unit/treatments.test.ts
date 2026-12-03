import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import type { PlanRun } from '../../src/features/plans/plan-run'
import { planDb } from '../../src/features/plans/plan-storage'
import { defaultSideRule } from '../../src/features/plans/side-rule'
import {
  clearLocalData, dataGeneration, exportLocalBackup, persistRun, persistWithdrawals, saveTreatment,
} from '../../src/features/records/records-storage'
import { buildTreatment, filterTreatments, measuredRetention, usedPoints } from '../../src/features/records/treatment-data'
import type { NeedleWithdrawal } from '../../src/features/records/treatment-data'

const run: PlanRun = {
  id: 'run-1', schemaVersion: 1, sex: 'male', period: 'am',
  cursor: 3, status: 'done', startedAt: 10_000, finishedAt: 16_000, rule: defaultSideRule,
  plan: { id: 'plan-1', schemaVersion: 1, name: '快照方案', sourceText: '内关、支沟', tags: [], entries: [], createdAt: 1, updatedAt: 1 },
  steps: [
    { pointId: 'PC6', name: '内关', side: 'R', originalSide: 'L', entry: { ref: 'PC6', sideMode: 'auto' }, status: 'placed', changes: [{ from: 'L', to: 'R', at: 12_000 }], completedAt: 12_000 },
    { pointId: 'TE6', name: '支沟', side: 'L', originalSide: 'L', entry: { ref: 'TE6', sideMode: 'auto' }, status: 'skipped', changes: [], completedAt: 14_000 },
    { pointId: 'ST25', name: '天枢', side: 'L', originalSide: 'L', entry: { ref: 'ST25', sideMode: 'L' }, status: 'placed', changes: [], completedAt: 15_000 },
  ],
}
const withdrawn: NeedleWithdrawal[] = [
  { id: 'n1', runId: 'run-1', stepIndex: 0, at: 22_650 }, { id: 'n2', runId: 'run-1', stepIndex: 2, at: 22_650 },
  { id: 'other', runId: 'run-2', stepIndex: 0, at: 10_000_000 },
]
const localDay = new Date(2026, 11, 3, 23, 59, 59).getTime()
const fields = { patient: '  Ａ-01  ', occurredAt: localDay, retentionMs: null, notes: ' 模拟记录 ' }

describe('治疗记录', () => {
  it('只记录实际进针的穴位和最后体侧，从进针结束算至起针，取最长留针', () => {
    expect(usedPoints(run, withdrawn)).toEqual([
      { pointId: 'PC6', name: '内关', side: 'R', retentionMs: 10_000 },
      { pointId: 'ST25', name: '天枢', side: 'L', retentionMs: 7000 },
    ])
    expect(usedPoints(run, [{ ...withdrawn[0], at: 12_200 }])[0].retentionMs).toBe(0)
    expect(buildTreatment(run, withdrawn, fields, 23_000)).toMatchObject({
      patient: 'Ａ-01', notes: '模拟记录', retentionMs: 10_000, retentionSource: 'measured', sex: 'male', plan: { name: '快照方案' },
    })
  })

  it('旧执行没有起针时间时要求手填，按本地日历闭区间匹配患者和日期', () => {
    expect(measuredRetention(usedPoints(run, withdrawn.slice(0, 1)))).toBeNull()
    expect(() => buildTreatment(run, [], fields, 23_000)).toThrow()
    const record = buildTreatment(run, [], { ...fields, retentionMs: 0 }, 23_000)
    expect(record).toMatchObject({ retentionMs: 0, retentionSource: 'entered' })
    expect(filterTreatments([record], 'a-01', '2026-12-03', '2026-12-03')).toEqual([record])
    expect(filterTreatments([record], 'a-01', '', '2026-12-02')).toEqual([])
    expect(filterTreatments([record], '其他患者', '', '')).toEqual([])
    expect(() => buildTreatment({ ...run, status: 'playing' }, [], { ...fields, retentionMs: 0 }, 23_000)).toThrow()
  })

  it('备份覆盖快照和起针日志，清空后丢弃旧模拟会话的写入', async () => {
    const epoch = await dataGeneration()
    await planDb.plans.put(run.plan)
    await persistRun(run, epoch)
    await persistWithdrawals(withdrawn.slice(0, 2), epoch)
    await persistWithdrawals([{ ...withdrawn[0], at: 99_000 }], epoch)
    const saved = await saveTreatment(run.id, fields, epoch)
    expect(saved.retentionMs).toBe(10_000)
    const backup = await exportLocalBackup({ dark: false, sideRule: defaultSideRule })
    expect(backup).toMatchObject({ schemaVersion: 1, plans: [{ ...run.plan, schemaVersion: 2 }], runs: [run], treatments: [saved] })
    expect(backup.withdrawals).toHaveLength(2)
    await clearLocalData()
    expect(await dataGeneration()).toBe(epoch + 1)
    await persistRun(run, epoch)
    await persistWithdrawals(withdrawn, epoch)
    await expect(saveTreatment(run.id, fields, epoch)).rejects.toThrow()
    expect(await planDb.runs.count()).toBe(0)
    expect(await planDb.withdrawals.count()).toBe(0)
    expect(await planDb.treatments.count()).toBe(0)
    expect(await planDb.plans.count()).toBe(0)
    planDb.close()
  })
})

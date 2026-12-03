import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { Atlas } from '../../src/features/atlas/data'
import {
  canSaveDraft, createCatalog, duplicateRows, importPlanJson, millimeterPlan, parsePlanText, planText, readEntry,
} from '../../src/features/plans/plan-data'
import type { Plan, PlanEntry } from '../../src/features/plans/plan-data'
import { defaultSideRule, overrideStep, periodAt, resolvePlan } from '../../src/features/plans/side-rule'
import type { PatientSex, Period } from '../../src/features/plans/side-rule'

const atlas = JSON.parse(readFileSync('public/data/atlas.v1.json', 'utf8')) as Atlas
const catalog = createCatalog(atlas)
const toPlan = (entries: PlanEntry[]): Plan => ({ id: 'test', schemaVersion: 1, name: '测试', tags: [], entries, sourceText: '', createdAt: 1, updatedAt: 1 })

describe('方案解析与复核', () => {
  it('解析多份方子，识别别名、组合穴和待复核自定义穴', () => {
    const drafts = parsePlanText('1、基础方\n合谷、内关（单侧）、足三里\n2、组合方\n阴陵穴、腹五针、大鱼际穴', catalog)
    expect(drafts.map(({ name }) => name)).toEqual(['基础方', '组合方'])
    expect(drafts[0].rows.map(({ entry }) => entry?.ref)).toEqual(['LI4', 'PC6', 'ST36'])
    expect(drafts[0].rows[1].entry).toEqual({ ref: 'PC6', sideMode: 'single' })
    expect(drafts[1].rows[0].entry?.ref).toBe('SP9')
    expect(drafts[1].rows[1].entry?.ref).toBe('combo-abdominal-five')
    expect(drafts[1].rows[2].issues).toContain('custom')
    expect(drafts[1].sourceText).toContain('阴陵穴')
    expect(canSaveDraft(drafts[0], catalog)).toBe(true)
    expect(canSaveDraft(drafts[1], catalog)).toBe(false)
    drafts[1].rows[2].confirmed = true
    expect(canSaveDraft(drafts[1], catalog)).toBe(true)
  })

  it('识别分隔符、体侧、未知、歧义、否定与重复', () => {
    const [draft] = parsePlanText('1.体侧检查：合谷穴,足三里 双侧测试\n天池、不要 内关（单侧）、合谷（双侧）、右天枢；左天枢', catalog)
    expect(draft.rows.map(({ entry }) => entry)).toEqual([
      { ref: 'LI4', sideMode: 'auto' }, { ref: 'ST36', sideMode: 'auto' }, null, null,
      { ref: 'PC6', sideMode: 'single' }, { ref: 'LI4', sideMode: 'both' }, { ref: 'ST25', sideMode: 'R' }, { ref: 'ST25', sideMode: 'L' },
    ])
    expect(draft.rows[2].issues).toContain('unknown')
    expect(draft.rows[3].candidates.sort()).toEqual(['CV24', 'PC1'])
    expect(draft.rows[4].issues).toContain('negative')
    expect([...duplicateRows(draft.rows, catalog)]).toEqual([5])
    expect(readEntry('合谷（不针刺）', catalog).issues).toContain('negative')
    expect(canSaveDraft(draft, catalog)).toBe(false)
  })

  it('文本保留次序和体侧，JSON 保留参数并再次检查输入', () => {
    const needle = { diameterMm: 0.25, lengthMm: 25, method: 'straight', angle: 90, azimuth: 0, depthMm: 12.5 } as const
    const plan = toPlan([{ ref: 'PC1', sideMode: 'L', needle, retentionMs: 30_000 }, { ref: 'TE5', sideMode: 'both' }])
    const [textDraft] = parsePlanText(planText([plan], catalog), catalog)
    expect(textDraft.rows[0].entry).toEqual({ ref: 'PC1', sideMode: 'L' })
    expect(textDraft.rows[1].entry).toEqual({ ref: 'TE5', sideMode: 'both' })
    const [jsonDraft] = importPlanJson(JSON.stringify({ plans: [millimeterPlan(plan)] }), catalog)
    expect(jsonDraft.rows[0].entry).toEqual(plan.entries[0])
    const [bad] = importPlanJson(JSON.stringify({ ...plan, entries: [{ ref: 'LI4', needle: null }] }), catalog)
    expect(bad.rows[0].issues).toContain('invalid')
    expect(() => importPlanJson(JSON.stringify({ ...plan, schemaVersion: 99 }), catalog)).toThrow()
  })
  it('旧版 JSON 和库中方案用原绘图比例换算，保持进深和条目参数', () => {
    const needle = { diameterMm: 0.30, lengthMm: 40, method: 'oblique', angle: 45, azimuth: 30, depthCun: 0.35 }
    const legacy = { ...toPlan([]), entries: [{ ref: 'LI4', sideMode: 'L', needle, retentionMs: 45_000 }] }
    const [draft] = importPlanJson(JSON.stringify(legacy), catalog)
    const migrated = millimeterPlan(legacy as unknown as Plan)
    expect(migrated.schemaVersion).toBe(2)
    expect(migrated.entries[0]).toEqual(draft.rows[0].entry)
    expect(migrated.entries[0]).toMatchObject({ needle: { depthMm: 8.75, angle: 45 }, retentionMs: 45_000 })
    expect(migrated.entries[0].needle).not.toHaveProperty('depthCun')
    expect(legacy.entries[0].needle).toHaveProperty('depthCun', 0.35)
    const [invalid] = importPlanJson(JSON.stringify({ ...legacy, schemaVersion: 2 }), catalog)
    expect(invalid.rows[0].issues).toContain('invalid')
    const [current] = importPlanJson(JSON.stringify({
      ...migrated, entries: [{ ...legacy.entries[0], needle: { ...needle, depthMm: 12 } }],
    }), catalog)
    expect(current.rows[0].entry?.needle).toMatchObject({ depthMm: 12 })
    expect(current.rows[0].entry?.needle).not.toHaveProperty('depthCun')
  })

})

describe('单侧判定', () => {
  it.each<[PatientSex, Period, string]>([
    ['male', 'am', 'L'], ['male', 'pm', 'R'], ['female', 'am', 'R'], ['female', 'pm', 'L'],
  ])('患者 %s 时段 %s 使用 %s，并适用于单独出现的支沟或外关', (sex, period, side) => {
    const refs = ['PC6', 'TE5', 'TE6']
    const steps = resolvePlan(toPlan(refs.map((ref) => ({ ref, sideMode: 'auto' }))), catalog, defaultSideRule, sex, period)
    expect(steps.map(({ side }) => side)).toEqual([side, side, side])
    for (const ref of refs.slice(1)) expect(resolvePlan(toPlan([{ ref, sideMode: 'auto' }]), catalog, defaultSideRule, sex, period)[0].side).toBe(side)
  })

  it('按本机分界判定，组合穴展开保留顺序，并记临时改侧', () => {
    expect(periodAt(new Date(2026, 11, 3, 11, 59), '12:00')).toBe('am')
    expect(periodAt(new Date(2026, 11, 3, 12, 0), '12:00')).toBe('pm')
    expect(periodAt(new Date(2026, 11, 3, 12, 0), '13:00')).toBe('am')
    const plan = toPlan([
      { ref: 'PC6', sideMode: 'R' }, { ref: 'TE5', sideMode: 'auto' }, { ref: 'TE6', sideMode: 'both' },
      { ref: 'combo-abdominal-five', sideMode: 'auto' },
    ])
    const steps = resolvePlan(plan, catalog, defaultSideRule, 'male', 'am')
    expect(steps.map(({ pointId, side }) => [pointId, side])).toEqual([
      ['PC6', 'R'], ['TE5', 'R'], ['TE6', 'L'], ['TE6', 'R'], ['CV12', 'M'], ['CV4', 'M'],
      ['ST25', 'L'], ['ST25', 'R'], ['CV6', 'M'],
    ])
    const edited = overrideStep(steps[0], 'L', 123)
    expect(edited).toMatchObject({ side: 'L', originalSide: 'R', changes: [{ from: 'R', to: 'L', at: 123 }] })
    expect(overrideStep(steps[4], 'R', 123)).toBe(steps[4])
  })
})

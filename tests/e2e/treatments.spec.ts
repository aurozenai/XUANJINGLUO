import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import { defaultSideRule } from '../../src/features/plans/side-rule'
import type { PlanRun } from '../../src/features/plans/plan-run'

test('升级旧版数据库，补录、查询和导出后清空全部本地数据', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', '数据升级与备份在桌面验收')
  const day = new Date(2026, 11, 3, 10, 30).getTime()
  const old: PlanRun = {
    id: 'legacy-run', schemaVersion: 1, sex: 'female', period: 'am', status: 'done', cursor: 1,
    startedAt: day, finishedAt: day + 1000, rule: defaultSideRule,
    plan: { id: 'legacy-plan', schemaVersion: 1, name: '旧版执行', tags: [], entries: [{ ref: 'PC6', sideMode: 'single' }], sourceText: '内关（单侧）', createdAt: day, updatedAt: day },
    steps: [{ pointId: 'PC6', name: '内关', side: 'R', originalSide: 'R', entry: { ref: 'PC6', sideMode: 'single' }, status: 'placed', changes: [], completedAt: day + 100 }],
  }
  await page.route('**/seed-records', (route) => route.fulfill({ contentType: 'text/html', body: '<html><title>Legacy DB fixture</title></html>' }))
  await page.goto('/seed-records')
  await page.evaluate((run) => new Promise<void>((resolve, reject) => {
    const request = indexedDB.open('xuanjingluo', 10)
    request.onerror = () => reject(request.error)
    request.onupgradeneeded = () => {
      const plans = request.result.createObjectStore('plans', { keyPath: 'id' })
      plans.createIndex('updatedAt', 'updatedAt')
      plans.add(run.plan)
      const runs = request.result.createObjectStore('runs', { keyPath: 'id' })
      runs.createIndex('startedAt', 'startedAt')
      runs.createIndex('status', 'status')
      runs.add(run)
    }
    request.onsuccess = () => { request.result.close(); resolve() }
  }), old)

  await page.goto('/')
  await page.getByRole('button', { name: '治疗记录', exact: true }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: '生成治疗记录' }).click()
  await expect(dialog.getByText('起针时间未记录', { exact: true })).toBeVisible()
  await dialog.getByRole('textbox', { name: '患者代号或姓名' }).fill('演练-LEGACY')
  const save = dialog.getByRole('button', { name: '保存治疗记录' })
  await expect(save).toBeDisabled()
  await dialog.getByRole('spinbutton', { name: '留针时长（秒）' }).fill('132')
  await dialog.getByRole('textbox', { name: '备注' }).fill('旧版执行的手动补录')
  await save.click()
  await expect(dialog.getByText('治疗记录已保存。')).toBeVisible()

  await page.reload()
  await page.getByRole('button', { name: '治疗记录', exact: true }).click()
  const query = dialog.getByRole('textbox', { name: '查询患者' })
  await query.fill('LEGACY')
  await expect(dialog.getByText('显示 1 条治疗记录')).toBeVisible()
  await dialog.getByLabel('截止日期').fill('2026-12-02')
  await expect(dialog.getByText('显示 0 条治疗记录')).toBeVisible()
  await dialog.getByLabel('截止日期').fill('2026-12-03')
  await query.fill('不同患者')
  await expect(dialog.getByText('显示 0 条治疗记录')).toBeVisible()
  await query.fill('')
  await dialog.getByText('演练-LEGACY', { exact: true }).click()
  await expect(dialog.getByText('旧版执行的手动补录', { exact: true })).toBeVisible()

  const download = page.waitForEvent('download')
  await dialog.getByRole('button', { name: '导出本地备份' }).click()
  const saved = JSON.parse(await readFile(await (await download).path(), 'utf8'))
  expect(saved).toMatchObject({
    format: 'xuanjingluo-local-backup', schemaVersion: 1, plans: [{ id: 'legacy-plan' }],
    treatments: [{ patient: '演练-LEGACY', retentionMs: 132_000, plan: { name: '旧版执行' }, points: [{ pointId: 'PC6', side: 'R' }] }],
  })
  await dialog.getByRole('button', { name: '清空全部本地数据' }).click()
  await dialog.getByRole('button', { name: '取消', exact: true }).click()
  await expect(dialog.getByText('显示 1 条治疗记录')).toBeVisible()
  await dialog.getByRole('button', { name: '清空全部本地数据' }).click()
  await dialog.getByRole('button', { name: '确认清空' }).click()
  await expect(dialog.getByText('全部本地数据已清空。')).toBeVisible()
  await expect(dialog.getByText('显示 0 条治疗记录')).toBeVisible()
  await dialog.getByRole('button', { name: '关闭治疗记录' }).click()
  await page.getByRole('button', { name: '方案库', exact: true }).click()
  await expect(dialog.getByText('暂无已保存方案。')).toBeVisible()
})

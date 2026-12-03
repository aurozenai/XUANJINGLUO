import { expect, test } from '@playwright/test'

test('加载图谱并在各视口保持可用', async ({ page }, testInfo) => {
  const pageErrors: string[] = []
  page.on('pageerror', (error) => pageErrors.push(error.message))
  const skin = page.waitForResponse((response) => response.url().endsWith('/models/skin.glb'))
  await page.goto('/')
  expect((await skin).ok()).toBe(true)
  await expect(page.getByRole('heading', { name: '合谷', exact: true })).toBeVisible()
  await expect(page.locator('canvas')).toBeVisible()
  await expect(page.getByText('正在载入 3D 模型…')).toBeHidden({ timeout: 20_000 })
  await expect(page.getByRole('alert')).toHaveCount(0)
  await expect(page.getByText('本工具只作为临床辅助参考。', { exact: false })).toBeInViewport()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(await page.evaluate(() => innerWidth))
  await page.screenshot({ path: testInfo.outputPath('atlas.png'), fullPage: true })

  const views = page.getByRole('group', { name: '预设视角' })
  await views.getByRole('button', { name: '背面' }).click()
  await expect(page.getByLabel('患者左右方向')).toHaveText('患者左患者右')
  await views.getByRole('button', { name: '左侧' }).click()
  await expect(page.getByLabel('患者左右方向')).toHaveText('近侧 · 患者左远侧 · 患者右')
  await views.getByRole('button', { name: '右侧' }).click()
  await expect(page.getByLabel('患者左右方向')).toHaveText('近侧 · 患者右远侧 · 患者左')
  await views.getByRole('button', { name: '正面' }).click()
  await expect(page.getByLabel('患者左右方向')).toHaveText('患者右患者左')

  const search = page.getByRole('searchbox')
  await search.fill('阴陵穴')
  await page.getByRole('button', { name: '阴陵泉 SP9' }).click()
  await expect(page.getByRole('heading', { name: '阴陵泉' })).toBeVisible()
  await page.getByRole('button', { name: '患者右侧', exact: true }).click()
  await expect(page.getByRole('button', { name: '患者右侧', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: '定位到穴位' }).click()

  await search.fill('GV24⁺')
  await page.getByRole('button', { name: '印堂 GV24+' }).click()
  await expect(page.getByRole('link', { name: 'GB/T 12346—2021 · 第 37 页' })).toHaveAttribute('href', /\.pdf#page=43$/)
  await search.fill('腹五针')
  await page.getByRole('button', { name: '左天枢' }).click()
  await expect(page.getByRole('heading', { name: '天枢' })).toBeVisible()
  await page.getByRole('button', { name: '右天枢' }).click()
  await expect(page.getByRole('button', { name: '患者右侧', exact: true })).toHaveAttribute('aria-pressed', 'true')

  const theme = page.getByRole('button', { name: '切换到深色主题' })
  await theme.click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await page.reload()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  expect(pageErrors).toEqual([])
})

test('筛选奇经并加载肌肉和骨骼图层', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', '图层解码与经络筛选在桌面视口覆盖')
  await page.goto('/')
  const locate = page.getByRole('button', { name: '定位到穴位' })
  await expect(locate).toBeEnabled({ timeout: 20_000 })
  const canvas = page.locator('canvas')
  const { width, height } = (await canvas.boundingBox())!
  // Default 33° front camera at 3.4 m, looking at y = 0.855 m.
  const pixelsPerMeter = height / (2 * Math.tan(33 * Math.PI / 360) * (3.4 - 0.08736))
  await canvas.click({ position: { x: width / 2 + 0.01956 * pixelsPerMeter, y: height / 2 - 0.70038 * pixelsPerMeter } })
  await expect(page.getByRole('heading', { name: '迎香', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: '患者左侧', exact: true })).toHaveAttribute('aria-pressed', 'true')

  const layerControls = page.getByRole('group', { name: '模型图层' })
  for (const [name, model] of [['肌肉', 'muscle'], ['骨骼', 'bone']]) {
    const fetched = page.waitForResponse((response) => response.url().endsWith(`/models/${model}.glb`))
    const button = layerControls.getByRole('button', { name })
    await button.click()
    expect((await fetched).ok()).toBe(true)
    await expect(button).toHaveAttribute('aria-pressed', 'true')
    await expect(locate).toBeEnabled({ timeout: 15_000 })
  }
  await page.getByRole('button', { name: '阴维脉 示意' }).click()
  await page.getByText('阴维脉体表循行示意').click()
  await expect(page.getByText('八脉交会穴', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: '内关', exact: true }).click()
  await expect(page.getByRole('heading', { name: '内关' })).toBeVisible()
  await expect(page.getByRole('alert')).toHaveCount(0)
})

test('切换三种人体时保留穴位和患者体侧', async ({ page }, testInfo) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto('/')
  const body = page.getByRole('group', { name: '人体模型' })
  const selection = page.getByRole('button', { name: '患者右侧', exact: true })
  const locate = page.getByRole('button', { name: '定位到穴位' })
  await expect(locate).toBeEnabled({ timeout: 20_000 })
  await selection.click()
  const expectReady = async () => {
    await expect(locate).toBeEnabled({ timeout: 25_000 })
    await expect(page.getByRole('alert')).toHaveCount(0)
    await expect(selection).toHaveAttribute('aria-pressed', 'true')
  }

  for (const [label, file] of [['女性', 'female'], ['中性', 'neutral']]) {
    const fetched = page.waitForResponse((response) => response.url().endsWith(`/models/${file}-skin.glb`))
    await body.getByRole('button', { name: label }).click()
    expect((await fetched).ok()).toBe(true)
    await expectReady()
    await expect(page.getByRole('heading', { name: `${label}人体`, exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: '正面', exact: true })).toHaveAttribute('aria-pressed', 'true')
    await expect(page.locator('.stage-top').getByText('近似位置')).toBeVisible()
    await expect(page.locator('.point-detail').getByText('近似位置')).toBeVisible()
    await expect(page.getByRole('heading', { name: '合谷', exact: true })).toBeVisible()
    await page.screenshot({ path: testInfo.outputPath(`atlas-${file}.png`), fullPage: true })
    await locate.click()
  }

  await body.getByRole('button', { name: '男性' }).click()
  await expectReady()
  await expect(page.getByRole('heading', { name: '男性人体', exact: true })).toBeVisible()
  await expect(page.getByText('近似位置', { exact: true })).toHaveCount(0)
  expect(errors).toEqual([])
})

test('替代人体的骨骼和肌肉使用对应的模型资源', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', '图层渲染在桌面检查')
  await page.goto('/')
  const models = page.getByRole('group', { name: '人体模型' })
  const layers = page.getByRole('group', { name: '模型图层' })
  await expect(page.getByRole('button', { name: '定位到穴位' })).toBeEnabled({ timeout: 20_000 })
  await layers.getByRole('button', { name: '皮肤' }).click()

  for (const [label, file] of [['女性', 'female'], ['中性', 'neutral']]) {
    await models.getByRole('button', { name: label }).click()
    await expect(page.getByRole('button', { name: '定位到穴位' })).toBeEnabled()
    for (const [name, layer] of [['骨骼', 'bone'], ['肌肉', 'muscle']]) {
      const fetched = page.waitForResponse((response) => response.url().endsWith(`/models/${file}-${layer}.glb`))
      const button = layers.getByRole('button', { name })
      await button.click()
      expect((await fetched).ok()).toBe(true)
      await expect(button).toHaveAttribute('aria-pressed', 'true')
      await expect(page.getByText('肌肉与骨骼为配准示意')).toBeVisible()
      await expect(page.getByRole('button', { name: '定位到穴位' })).toBeEnabled({ timeout: 15_000 })
      await expect(page.getByRole('alert')).toHaveCount(0)
      await button.click()
    }
  }
})

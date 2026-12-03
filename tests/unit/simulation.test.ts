import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { Atlas, BodyLayout } from '../../src/features/atlas/data'
import { needleDirection } from '../../src/features/simulation/needle-scene'
import {
  defaultNeedle, formatCountdown, initialSimulation, insertionMs, isValidNeedleSpec, manipulationMs, needleFrame,
  parseMinutes, pointWarnings, remainingSeconds, simulationReducer, withdrawalMs,
} from '../../src/features/simulation/simulation'
import type { NeedleSpec, NeedleTarget, SimulationAction } from '../../src/features/simulation/simulation'

const atlas = JSON.parse(readFileSync('public/data/atlas.v1.json', 'utf8')) as Atlas
const target: NeedleTarget = { body: 'male', pointId: 'LI4', name: '合谷', side: 'L', origin: [100, 200, 40], normal: [0, 0, 1] }
const spec: NeedleSpec = { diameterMm: 0.25, lengthMm: 25, method: 'straight', angle: 90, azimuth: 0, depthMm: 12.5 }
const placement: Extract<SimulationAction, { type: 'place' }> = {
  type: 'place', id: 'left', input: { ...target, ...spec }, time: 10_000, durationMs: 30_000,
}
const placed = simulationReducer(initialSimulation, placement)

describe('模拟针刺参数和皮面法线', () => {
  it('支持三个刺法的夹角与切面方向，并朝向体表里面', () => {
    expect(needleDirection([0, 0, 1], 90, 0).z).toBeCloseTo(-1)
    expect(needleDirection([0, 0, 1], 45, 0).y).toBeCloseTo(Math.SQRT1_2)
    expect(needleDirection([0, 0, 1], 45, 90).x).toBeCloseTo(-Math.SQRT1_2)
    expect(needleDirection([0, 1, 0], 15, 15).length()).toBeCloseTo(1)
  })

  it('使用当前模型的单位法线，前腹部朝前', () => {
    const layouts = ['female', 'neutral'].map((body) =>
      JSON.parse(readFileSync(`public/data/body-${body}.v1.json`, 'utf8')) as BodyLayout,
    )
    for (const { surfaceNormals } of [atlas, ...layouts]) {
      expect(Object.keys(surfaceNormals!)).toHaveLength(atlas.points.length)
      for (const point of Object.values(surfaceNormals!)) {
        for (const normal of Object.values(point)) expect(Math.hypot(...normal)).toBeCloseTo(1, 4)
      }
      expect(surfaceNormals!.CV8.M![2]).toBeGreaterThan(0.45)
    }
  })

  it('区分针长约束和待复核参考风险', () => {
    const zhongfu = atlas.points.find(({ id }) => id === 'LU1')!
    expect(pointWarnings(zhongfu)).toContain('危险提示 · 胸膜与肺')
    expect(pointWarnings(zhongfu).join(' ')).not.toContain('寸')
    expect(pointWarnings(atlas.points.find(({ id }) => id === 'CV8')!)).toContain('资料标记为不针刺。')
    expect(defaultNeedle).toMatchObject({ diameterMm: 0.30, lengthMm: 40, depthMm: 15 })
    expect(isValidNeedleSpec({ ...spec, depthMm: 25.1 })).toBe(false)
    expect(isValidNeedleSpec({ ...spec, depthMm: 25 })).toBe(true)
    expect(isValidNeedleSpec({ ...spec, depthMm: 0 })).toBe(false)
    expect(isValidNeedleSpec({ ...spec, depthMm: NaN })).toBe(false)
    expect(isValidNeedleSpec({ ...spec, depthMm: '12.5' })).toBe(false)
    expect(isValidNeedleSpec(spec)).toBe(true)
  })
})

describe('模拟会话和留针计时', () => {
  it('避免为同一模型和体侧重复放针，时间从进针完成计起', () => {
    expect(placed.needles[0].deadline).toBe(10_000 + insertionMs + 30_000)
    expect(simulationReducer(placed, { ...placement, id: 'duplicate' })).toBe(placed)
    expect(simulationReducer(placed, { ...placement, id: 'female', input: { ...placement.input, body: 'female' } }).needles).toHaveLength(2)
    expect(simulationReducer(placed, { ...placement, id: 'right', input: { ...placement.input, side: 'R' } }).needles).toHaveLength(2)
  })

  it('全局和单针使用各自截止时间，到时保留针，逐根或全部起针', () => {
    const two = simulationReducer(placed, { ...placement, id: 'right', time: 11_000, input: { ...placement.input, side: 'R' } })
    const timed = simulationReducer(two, { type: 'global', deadline: 50_000 })
    expect(remainingSeconds(two.needles[0].deadline!, 41_000)).toBe(0)
    expect(remainingSeconds(two.needles[1].deadline!, 41_000)).toBe(1)
    expect(remainingSeconds(timed.globalDeadline!, 41_000)).toBe(9)
    const left = simulationReducer(timed, { type: 'withdraw', id: 'left', time: 42_000 })
    expect(simulationReducer(left, { type: 'prune', time: 42_000 + withdrawalMs - 1 }).needles).toHaveLength(2)
    const one = simulationReducer(left, { type: 'prune', time: 42_000 + withdrawalMs })
    expect(one.needles.map(({ id }) => id)).toEqual(['right'])
    expect(one.globalDeadline).toBe(50_000)
    const all = simulationReducer(one, { type: 'withdraw', time: 43_000 })
    expect(all.globalDeadline).toBeNull()
    expect(simulationReducer(all, { type: 'prune', time: 43_000 + withdrawalMs }).needles).toEqual([])
    expect(parseMinutes('0.5')).toBe(30_000)
    expect(parseMinutes('')).toBeNull()
    expect(parseMinutes('-1')).toBeNaN()
    expect(formatCountdown(3661)).toBe('1:01:01')
  })

  it.each([90, 45, 15])('与皮面夹角 %i 度时，进深沿针轴保持 15 mm', (angle) => {
    const needle = { ...placed.needles[0], ...defaultNeedle, angle }
    const tip = needleDirection(needle.normal, needle.angle, needle.azimuth)
      .multiplyScalar(needleFrame(needle, needle.placedAt + insertionMs).tipMm)
    expect(tip.length()).toBeCloseTo(15)
    expect(tip.z).toBeCloseTo(-15 * Math.sin(angle * Math.PI / 180))
  })

  it('进针、四种手法和起针连续更新，对减少动画偏好显示终态', () => {
    const before = needleFrame(placed.needles[0], 10_000)
    expect(before.tipMm).toBeLessThan(0)
    const stable = needleFrame(placed.needles[0], 10_000 + insertionMs)
    expect(stable).toMatchObject({ tipMm: 12.5, moving: false })
    for (const motion of ['lift', 'twist', 'reinforce', 'reduce'] as const) {
      const moved = simulationReducer(placed, { type: 'manipulate', id: 'left', motion, time: 12_000 })
      const frame = needleFrame(moved.needles[0], 12_000 + manipulationMs / 4)
      expect(frame.moving).toBe(true)
      expect(frame.tipMm !== stable.tipMm || frame.roll !== 0).toBe(true)
      expect(needleFrame(moved.needles[0], 12_000 + manipulationMs)).toEqual(stable)
    }
    const removed = simulationReducer(placed, { type: 'withdraw', id: 'left', time: 12_000 })
    expect(needleFrame(removed.needles[0], 12_000 + withdrawalMs / 2).moving).toBe(true)
    expect(needleFrame(removed.needles[0], 12_000 + withdrawalMs).visible).toBe(false)
    expect(needleFrame(placed.needles[0], 10_000, true)).toEqual(stable)
  })
})

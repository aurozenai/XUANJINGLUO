import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { fitLandmarks } from '../../scripts/lib/landmark-map'
import type { Atlas, BodyLayout, Position } from '../../src/features/atlas/data'

const read = <T>(file: string) => JSON.parse(readFileSync(`public/data/${file}`, 'utf8')) as T
const atlas = read<Atlas>('atlas.v1.json')
const female = read<BodyLayout>('body-female.v1.json')
const neutral = read<BodyLayout>('body-neutral.v1.json')

describe('人体标志点配准', () => {
  it('插值经过给定标志点，并保留两侧镜像', () => {
    const samples: Position[] = [[-100, 200, 0], [100, 200, 0], [0, 300, 50], [0, 380, -50], [0, 470, 0]]
    const pairs = samples.map((source) => ({
      source, target: [source[0] * 1.2, source[1] + (source[1] === 470 ? 10 : 0), source[2] - 2] as Position,
    }))
    const map = fitLandmarks(pairs)
    for (const { source, target } of pairs) {
      map(source).forEach((value, axis) => expect(value).toBeCloseTo(target[axis], 7))
    }
    expect(map([-45, 330, 20])[0]).toBeCloseTo(-map([45, 330, 20])[0], 7)
  })
})

describe('女性与中性图谱', () => {
  it.each([female, neutral])('$model 迁移全部穴位和经络，保留患者体侧', (body) => {
    expect(body.heightMm).toBeGreaterThan(1500)
    expect(Object.keys(body.coordinates)).toHaveLength(atlas.points.length)
    for (const point of atlas.points) {
      const coordinates = body.coordinates[point.id]
      expect(Object.keys(coordinates).sort()).toEqual(Object.keys(point.coordinates).sort())
      const correctSide = coordinates.M || (coordinates.L![0] > 0 && coordinates.R![0] < 0)
      expect(correctSide).toBeTruthy()
    }

    expect(Object.keys(body.paths)).toHaveLength(atlas.meridians.length)
    for (const { id, paths } of atlas.meridians) {
      expect(body.paths[id].map(({ side }) => side)).toEqual(paths.map(({ side }) => side))
      for (const { positions } of body.paths[id]) {
        const continuous = positions.every(([x, y, z], i) => {
          const previous = positions[i - 1]
          return !previous || Math.hypot(x - previous[0], y - previous[1], z - previous[2]) <= 15
        })
        expect(continuous).toBe(true)
      }
    }
  })

  it('女性点位随参考体表的姿势迁移，中性点位亦重新计算', () => {
    const reference = atlas.points.find(({ id }) => id === 'LI4')!.coordinates.L!
    expect(female.coordinates.LI4.L![0]).toBeGreaterThan(reference[0] + 40)
    expect(neutral.coordinates.LI4.L![0]).toBeLessThan(reference[0])
    expect(female.coordinates.LI4.L).not.toEqual(neutral.coordinates.LI4.L)
  })
})

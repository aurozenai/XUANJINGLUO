import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { normalizePointTerm, searchPoints } from '../../src/features/atlas/data'
import type { Atlas } from '../../src/features/atlas/data'

const atlas = JSON.parse(readFileSync('public/data/atlas.v1.json', 'utf8')) as Atlas

describe('图谱检索', () => {
  it.each([
    ['合谷穴', 'LI4'], ['LＩ４', 'LI4'], ['Hé Gǔ', 'LI4'], ['阴陵穴', 'SP9'],
    ['GV24⁺', 'GV24+'], ['清冷渊', 'TE11'], ['大鱼际穴', 'custom-dayuji'], ['EX-HN5', 'EX-HN5'],
  ])('检索 %s 找到 %s', (query, id) => {
    expect(searchPoints(atlas, query)[0]?.id).toBe(id)
  })

  it('保留同名别名的全部候选', () => {
    expect(atlas.aliases[normalizePointTerm('天池穴')]).toEqual(['CV24', 'PC1'])
    expect(searchPoints(atlas, '天池穴').slice(0, 2).map(({ id }) => id)).toEqual(['PC1', 'CV24'])
  })

  it('处理未知穴名和空白', () => {
    expect(searchPoints(atlas, '待定测试穴')).toEqual([])
    expect(searchPoints(atlas, '   ')).toEqual([])
  })
})

describe('图谱数据', () => {
  it('构建完整的经穴、经外奇穴和奇经数据', () => {
    const regular = atlas.points.filter(({ kind }) => kind === 'meridian')
    expect(regular).toHaveLength(362)
    expect(regular.every(({ source, accuracy }) => source && accuracy === '待复核')).toBe(true)
    expect(atlas.points.filter(({ kind }) => kind === 'extra')).toHaveLength(50)
    expect(atlas.meridians.filter(({ type }) => type === 'primary')).toHaveLength(12)
    expect(atlas.meridians.filter(({ type }) => type === 'vessel')).toHaveLength(8)
    expect(atlas.meridians.filter(({ schematic }) => schematic)).toHaveLength(6)
    expect(regular.find(({ id }) => id === 'GV24+')?.source?.page).toBe(37)
  })

  it('迎香的体侧与患者左右一致', () => {
    const yingxiang = atlas.points.find(({ id }) => id === 'LI20')!
    expect(yingxiang.coordinates.L?.[0]).toBeGreaterThan(0)
    expect(yingxiang.coordinates.R?.[0]).toBeLessThan(0)
  })

  it('组合穴保留天枢两侧的顺序，零深度草稿使用不针刺', () => {
    expect(atlas.combinations.find(({ name }) => name === '腹五针')?.entries).toEqual([
      { pointId: 'CV12' }, { pointId: 'CV4' }, { pointId: 'ST25', side: 'L' }, { pointId: 'ST25', side: 'R' }, { pointId: 'CV6' },
    ])
    expect(atlas.points.find(({ id }) => id === 'CV8')?.needling).toMatchObject({ method: '不针刺', depthCun: null })
  })
})

import type { Position } from '../../src/features/atlas/data'

export interface LandmarkPair {
  source: Position
  target: Position
}

function solve(matrix: number[][]) {
  const size = matrix.length
  for (let col = 0; col < size; col++) {
    let pivot = col
    for (let row = col + 1; row < size; row++) {
      if (Math.abs(matrix[row][col]) > Math.abs(matrix[pivot][col])) pivot = row
    }
    if (Math.abs(matrix[pivot][col]) < 1e-10) throw new Error('体表配准的骨度标志点重复或共面')
    const pivotRow = matrix[pivot]
    matrix[pivot] = matrix[col]
    matrix[col] = pivotRow
    const value = matrix[col][col]
    for (let i = col; i < size + 3; i++) matrix[col][i] /= value
    for (let row = 0; row < size; row++) {
      if (row === col) continue
      const factor = matrix[row][col]
      for (let i = col; i < size + 3; i++) matrix[row][i] -= factor * matrix[col][i]
    }
  }
  return matrix.map((row) => row.slice(size) as Position)
}

// The 3D thin-plate spline interpolates corresponding surface landmarks plus an affine term.
export function fitLandmarks(pairs: LandmarkPair[], smoothing = 0) {
  const samples = pairs.map(({ source }) => source.map((value) => value / 1000) as Position)
  const count = samples.length
  const basis = ([x, y, z]: Position) => [1, x, y, z]
  const radial = (a: Position, b: Position) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
  const matrix = samples.map((sample, index) => [
    ...samples.map((other, col) => index === col ? -smoothing : radial(sample, other)),
    ...basis(sample), ...pairs[index].target,
  ])
  for (let col = 0; col < 4; col++) {
    matrix.push([...samples.map((sample) => basis(sample)[col]), 0, 0, 0, 0, 0, 0, 0])
  }
  const weights = solve(matrix)
  const [constant, wx, wy, wz] = weights.slice(count)
  return (point: Position): Position => {
    const x = point[0] / 1000
    const y = point[1] / 1000
    const z = point[2] / 1000
    const mapped: Position = [
      constant[0] + x * wx[0] + y * wy[0] + z * wz[0],
      constant[1] + x * wx[1] + y * wy[1] + z * wz[1],
      constant[2] + x * wx[2] + y * wy[2] + z * wz[2],
    ]
    for (let i = 0; i < count; i++) {
      const [sx, sy, sz] = samples[i]
      const dx = x - sx
      const dy = y - sy
      const dz = z - sz
      const r = Math.sqrt(dx * dx + dy * dy + dz * dz)
      mapped[0] += weights[i][0] * r
      mapped[1] += weights[i][1] * r
      mapped[2] += weights[i][2] * r
    }
    return mapped
  }
}

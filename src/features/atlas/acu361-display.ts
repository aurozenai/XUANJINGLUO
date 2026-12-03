// The Acu361 display garment covers this part of the source skin in millimetres.
export function isCoveredByGarment(x: number, y: number, z: number) {
  return Math.abs(x) < 35 && y > 720 && y < 840 && z > -3 && z < 115
}

import type { Body, Layer } from './data'

export const modelCacheName = 'atlas-models'

export function modelAsset(body: Body, layer: Layer | 'garment') {
  const name = body === 'male' ? layer : `${body}-${layer}`
  return `models/${name}.glb`
}

export const offlineModelAssets = (['male', 'female', 'neutral'] as const).flatMap((body) =>
  (['skin', 'muscle', 'bone', 'garment'] as const)
    .filter((layer) => layer !== 'garment' || body !== 'female')
    .map((layer) => modelAsset(body, layer)),
)

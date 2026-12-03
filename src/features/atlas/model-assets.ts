import type { Body, Layer } from './data'

export const modelCacheName = 'atlas-models'
const defaultBodies = ['male', 'female'] as const
const allBodies = [...defaultBodies, 'neutral'] as const
export const modelBodies: readonly Body[] = import.meta.env?.VITE_ENABLE_NEUTRAL_MODEL === 'true' ? allBodies : defaultBodies

export function modelAsset(body: Body, layer: Layer | 'garment') {
  const name = layer === 'garment' && body !== 'neutral' ? `${body}-boxer-shorts`
    : body === 'male' ? layer : `${body}-${layer}`
  return `models/${name}.glb`
}

const displayLayers = ['skin', 'muscle', 'bone', 'garment'] as const

function bodyAssets(body: Body) {
  return displayLayers.map((layer) => modelAsset(body, layer))
}

export const modelCacheCapacity = allBodies.flatMap(bodyAssets).length
export const offlineModelAssets = modelBodies.flatMap(bodyAssets)

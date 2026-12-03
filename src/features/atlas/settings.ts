import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { defaultSideRule } from '../plans/side-rule'
import type { SideRule } from '../plans/side-rule'
import type { Layer } from './data'

function preferredDark() {
  return typeof window !== 'undefined' && (window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false)
}

const defaultLayers = { skin: true, muscle: false, bone: false }

interface Settings {
  dark: boolean
  sideRule: SideRule
  setSideRule: (sideRule: SideRule) => void
  layers: Record<Layer, boolean>
  resetPreferences: () => void
  toggleTheme: () => void
  toggleLayer: (layer: Layer) => void
}

export const useSettings = create<Settings>()(persist(
  (set) => ({
    dark: preferredDark(),
    sideRule: defaultSideRule,
    setSideRule: (sideRule) => set({ sideRule }),
    layers: defaultLayers,
    resetPreferences: () => set({ dark: preferredDark(), sideRule: defaultSideRule, layers: defaultLayers }),
    toggleTheme: () => set((settings) => ({ dark: !settings.dark })),
    toggleLayer: (layer) => set((settings) => ({
      layers: { ...settings.layers, [layer]: !settings.layers[layer] },
    })),
  }),
  { name: 'xuanjingluo-settings', partialize: ({ dark, sideRule }) => ({ dark, sideRule }) },
))

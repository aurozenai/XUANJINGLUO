import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { defaultSideRule } from '../plans/side-rule'
import type { SideRule } from '../plans/side-rule'
import { defaultNeedle, isValidNeedleSpec } from '../simulation/simulation'
import type { NeedleDefaults } from '../simulation/simulation'
import type { Layer } from './data'

function preferredDark() {
  return typeof window !== 'undefined' && (window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false)
}

const defaultLayers = { skin: true, muscle: false, bone: false }

interface Settings {
  dark: boolean
  sideRule: SideRule
  setSideRule: (sideRule: SideRule) => void
  needleDefaults: NeedleDefaults
  setNeedleDefaults: (needleDefaults: NeedleDefaults) => void
  layers: Record<Layer, boolean>
  showClothing: boolean
  resetPreferences: () => void
  toggleTheme: () => void
  toggleLayer: (layer: Layer) => void
  setClothing: (showClothing: boolean) => void
}

export const useSettings = create<Settings>()(persist(
  (set) => ({
    dark: preferredDark(),
    sideRule: defaultSideRule,
    setSideRule: (sideRule) => set({ sideRule }),
    needleDefaults: { needle: defaultNeedle },
    setNeedleDefaults: (needleDefaults) => set({ needleDefaults }),
    layers: defaultLayers,
    showClothing: true,
    resetPreferences: () => set({
      dark: preferredDark(), sideRule: defaultSideRule, needleDefaults: { needle: defaultNeedle }, layers: defaultLayers, showClothing: true,
    }),
    toggleTheme: () => set((settings) => ({ dark: !settings.dark })),
    toggleLayer: (layer) => set((settings) => ({
      layers: { ...settings.layers, [layer]: !settings.layers[layer] },
    })),
    setClothing: (showClothing) => set({ showClothing }),
  }),
  {
    name: 'xuanjingluo-settings',
    partialize: ({ dark, sideRule, needleDefaults, showClothing }) => ({ dark, sideRule, needleDefaults, showClothing }),
    merge: (persisted, current) => {
      const saved = persisted as Partial<Pick<Settings, 'dark' | 'sideRule' | 'needleDefaults' | 'showClothing'>> | undefined
      const defaults = saved?.needleDefaults
      const retention = defaults?.retentionMs
      const valid = isValidNeedleSpec(defaults?.needle) && (retention === undefined || (Number.isSafeInteger(retention) && retention > 0))
      return {
        ...current, ...saved, needleDefaults: valid && defaults ? defaults : current.needleDefaults,
        showClothing: typeof saved?.showClothing === 'boolean' ? saved.showClothing : current.showClothing,
      }
    },
  },
))

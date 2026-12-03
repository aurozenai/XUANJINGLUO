import {
  defaultNeedle, isValidNeedleSpec, methods, needleDiameters, needleLengths, parseMinutes,
} from '../simulation/simulation'
import type { Method, NeedleSpec } from '../simulation/simulation'

export interface NeedleFieldsValue {
  diameterMm: NeedleSpec['diameterMm']
  lengthMm: NeedleSpec['lengthMm']
  method: Method
  angle: string
  azimuth: string
  depth: string
  minutes: string
}

export function toNeedleFields(needle?: NeedleSpec, retentionMs?: number): NeedleFieldsValue {
  return {
    diameterMm: needle?.diameterMm ?? defaultNeedle.diameterMm, lengthMm: needle?.lengthMm ?? defaultNeedle.lengthMm,
    method: needle?.method ?? defaultNeedle.method, angle: String(needle?.angle ?? defaultNeedle.angle),
    azimuth: String(needle?.azimuth ?? defaultNeedle.azimuth),
    depth: needle ? String(needle.depthMm) : '', minutes: retentionMs ? String(retentionMs / 60_000) : '',
  }
}

export function fromNeedleFields(value: NeedleFieldsValue) {
  const { diameterMm, lengthMm, method } = value
  const needle = { diameterMm, lengthMm, method, angle: Number(value.angle), azimuth: Number(value.azimuth), depthMm: Number(value.depth) }
  const retentionMs = parseMinutes(value.minutes)
  const valid = value.angle !== '' && value.azimuth !== '' && isValidNeedleSpec(needle)
  return { needle: valid ? needle : undefined, retentionMs: retentionMs ?? undefined, validDuration: !Number.isNaN(retentionMs) }
}

export function NeedleFields({ value, onChange }: { value: NeedleFieldsValue; onChange: (value: NeedleFieldsValue) => void }) {
  return <>
    <div className="plan-fields">
      <label>针径<select value={value.diameterMm} onChange={(e) => onChange({ ...value, diameterMm: Number(e.target.value) as NeedleSpec['diameterMm'] })}>
        {needleDiameters.map((item) => <option key={item} value={item}>{item.toFixed(2)} mm</option>)}
      </select></label>
      <label>针长<select value={value.lengthMm} onChange={(e) => onChange({ ...value, lengthMm: Number(e.target.value) as NeedleSpec['lengthMm'] })}>
        {needleLengths.map((mm) => <option key={mm} value={mm}>{mm} mm</option>)}
      </select></label>
      <label>刺法预设<select value={value.method} onChange={(e) => {
        const method = e.target.value as Method
        onChange({ ...value, method, angle: String(methods[method].angle) })
      }}>
        {Object.entries(methods).map(([method, { name }]) => <option key={method} value={method}>{name}</option>)}
      </select></label>
      <label>与皮面夹角（°）<input type="number" value={value.angle} onChange={(e) => onChange({ ...value, angle: e.target.value })} /></label>
      <label>切面转向（°）<input type="number" value={value.azimuth} onChange={(e) => onChange({ ...value, azimuth: e.target.value })} /></label>
      <label>沿针进深（mm）<input type="number" step="any" value={value.depth} onChange={(e) => onChange({ ...value, depth: e.target.value })} /></label>
      <label>留针（分钟）<input type="number" step="any" placeholder="可选" value={value.minutes} onChange={(e) => onChange({ ...value, minutes: e.target.value })} /></label>
    </div>
    <p className="plan-note">进深沿针轴度量，用于 3D 模拟。</p>
  </>
}

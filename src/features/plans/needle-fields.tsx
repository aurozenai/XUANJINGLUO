import {
  isValidNeedleSpec, methods, needleDiameters, needleLengths, parseMinutes, visualMmPerCun,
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
    diameterMm: needle?.diameterMm ?? 0.25, lengthMm: needle?.lengthMm ?? 25,
    method: needle?.method ?? 'straight', angle: String(needle?.angle ?? 90), azimuth: String(needle?.azimuth ?? 0),
    depth: needle ? String(needle.depthCun) : '', minutes: retentionMs ? String(retentionMs / 60_000) : '',
  }
}

export function fromNeedleFields(value: NeedleFieldsValue) {
  const { diameterMm, lengthMm, method } = value
  const needle = { diameterMm, lengthMm, method, angle: Number(value.angle), azimuth: Number(value.azimuth), depthCun: Number(value.depth) }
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
        {needleLengths.map(({ mm, cun }) => <option key={mm} value={mm}>{mm} mm · {cun} 寸</option>)}
      </select></label>
      <label>刺法预设<select value={value.method} onChange={(e) => {
        const method = e.target.value as Method
        onChange({ ...value, method, angle: String(methods[method].angle) })
      }}>
        {Object.entries(methods).map(([method, { name }]) => <option key={method} value={method}>{name}</option>)}
      </select></label>
      <label>与皮面夹角（°）<input type="number" value={value.angle} onChange={(e) => onChange({ ...value, angle: e.target.value })} /></label>
      <label>切面转向（°）<input type="number" value={value.azimuth} onChange={(e) => onChange({ ...value, azimuth: e.target.value })} /></label>
      <label>沿针深度（模型寸）<input type="number" step="any" value={value.depth} onChange={(e) => onChange({ ...value, depth: e.target.value })} /></label>
      <label>留针（分钟）<input type="number" step="any" placeholder="可选" value={value.minutes} onChange={(e) => onChange({ ...value, minutes: e.target.value })} /></label>
    </div>
    <p className="plan-note">绘图按 1 模型寸 = {visualMmPerCun} mm。针长、深度和方向用于模拟，穴位参考待复核。</p>
  </>
}

import { useEffect, useRef, useState } from 'react'
import type { Dispatch, FormEvent } from 'react'
import { AlertTriangle, Crosshair, Timer } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { bodyLabels, sides } from '../atlas/data'
import type { Acupoint, Body, Side } from '../atlas/data'
import {
  formatCountdown, isValidNeedleSpec, manipulations, methods, needleDiameters, needleLengths, parseMinutes, pointWarnings,
  remainingSeconds, visualMmPerCun,
} from './simulation'
import type {
  Manipulation, Method, NeedleSpec, NeedleTarget, SimulatedNeedle, SimulationAction, SimulationState,
} from './simulation'

function useClock(state: SimulationState) {
  const [now, setNow] = useState(Date.now)
  const latest = state.needles.reduce((deadline, needle) => needle.withdrawnAt === null
    ? Math.max(deadline, needle.deadline ?? 0) : deadline, state.globalDeadline ?? 0)
  useEffect(() => {
    if (!latest) return
    const tick = () => {
      const time = Date.now()
      setNow(time)
      if (time >= latest) window.clearInterval(id)
    }
    const id = window.setInterval(tick, 250)
    tick()
    document.addEventListener('visibilitychange', tick)
    return () => {
      window.clearInterval(id)
      document.removeEventListener('visibilitychange', tick)
    }
  }, [latest])
  return now
}

function timerText(deadline: number | null, now: number) {
  if (deadline === null) return '未计时'
  const seconds = remainingSeconds(deadline, now)
  return seconds ? formatCountdown(seconds) : '已到时'
}

export function SimulationSummary({ state, onOpen }: { state: SimulationState; onOpen: () => void }) {
  const now = useClock(state)
  const active = state.needles.filter(({ withdrawnAt }) => withdrawnAt === null)
  const elapsed = active.filter(({ deadline }) => deadline !== null && deadline <= now)
  const globalElapsed = state.globalDeadline !== null && state.globalDeadline <= now
  const reminders = [globalElapsed && '全局留针已到时', ...elapsed.map((needle) =>
    `${needle.name} · ${bodyLabels[needle.body]} · ${sides[needle.side]}留针已到时`)].filter(Boolean)
  return <div className="simulation-summary" hidden={!active.length && !reminders.length && state.globalDeadline === null}>
    <div className="simulation-summary-row">
      <Button className="simulation-count" onClick={onOpen}><Timer size={15} aria-hidden="true" />模拟留针 {active.length} 枚</Button>
      {state.globalDeadline !== null && !globalElapsed && <span className="simulation-global" role="timer">全局 {timerText(state.globalDeadline, now)}</span>}
    </div>
    <span className="timer-reminders" role="status">{reminders.join('。')}</span>
  </div>
}

interface PanelProps {
  point: Acupoint
  body: Body
  side: Side
  target: NeedleTarget | null
  ready: boolean
  state: SimulationState
  dispatch: Dispatch<SimulationAction>
  onSide: (side: Side) => void
  onPlace: (target: NeedleTarget) => void
  onLocate: (target: NeedleTarget) => void
}

export function SimulationPanel({ point, body, side, target, ready, state, dispatch, onSide, onPlace, onLocate }: PanelProps) {
  const needleSequence = useRef(0)
  const [diameterMm, setDiameter] = useState<NeedleSpec['diameterMm']>(0.25)
  const [lengthMm, setLength] = useState<NeedleSpec['lengthMm']>(25)
  const [method, setMethod] = useState<Method>('straight')
  const [angle, setAngle] = useState('90')
  const [azimuth, setAzimuth] = useState('0')
  const [depth, setDepth] = useState('')
  const [needleMinutes, setNeedleMinutes] = useState('')
  const [globalMinutes, setGlobalMinutes] = useState('')
  const now = useClock(state)
  const pointSides: Side[] = point.sideType === 'midline' ? ['M'] : ['L', 'R']
  const depthCun = Number(depth)
  const durationMs = parseMinutes(needleMinutes)
  const globalDurationMs = parseMinutes(globalMinutes)
  const beyondLength = depthCun * visualMmPerCun > lengthMm
  const warnings = pointWarnings(point, depthCun)
  const occupied = state.needles.some((needle) => needle.body === body && needle.pointId === point.id && needle.side === side)
  const spec: NeedleSpec = { diameterMm, lengthMm, method, depthCun, angle: angle === '' ? NaN : Number(angle), azimuth: azimuth === '' ? NaN : Number(azimuth) }
  const canPlace = ready && target && !occupied && isValidNeedleSpec(spec) && !Number.isNaN(durationMs)
  const hasActive = state.needles.some(({ withdrawnAt }) => withdrawnAt === null)

  function place(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!canPlace || !target) return
    dispatch({
      type: 'place', id: String(++needleSequence.current), time: Date.now(), durationMs,
      input: { ...target, ...spec },
    })
    onPlace(target)
  }

  return (
    <div className="simulation-panel">
      <form className="simulation-settings" onSubmit={place}>
        <div className="simulation-target">
          <div><h3>{point.name}</h3><span>{point.code} · {bodyLabels[body]}人体</span></div>
          <div className="point-sides" role="group" aria-label="模拟穴位体侧">
            {pointSides.map((item) => <Button key={item} aria-pressed={item === side} onClick={() => onSide(item)}>{sides[item]}</Button>)}
          </div>
        </div>
        <div className="simulation-fields">
          <label>针径<select value={diameterMm} onChange={(e) => setDiameter(Number(e.target.value) as NeedleSpec['diameterMm'])}>
            {needleDiameters.map((value) => <option key={value} value={value}>{value.toFixed(2)} mm</option>)}
          </select></label>
          <label>针长<select value={lengthMm} onChange={(e) => setLength(Number(e.target.value) as NeedleSpec['lengthMm'])}>
            {needleLengths.map(({ mm, cun }) => <option key={mm} value={mm}>{mm} mm · {cun} 寸</option>)}
          </select></label>
          <label>刺法预设<select value={method} onChange={(e) => {
            const next = e.target.value as Method
            setMethod(next)
            setAngle(String(methods[next].angle))
          }}>
            {Object.entries(methods).map(([value, { name }]) => <option key={value} value={value}>{name}</option>)}
          </select></label>
          <label>与皮面夹角（°）<input type="number" min="0" max="90" step="any" value={angle} onChange={(e) => setAngle(e.target.value)} /></label>
          <label>切面转向（°）<input type="number" min="0" max="360" step="any" value={azimuth} onChange={(e) => setAzimuth(e.target.value)} /></label>
          <label>沿针深度（模型寸）<input type="number" min="0" step="any" value={depth} placeholder="输入深度"
            aria-describedby="simulation-scale" onChange={(e) => setDepth(e.target.value)} /></label>
          <label>单针留针（分钟）<input type="number" min="0" step="any" placeholder="可选"
            value={needleMinutes} onChange={(e) => setNeedleMinutes(e.target.value)} /></label>
        </div>
        <p id="simulation-scale" className="simulation-help">转向 0° 优先沿皮面朝头侧。绘图按 1 模型寸 = {visualMmPerCun} mm，仅用于模拟。针刺资料待复核。</p>
        {(warnings.length > 0 || beyondLength) && <div className="caution" aria-live="polite">
          <AlertTriangle size={15} aria-hidden="true" />
          <div><strong>模拟提示</strong><ul>
            {beyondLength && <li>模拟深度超过当前针长。</li>}
            {warnings.map((warning, index) => <li key={`${index}-${warning}`}>{warning}</li>)}
          </ul></div>
        </div>}
        {ready && !target && <p className="simulation-help">缺少此穴的皮面方向数据。可运行 npm run data:build 后刷新。</p>}
        {occupied && <p className="simulation-help">当前体侧已有模拟针。</p>}
        <Button className="simulation-primary" type="submit" disabled={!canPlace}>模拟进针</Button>
      </form>

      <section className="simulation-section" aria-label="全局留针计时">
        <div className="simulation-section-title">
          <h3><Timer size={15} aria-hidden="true" />全局计时</h3>
          <strong className="simulation-time" data-due={state.globalDeadline !== null && state.globalDeadline <= now}>
            {timerText(state.globalDeadline, now)}
          </strong>
        </div>
        <form className="global-timer-form" onSubmit={(event) => {
          event.preventDefault()
          if (globalDurationMs !== null && Number.isFinite(globalDurationMs)) {
            dispatch({ type: 'global', deadline: Date.now() + globalDurationMs })
          }
        }}>
          <input type="number" min="0" step="any" aria-label="全局留针（分钟）" placeholder="分钟"
            value={globalMinutes} onChange={(e) => setGlobalMinutes(e.target.value)} />
          <Button type="submit" disabled={!globalDurationMs}>{state.globalDeadline === null ? '开始' : '重计'}</Button>
          {state.globalDeadline !== null && <Button onClick={() => dispatch({ type: 'global', deadline: null })}>停止</Button>}
        </form>
      </section>

      <section id="simulation-needle-list" className="simulation-section" aria-label="模拟针列表">
        <div className="simulation-section-title">
          <h3>模拟针</h3>
          <Button disabled={!hasActive} onClick={() => dispatch({ type: 'withdraw', time: Date.now() })}>全部起针</Button>
        </div>
        {state.needles.length === 0 && <p className="simulation-help">暂无留针</p>}
        <ul className="simulation-needles">
          {state.needles.map((needle) => {
            const removing = needle.withdrawnAt !== null
            const label = `${needle.name} · ${bodyLabels[needle.body]} · ${sides[needle.side]}`
            return <li key={needle.id} aria-label={label}>
              <div className="simulation-needle-title">
                <strong>{needle.name}</strong>
                <span className="simulation-time" data-due={!removing && needle.deadline !== null && needle.deadline <= now}>
                  {removing ? '起针中' : timerText(needle.deadline, now)}
                </span>
              </div>
              <p>{bodyLabels[needle.body]} · {sides[needle.side]} · {methods[needle.method].name} · {needle.depthCun} 模型寸</p>
              <div className="simulation-needle-actions">
                <select aria-label={`施行手法 · ${label}`} value="" disabled={removing} onChange={(event) => dispatch({
                  type: 'manipulate', id: needle.id, motion: event.target.value as Manipulation, time: Date.now(),
                })}>
                  <option value="" disabled>{needle.motion ? manipulations[needle.motion.type] : '施行手法'}</option>
                  {Object.entries(manipulations).map(([value, name]) => <option key={value} value={value}>{name}</option>)}
                </select>
                <Button disabled={removing} onClick={() => onLocate(needle)} aria-label={`定位模拟针 · ${label}`}><Crosshair size={15} aria-hidden="true" /></Button>
                <Button disabled={removing} onClick={() => dispatch({ type: 'withdraw', id: needle.id, time: Date.now() })}>起针</Button>
              </div>
            </li>
          })}
        </ul>
      </section>
    </div>
  )
}

import { useEffect, useState } from 'react'
import { ListOrdered, SlidersHorizontal } from 'lucide-react'
import { AppDialog } from '@/components/ui/app-dialog'
import { Button } from '@/components/ui/button'
import { NeedleFields, fromNeedleFields, toNeedleFields } from '../plans/needle-fields'
import type { Plan } from '../plans/plan-data'
import { patientLabels, periodAt, periodLabels } from '../plans/side-rule'
import type { PatientSex, Period } from '../plans/side-rule'
import type { NeedleDefaults } from '../simulation/simulation'
import { sides } from './data'
import type { Side } from './data'

function systemPeriod(time: Date, cutoff: string) {
  const period = periodAt(time, cutoff)
  return { period, key: [cutoff, time.getFullYear(), time.getMonth(), time.getDate(), period].join(':') }
}

export function usePatientPeriod(cutoff: string) {
  const [clock, setClock] = useState(() => ({ ...systemPeriod(new Date(), cutoff), manual: null as Period | null }))
  useEffect(() => {
    function update() {
      const current = systemPeriod(new Date(), cutoff)
      setClock((previous) => previous.key === current.key ? previous : { ...current, manual: null })
    }
    update()
    const timer = window.setInterval(update, 1000)
    window.addEventListener('focus', update)
    document.addEventListener('visibilitychange', update)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('focus', update)
      document.removeEventListener('visibilitychange', update)
    }
  }, [cutoff])

  return {
    period: clock.manual ?? clock.period,
    selectPeriod: (period: Period) => {
      const current = systemPeriod(new Date(), cutoff)
      setClock({ ...current, manual: current.period === period ? null : period })
    },
    periodNow: (time: Date) => {
      const current = systemPeriod(time, cutoff)
      return current.key === clock.key ? clock.manual ?? current.period : current.period
    },
  }
}

export function PatientBar({ patient, sex, period, locked, onPatient, onSex, onPeriod, onSettings }: {
  patient: string
  sex: PatientSex | ''
  period: Period
  locked: boolean
  onPatient: (patient: string) => void
  onSex: (sex: PatientSex | '') => void
  onPeriod: (period: Period) => void
  onSettings: () => void
}) {
  return <section className="patient-bar" aria-label="当前患者">
    <h2>当前患者</h2>
    <label>患者代号<input autoComplete="off" disabled={locked} value={patient} placeholder="选填"
      onChange={(event) => onPatient(event.target.value)} /></label>
    <label>患者性别<select disabled={locked} value={sex} onChange={(event) => onSex(event.target.value as PatientSex | '')}>
      <option value="">请选择</option>
      <option value="male">{patientLabels.male}</option>
      <option value="female">{patientLabels.female}</option>
    </select></label>
    <div className="patient-period" role="group" aria-label="执行时段">
      <span>执行时段</span>
      <div>
        <Button aria-pressed={period === 'am'} onClick={() => onPeriod('am')}>{periodLabels.am}</Button>
        <Button aria-pressed={period === 'pm'} onClick={() => onPeriod('pm')}>{periodLabels.pm}</Button>
      </div>
    </div>
    <Button className="needle-defaults-button" onClick={onSettings}>
      <SlidersHorizontal size={15} aria-hidden="true" />默认针具参数
    </Button>
  </section>
}

export function PlanPicker({ plans, selected, steps, blocked, hasNeedles, onSelect, onImport, onStart, onNeedles }: {
  plans: { plans: Plan[]; error: string } | undefined
  selected: Plan | undefined
  steps: { name: string; side: Side | null }[]
  blocked: string
  hasNeedles: boolean
  onSelect: (id: string) => void
  onImport: () => void
  onStart: (singleStep: boolean) => void
  onNeedles: () => void
}) {
  return <aside className="plan-picker library-rail" aria-label="下针方子">
    <div className="picker-heading">
      <h2 className="panel-heading"><ListOrdered size={17} aria-hidden="true" />下针方子</h2>
      <Button className="quiet-button" onClick={onImport}>导入方子</Button>
    </div>
    {!plans ? <p className="picker-empty" role="status">正在读取方子…</p> : plans.error
      ? <p className="picker-empty plan-error" role="alert">{plans.error}</p>
      : plans.plans.length === 0
        ? <p className="picker-empty">暂无方子，请导入后开始。</p>
        : <div className="picker-select"><label>选择方子<select value={selected?.id ?? ''} onChange={(event) => onSelect(event.target.value)}>
          <option value="">请选择</option>
          {plans.plans.map((plan) => <option key={plan.id} value={plan.id}>{plan.name}</option>)}
        </select></label></div>}
    {selected && <section className="picker-preview" aria-label="方子预览">
      <div className="picker-summary"><h3>{selected.name}</h3><span>{steps.length ? `${steps.length} 针` : `${selected.entries.length} 项`}</span></div>
      <div className="picker-actions">
        <Button className="plan-primary" disabled={Boolean(blocked)} onClick={() => onStart(false)}>开始下针</Button>
        <Button disabled={Boolean(blocked)} onClick={() => onStart(true)}>单步进针</Button>
      </div>
      {blocked && <p className="plan-note">{blocked}</p>}
      {hasNeedles && <Button className="quiet-button" onClick={onNeedles}>查看留针与起针</Button>}
      {steps.length > 0 && <ol className="picker-steps" aria-label="取穴顺序">
        {steps.map((step, index) => <li key={index}><span>{step.name}</span><small>{step.side ? sides[step.side] : '待确认侧别'}</small></li>)}
      </ol>}
    </section>}
  </aside>
}

export function NeedleDefaultsDialog({ defaults, onSave, onClose }: {
  defaults: NeedleDefaults
  onSave: (defaults: NeedleDefaults) => void
  onClose: () => void
}) {
  const [fields, setFields] = useState(() => toNeedleFields(defaults.needle, defaults.retentionMs))
  const { needle, retentionMs, validDuration } = fromNeedleFields(fields)
  return <AppDialog title="默认针具参数" icon={<SlidersHorizontal size={19} aria-hidden="true" />}
    closeLabel="关闭默认针具参数" onClose={onClose}>
    <form className="needle-defaults-form" onSubmit={(event) => {
      event.preventDefault()
      if (needle && validDuration) onSave({ needle, retentionMs })
    }}>
      <NeedleFields value={fields} onChange={setFields} />
      {(!needle || !validDuration) && <p className="plan-error" role="status">请输入有效的针具参数，进深须大于 0 且不超过针长。</p>}
      <Button className="plan-primary" type="submit" disabled={!needle || !validDuration}>保存默认参数</Button>
    </form>
  </AppDialog>
}

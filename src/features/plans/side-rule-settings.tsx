import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { sides } from '../atlas/data'
import type { PlanCatalog } from './plan-data'
import { defaultSideRule, patientLabels, periodLabels } from './side-rule'
import type { PatientSex, Period, SideRule } from './side-rule'

export function SideRuleSettings({ rule, catalog, onSave }: { rule: SideRule; catalog: PlanCatalog; onSave: (rule: SideRule) => void }) {
  const [value, setValue] = useState(rule)
  const [text, setText] = useState(() => rule.singles.map(catalog.name).join('、'))
  const [error, setError] = useState('')
  const terms = text.split(/[、,，;；\s]+/).filter(Boolean)
  const matches = terms.map((term) => catalog.matches(term))
  const singles = [...new Set(matches.flat().filter((id) => catalog.points.get(id)?.sideType === 'bilateral'))]
  return <form className="rule-form" onSubmit={(e) => {
    e.preventDefault()
    const bad = terms.find((_, i) => matches[i].length !== 1 || catalog.points.get(matches[i][0])?.sideType !== 'bilateral')
    if (bad) { setError(`${bad} 无法唯一对应一个双侧穴位。`); return }
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(value.cutoff)) { setError('请设置有效的上下午分界时间。'); return }
    onSave({ ...value, singles, lead: value.lead && singles.includes(value.lead) ? value.lead : null })
  }}>
    <div className="plan-fields">
      <label>默认单侧穴<input value={text} onChange={(e) => setText(e.target.value)} placeholder="穴名或编号，用顿号分隔" /></label>
      <label>主导穴<select value={value.lead && singles.includes(value.lead) ? value.lead : ''} onChange={(e) => setValue({ ...value, lead: e.target.value || null })}>
        <option value="">无</option>
        {singles.map((id) => <option key={id} value={id}>{catalog.name(id)}</option>)}
      </select></label>
      <label>上下午分界<input type="time" value={value.cutoff} onChange={(e) => setValue({ ...value, cutoff: e.target.value })} /></label>
    </div>
    <div className="plan-fields">
      {(Object.keys(patientLabels) as PatientSex[]).flatMap((sex) =>
        (Object.keys(periodLabels) as Period[]).map((period) => <label key={`${sex}-${period}`}>{patientLabels[sex]} · {periodLabels[period]}
          <select value={value.sides[sex][period]} onChange={(e) => setValue({
            ...value, sides: { ...value.sides, [sex]: { ...value.sides[sex], [period]: e.target.value as 'L' | 'R' } },
          })}>
            <option value="L">{sides.L}</option><option value="R">{sides.R}</option>
          </select></label>))}
    </div>
    {error && <p className="plan-error" role="alert">{error}</p>}
    <div className="plan-row-actions">
      <Button className="plan-primary" type="submit">保存规则</Button>
      <Button onClick={() => {
        setValue(defaultSideRule)
        setText(defaultSideRule.singles.map(catalog.name).join('、'))
        setError('')
      }}>恢复默认值</Button>
    </div>
  </form>
}

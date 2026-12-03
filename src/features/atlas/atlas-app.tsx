import { lazy, Suspense, useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react'
import {
  AlertTriangle, ArrowDownLeft, ArrowLeft, ArrowRight, ArrowUpRight, ChevronDown, ClipboardList, Crosshair, Eye, FileText,
  Focus, Layers3, Minus, Moon, Orbit, Plus, Search, ShieldCheck, Sun, X,
} from 'lucide-react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Button } from '@/components/ui/button'
import { NeedleManagement, SimulationSummary, SingleNeedleForm } from '../simulation/simulation-panel'
import { initialSimulation, simulationReducer, withdrawalMs } from '../simulation/simulation'
import { PlanExecution } from '../plans/plan-execution'
import { PlanLibrary } from '../plans/plan-library'
import type { PlanLibraryEntry } from '../plans/plan-library'
import { createCatalog, millimeterPlan, validEntry } from '../plans/plan-data'
import { localId, planDb } from '../plans/plan-storage'
import { resolvePlan } from '../plans/side-rule'
import type { PatientSex, PlanStep } from '../plans/side-rule'
import type { PlanRun } from '../plans/plan-run'
import { dataGeneration, persistRun, persistWithdrawals } from '../records/records-storage'
import { TreatmentLibrary } from '../records/treatment-library'
import { OfflineControls } from '../pwa/offline-controls'
import type { NeedleSpec, NeedleTarget, SimulationAction } from '../simulation/simulation'
import { assetUrl, bodyLabels, dangerLabels, normalizePointTerm, searchPoints, sides } from './data'
import type { Acupoint, Atlas, Body, Meridian, PointKind, Side } from './data'
import type { CameraAction, Marker, Orientation, View } from './body-scene'
import { modelBodies } from './model-assets'
import { useBodyLayout } from './use-body-layout'
import { useSettings } from './settings'
import { NeedleDefaultsDialog, PatientBar, PlanPicker, usePatientPeriod } from './workspace-controls'
import type { ReactNode } from 'react'

const BodyScene = lazy(() => import('./body-scene'))
const defaultView: CameraAction = { view: 'front' }
const layerLabels = { skin: '皮肤', muscle: '肌肉', bone: '骨骼' } as const
const viewLabels: Record<View, string> = { front: '正面', back: '背面', left: '左侧', right: '右侧' }
const pointTypes: Record<PointKind, string> = { meridian: '经穴', extra: '经外奇穴', custom: '自定义穴' }

function ChannelList({ title, items, active, onToggle }: {
  title: string
  items: Meridian[]
  active: Set<string>
  onToggle: (id: string) => void
}) {
  return (
    <section className="channel-group" aria-label={title}>
      <h3>{title} <span>{items.length}</span></h3>
      <ul>
        {items.map((meridian) => (
          <li key={meridian.id}>
            <button type="button" className="channel-row" aria-pressed={active.has(meridian.id)} onClick={() => onToggle(meridian.id)}>
              <i style={{ background: meridian.color }} />
              <span>{meridian.name}</span>
              {meridian.schematic && <span className="schematic-label">示意</span>}
              {active.has(meridian.id) && <Eye size={14} className="channel-eye" aria-hidden="true" />}
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}

function Heading({ onPlans, onRecords, ready }: { onPlans: () => void; onRecords: () => void; ready: boolean }) {
  const dark = useSettings((settings) => settings.dark)
  const toggleTheme = useSettings((settings) => settings.toggleTheme)
  return (
    <header className="shell-header">
      <div className="brand">
        <img src={assetUrl('favicon.svg')} alt="" width="38" height="38" />
        <div><h1>玄经络</h1><p>3D 模拟针灸</p></div>
      </div>
      <div className="header-controls">
        <Button className="plan-header-button" disabled={!ready} onClick={onPlans}><FileText size={15} aria-hidden="true" />方案库</Button>
        <Button className="plan-header-button" onClick={onRecords}><ClipboardList size={15} aria-hidden="true" />治疗记录</Button>
        <Button className="icon-button" aria-label={dark ? '切换到浅色主题' : '切换到深色主题'} onClick={toggleTheme} title={dark ? '浅色主题' : '深色主题'}>
          {dark ? <Sun size={17} /> : <Moon size={17} />}
        </Button>
      </div>
    </header>
  )
}

function SafetyNotice({ open, onOpen, onClose }: { open: boolean; onOpen: () => void; onClose: () => void }) {
  return (
    <footer className="safety-footer">
      <ShieldCheck size={16} aria-hidden="true" />
      <span>本工具只作为临床辅助参考。{modelBodies.includes('neutral') ? '女性和中性' : '女性'}模型穴位为近似位置，穴位坐标仍需专业人员复核。</span>
      <div className="safety-links">
        <OfflineControls open={open} onOpen={onOpen} onClose={onClose} />
        <a href={assetUrl('attributions.html')}>数据与许可 <ArrowUpRight size={12} aria-hidden="true" /></a>
      </div>
    </footer>
  )
}

function Physiology({ point, side, meridian, approximate, canFocus, onSide, onFocus, children }: {
  point: Acupoint
  side: Side
  meridian: Meridian | undefined
  approximate: boolean
  canFocus: boolean
  onSide: (side: Side) => void
  onFocus: () => void
  children: ReactNode
}) {
  const needling = point.needling
  const depth = needling?.depthCun
  const pointSides: Side[] = point.sideType === 'midline' ? ['M'] : ['L', 'R']
  const depthText = depth && (depth[0] === depth[1] ? `${depth[0]} 寸` : `${depth[0]}–${depth[1]} 寸`)
  return (
    <article className="point-detail">
      <div className="detail-identity">
        <div className="point-class">
          <span>{point.kind === 'custom' ? pointTypes[point.kind] : point.code}</span>
          <span className="review">{point.accuracy}</span>
          {approximate && <span className="model-accuracy">近似位置</span>}
        </div>
        <h3>{point.name}</h3>
        <p className="pinyin">{point.pinyin}</p>
        <p className="point-channel"><i style={{ background: meridian?.color ?? 'var(--jade)' }} />{meridian?.name ?? point.region ?? pointTypes[point.kind]}</p>
      </div>
      <div className="point-actions">
        <div className="point-sides" role="group" aria-label="穴位体侧">
          {pointSides.map((value) => (
            <Button key={value} aria-pressed={side === value} onClick={() => onSide(value)}>{sides[value]}</Button>
          ))}
        </div>
        <Button className="focus-button" disabled={!canFocus} onClick={onFocus}><Focus size={15} aria-hidden="true" />定位到穴位</Button>
      </div>
      {children}
      <section className="detail-section">
        <h4>体表定位</h4>
        <p>{point.location}</p>
        {point.cun && <p className="metadata"><strong>骨度分寸</strong>{point.cun}</p>}
        {point.special.length > 0 && <p className="metadata"><strong>特定穴</strong>{point.special.join('、')}</p>}
        {point.aliases.length > 0 && <p className="metadata"><strong>别名</strong>{point.aliases.join('、')}</p>}
      </section>
      <section className="detail-section">
        <h4>针刺参考 <span>待复核</span></h4>
        {needling ? (
          <>
            <p className="needling"><strong>{needling.method}</strong>{depthText && <span>{depthText}</span>}</p>
            <p>{needling.note}</p>
          </>
        ) : <p className="muted">暂无参考数据</p>}
        {(point.danger || point.cautions.length > 0) && <div className="caution">
          <AlertTriangle size={15} aria-hidden="true" />
          <div>
            <strong>{point.danger === 'pregnancy' ? '妊娠相关风险' : point.danger ? `危险区域 · ${dangerLabels[point.danger] ?? point.danger}` : '禁忌与注意事项'}</strong>
            {point.cautions.length > 0 && <ul>{point.cautions.map((note) => <li key={note}>{note}</li>)}</ul>}
          </div>
        </div>}
      </section>
      <section className="detail-section source-section">
        <h4>国标定位来源</h4>
        {point.source ? (
          <a href={point.source.url} target="_blank" rel="noreferrer">
            {point.source.standard} · 第 {point.source.page} 页 <ArrowUpRight size={14} aria-hidden="true" />
          </a>
        ) : <p className="muted">暂无国标页码</p>}
      </section>
    </article>
  )
}

function OrientationLabels({ orientation }: { orientation: Orientation }) {
  switch (orientation) {
    case 'front':
      return <><span><ArrowLeft size={13} />患者右</span><span>患者左<ArrowRight size={13} /></span></>
    case 'back':
      return <><span><ArrowLeft size={13} />患者左</span><span>患者右<ArrowRight size={13} /></span></>
    case 'left-near':
      return <><span><ArrowDownLeft size={13} />近侧 · 患者左</span><span>远侧 · 患者右<ArrowUpRight size={13} /></span></>
    case 'right-near':
      return <><span><ArrowDownLeft size={13} />近侧 · 患者右</span><span>远侧 · 患者左<ArrowUpRight size={13} /></span></>
  }
}

function Workspace({ atlas, generation, libraryMode, overlayOpen, onImport, onCloseLibrary, onRecord }: {
  atlas: Atlas
  generation: number
  libraryMode: PlanLibraryEntry | null
  overlayOpen: boolean
  onImport: () => void
  onCloseLibrary: () => void
  onRecord: (runId: string) => void
}) {
  const { dark, layers, toggleLayer, showClothing, setClothing, sideRule, needleDefaults, setNeedleDefaults } = useSettings()
  const [active, setActive] = useState(new Set(['LI']))
  const [extra, setExtra] = useState(false)
  const [query, setQuery] = useState('')
  const [selection, setSelection] = useState<{ id: string; side: Side }>({ id: 'LI4', side: 'L' })
  const [action, setAction] = useState<CameraAction>(defaultView)
  const [orientation, setOrientation] = useState<Orientation>('front')
  const [activeView, setActiveView] = useState<View | null>('front')
  const [sex, setSex] = useState<PatientSex | ''>('')
  const [neutralPreview, setNeutralPreview] = useState(false)
  const body: Body = neutralPreview ? 'neutral' : sex || 'male'
  const { layout, available, failed } = useBodyLayout(body)
  const [readyScene, setReadyScene] = useState('')
  const clothingVisible = layers.skin && (body === 'neutral' || showClothing)
  const scene = `${body}:${Number(layers.skin)}${Number(layers.muscle)}${Number(layers.bone)}${Number(clothingVisible)}`
  const ready = available && scene === readyScene
  const approximate = body !== 'male'
  const [showChannels, setShowChannels] = useState(false)
  const [pane, setPane] = useState<'point' | 'needles' | 'execution'>('point')
  const [patient, setPatient] = useState('')
  const { period, selectPeriod, periodNow } = usePatientPeriod(sideRule.cutoff)
  const [defaultsOpen, setDefaultsOpen] = useState(false)
  const [selectedPlanId, setSelectedPlanId] = useState('')
  const [run, setRun] = useState<PlanRun | null>(null)
  const [startWithSingleStep, setStartWithSingleStep] = useState(false)
  const [auditError, setAuditError] = useState('')
  const [withdrawalError, setWithdrawalError] = useState('')
  const catalog = useMemo(() => createCatalog(atlas), [atlas])
  const savedPlans = useLiveQuery(async () => {
    try {
      const plans = await planDb.plans.orderBy('updatedAt').reverse().toArray()
      return { plans: plans.map(millimeterPlan), error: '' }
    } catch {
      return { plans: [], error: '本地方案库无法打开。请检查浏览器的站点存储权限。' }
    }
  }, [generation])
  const selectedPlan = savedPlans?.plans.find(({ id }) => id === selectedPlanId)
  const validPlan = selectedPlan && selectedPlan.entries.length > 0 && selectedPlan.entries.every((entry) => validEntry(entry, catalog))
  const previewSteps = useMemo(() => {
    if (!selectedPlan || !validPlan) return []
    const steps = resolvePlan(selectedPlan, catalog, sideRule, sex || 'male', period)
    if (sex) return steps
    const alternate = resolvePlan(selectedPlan, catalog, sideRule, 'female', period)
    return steps.map(({ name, side }, index) => ({ name, side: alternate[index].side === side ? side : null }))
  }, [selectedPlan, validPlan, catalog, sideRule, sex, period])
  useEffect(() => {
    if (!run) return
    void persistRun(run, generation).then(() => setAuditError(''), () => setAuditError('本次执行进度写入本地存储失败。'))
  }, [run, generation])
  const [simulation, dispatch] = useReducer(simulationReducer, initialSimulation)
  const hasNeedles = simulation.needles.some(({ withdrawnAt }) => withdrawnAt === null)
  const runInProgress = run?.status === 'playing' || run?.status === 'paused'
  const patientLocked = runInProgress || hasNeedles
  const startBlocked = !validPlan ? '方案有不可用的条目，请在方案库编辑。'
    : runInProgress ? '请先结束当前方案。'
      : hasNeedles ? '请先给模型上的模拟针全部起针。'
        : !sex ? '请先选择患者性别。' : !previewSteps.length ? '方案没有可执行的穴位。' : ''
  function dispatchSimulation(action: SimulationAction) {
    if (action.type === 'withdraw') {
      const rows = simulation.needles.flatMap((needle) => needle.execution && needle.withdrawnAt === null
        && (!action.id || action.id === needle.id) ? [{ ...needle.execution, id: needle.id, at: action.time }] : [])
      if (rows.length) {
        void persistWithdrawals(rows, generation).then(
          () => setWithdrawalError(''), () => setWithdrawalError('起针时间写入本地存储失败，可在治疗记录中手动填写留针时长。'),
        )
      }
    }
    dispatch(action)
  }
  const visibleNeedles = useMemo(() => simulation.needles.filter((needle) => needle.body === body), [simulation.needles, body])
  const nextWithdrawal = simulation.needles.reduce((next, { withdrawnAt }) =>
    withdrawnAt === null ? next : Math.min(next, withdrawnAt + withdrawalMs), Infinity,
  )
  useEffect(() => {
    if (!Number.isFinite(nextWithdrawal)) return
    const ms = Math.max(0, nextWithdrawal - Date.now())
    const id = window.setTimeout(() => dispatch({ type: 'prune', time: Date.now() }), ms)
    return () => window.clearTimeout(id)
  }, [nextWithdrawal])
  const stageRef = useRef<HTMLElement>(null)
  const markReady = useCallback(() => setReadyScene(scene), [scene])
  const meridianById = useMemo(() => new Map(atlas.meridians.map((item) => [item.id, item])), [atlas])
  const pointById = useMemo(() => new Map(atlas.points.map((item) => [item.id, item])), [atlas])
  const results = useMemo(() => searchPoints(atlas, query), [atlas, query])
  const combination = atlas.combinations.find((item) => normalizePointTerm(item.name) === normalizePointTerm(query))
  const point = pointById.get(selection.id)
  const selectedMeridian = point?.meridian ? meridianById.get(point.meridian) : undefined
  const selectedPosition = point && (body === 'male' ? point.coordinates : layout?.coordinates[point.id])?.[selection.side]
  const normals = body === 'male' ? atlas.surfaceNormals : layout?.surfaceNormals
  const selectedNormal = normals?.[selection.id]?.[selection.side]
  const target: NeedleTarget | null = point && selectedPosition && selectedNormal
    ? { body, pointId: point.id, name: point.name, side: selection.side, origin: selectedPosition, normal: selectedNormal }
    : null
  const getRunTarget = useCallback((id: string, side: Side, sex: PatientSex): NeedleTarget | null => {
    if (!ready || sex !== body) return null
    const point = pointById.get(id)
    const origin = (body === 'male' ? point?.coordinates : layout?.coordinates[id])?.[side]
    const normal = (body === 'male' ? atlas.surfaceNormals : layout?.surfaceNormals)?.[id]?.[side]
    return point && origin && normal ? { body, pointId: id, name: point.name, side, origin, normal } : null
  }, [atlas.surfaceNormals, ready, body, layout, pointById])
  const currentStep = run?.steps[run.cursor]
  const runTarget = pane === 'execution' && run && currentStep && run.status !== 'cancelled'
    ? getRunTarget(currentStep.pointId, currentStep.side, run.sex) : null
  const highlight = runTarget ?? (selectedPosition ? { pointId: selection.id, side: selection.side, origin: selectedPosition } : null)
  const selected: Marker | null = highlight && !visibleNeedles.some(({ pointId, side }) => pointId === highlight.pointId && side === highlight.side)
    ? { pointId: highlight.pointId, side: highlight.side, position: highlight.origin, color: selectedMeridian?.color ?? '#438475' }
    : null

  const { paths, markers, vessels } = useMemo(() => {
    const filtered = atlas.meridians.filter(({ id }) => active.has(id))
    const vessels = filtered.filter(({ type }) => type === 'vessel')
    const paths = filtered.flatMap(({ id, color, schematic, paths }) => {
      const positionsBySide = body === 'male' ? paths : layout?.paths[id] ?? []
      return positionsBySide.map(({ side, positions }, index) => ({ id: `${body}-${id}-${side}-${index}`, color, schematic, positions }))
    })
    const pointsToPlot = new Map<string, string>()
    for (const point of atlas.points) {
      const channel = point.meridian && active.has(point.meridian) ? meridianById.get(point.meridian) : null
      if (channel || (extra && point.kind !== 'meridian')) pointsToPlot.set(point.id, channel?.color ?? '#438475')
    }
    for (const vessel of vessels) {
      for (const id of [...vessel.intersections, vessel.confluent]) {
        if (id && !pointsToPlot.has(id)) pointsToPlot.set(id, vessel.color)
      }
    }
    const markers: Marker[] = []
    for (const [id, color] of pointsToPlot) {
      const point = pointById.get(id)
      if (!point) continue
      const coordinates = body === 'male' ? point.coordinates : layout?.coordinates[id]
      for (const [side, position] of Object.entries(coordinates ?? {}) as [Side, Marker['position']][]) {
        markers.push({ pointId: id, side, position, color })
      }
    }
    return { paths, markers, vessels }
  }, [active, atlas, body, extra, layout, meridianById, pointById])

  function selectPoint(id: string, inputSide?: Side) {
    const next = pointById.get(id)
    if (!next) return
    const side = inputSide ?? (next.sideType === 'midline' ? 'M' : 'L')
    setSelection({ id, side })
    showPane('point')
  }

  function changeSex(next: PatientSex | '') {
    if (patientLocked) return
    if ((next || 'male') !== body) setAction({ view: activeView ?? 'front' })
    setSex(next)
    setNeutralPreview(false)
  }

  function previewNeutral() {
    if (patientLocked || neutralPreview) return
    setAction({ view: activeView ?? 'front' })
    setNeutralPreview(true)
  }

  function focusNeedle(needle: NeedleTarget, scroll = true) {
    setSelection({ id: needle.pointId, side: needle.side })
    setAction({ focus: needle.origin, normal: needle.normal })
    if (scroll) stageRef.current?.scrollIntoView({ block: 'nearest' })
  }

  function showPane(next: typeof pane) {
    if (next !== 'execution') setRun((latest) => latest?.status === 'playing' ? { ...latest, status: 'paused' } : latest)
    setPane(next)
  }

  function showNeedles() {
    showPane('needles')
    requestAnimationFrame(() => document.getElementById('simulation-needle-list')?.scrollIntoView({ block: 'nearest' }))
  }

  function startRun(singleStep: boolean) {
    if (!selectedPlan || !sex || startBlocked) return
    const now = Date.now()
    const runPeriod = periodNow(new Date(now))
    const steps = resolvePlan(selectedPlan, catalog, sideRule, sex, runPeriod)
    const patientId = patient.trim()
    setStartWithSingleStep(singleStep)
    setRun({
      ...needleDefaults, sex, period: runPeriod, patient: patientId || undefined,
      id: localId(), plan: selectedPlan, rule: sideRule, schemaVersion: 1,
      steps, cursor: 0, status: 'playing', startedAt: now,
    })
    setNeutralPreview(false)
    setPane('execution')
    stageRef.current?.scrollIntoView({ block: 'nearest' })
  }

  function placeRunNeedle(id: string, target: NeedleTarget, needle: NeedleSpec, step: PlanStep, durationMs: number | null, time: number) {
    if (simulation.needles.some((item) => item.body === target.body && item.pointId === target.pointId && item.side === target.side)) {
      return '此穴位体侧已有模拟针。可跳过、临时改侧，或先起针。'
    }
    if (!run) return '当前没有可执行的方案。'
    dispatch({ type: 'place', input: { ...target, ...needle }, id, time, durationMs, execution: { runId: run.id, stepIndex: run.cursor } })
    if (step.entry.manipulation) dispatch({ type: 'manipulate', id, motion: step.entry.manipulation, time })
    return ''
  }

  function toggleChannel(id: string) {
    const next = new Set(active)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    setActive(next)
  }

  return (
    <>
    <main className="atlas-layout">
      <PatientBar patient={patient} sex={sex} period={period} locked={patientLocked}
        onPatient={setPatient} onSex={changeSex} onPeriod={selectPeriod} onSettings={() => setDefaultsOpen(true)} />
      <PlanPicker plans={savedPlans} selected={selectedPlan} steps={previewSteps} blocked={startBlocked} hasNeedles={hasNeedles}
        onSelect={setSelectedPlanId} onImport={onImport} onStart={startRun} onNeedles={showNeedles} />

      <section ref={stageRef} className="stage" aria-label="人体经络模型">
        <div className="stage-top">
          <div className="stage-name">
            <Orbit size={19} aria-hidden="true" /><h2>{bodyLabels[body]}人体</h2>
            {approximate && <span className="model-accuracy">近似位置</span>}
          </div>
          <div className="body-controls" role="group" aria-label="人体模型">
            {modelBodies.map((item) => (
              <Button key={item} disabled={patientLocked} aria-pressed={item === (neutralPreview ? 'neutral' : sex)}
                onClick={item === 'neutral' ? previewNeutral : () => changeSex(item)}>{bodyLabels[item]}</Button>
            ))}
          </div>
          <div className="layer-controls" role="group" aria-label="模型图层">
            {(Object.keys(layerLabels) as (keyof typeof layerLabels)[]).map((layer) => (
              <Button key={layer} aria-pressed={layers[layer]} onClick={() => toggleLayer(layer)}>{layerLabels[layer]}</Button>
            ))}
          </div>
          {body !== 'neutral' && <div className="clothing-controls" role="group" aria-label="衣物显示">
            <Button aria-pressed={showClothing} onClick={() => setClothing(true)}>有衣物</Button>
            <Button aria-pressed={!showClothing} onClick={() => setClothing(false)}>无衣物</Button>
          </div>}
        </div>
        <div className="model-tools">
          <div className="search-panel">
            <div className="search-field">
              <label className="sr-only" htmlFor="point-search">穴位检索</label>
              <Search size={16} aria-hidden="true" />
              <input
                id="point-search" type="search" value={query} onChange={(event) => setQuery(event.target.value)}
                placeholder="搜索穴位" autoComplete="off"
              />
              {query && <Button className="search-clear icon-button" aria-label="清空搜索" onClick={() => setQuery('')}><X size={15} /></Button>}
            </div>
            {query.trim() && <div className="search-results">
              <p role="status">{results.length + Number(Boolean(combination))} 个结果</p>
              {(results.length > 0 || combination) && <ul>
                {combination && <li className="combination-result">
                  <strong>{combination.name}</strong><span>组合穴</span>
                  <div>{combination.entries.map(({ pointId, side }) => (
                    <button key={`${pointId}-${side ?? 'M'}`} type="button" onClick={() => selectPoint(pointId, side)}>{side === 'L' ? '左' : side === 'R' ? '右' : ''}{pointById.get(pointId)?.name}</button>
                  ))}</div>
                </li>}
                {results.map((item) => <li key={item.id}>
                  <button type="button" aria-pressed={selection.id === item.id} onClick={() => selectPoint(item.id)}>
                    {item.name}<span>{item.kind === 'custom' ? '自定义穴' : item.code}</span>
                  </button>
                </li>)}
              </ul>}
            </div>}
          </div>
          <Button className="model-channel-toggle" onClick={() => setShowChannels(!showChannels)}
            aria-controls="model-channels" aria-expanded={showChannels}>
            <Layers3 size={15} aria-hidden="true" />经络筛选 <ChevronDown size={14} aria-hidden="true" />
          </Button>
          <div id="model-channels" className="channel-panel" hidden={!showChannels}>
            <div className="channel-heading">
              <h3 className="panel-heading">经络筛选</h3>
              <Button className="quiet-button" onClick={() => {
                setActive(active.size === atlas.meridians.length ? new Set() : new Set(atlas.meridians.map(({ id }) => id)))
              }}>{active.size === atlas.meridians.length ? '清空' : '全选'}</Button>
            </div>
            <div className="channel-scroll">
              <ChannelList title="十二经脉" items={atlas.meridians.filter(({ type }) => type === 'primary')} active={active} onToggle={toggleChannel} />
              <ChannelList title="奇经八脉" items={atlas.meridians.filter(({ type }) => type === 'vessel')} active={active} onToggle={toggleChannel} />
              <Button className="extra-toggle" aria-pressed={extra} onClick={() => setExtra(!extra)}>经外奇穴与自定义穴{extra && <Eye size={14} aria-hidden="true" />}</Button>
            </div>
          </div>
        </div>
        <div className="stage-visual">
          {failed && <div className="scene-message" role="alert">人体坐标无法载入。请运行 npm run setup 后刷新，或切换人体模型。</div>}
          {!ready && !failed && <div className="scene-message" role="status">正在载入 3D 模型…</div>}
          <Suspense fallback={null}>
            <BodyScene body={available ? body : null} heightMm={layout?.heightMm ?? 1710} layers={layers} clothingVisible={clothingVisible} markers={markers} needles={visibleNeedles} selected={selected} paths={paths} action={action} dark={dark}
              onSelect={selectPoint} onOrient={setOrientation} onView={setActiveView} onReady={markReady} />
          </Suspense>
          <div className="orientation" aria-label="患者左右方向"><OrientationLabels orientation={orientation} /></div>
          <SimulationSummary state={simulation} onOpen={showNeedles} />
          <div className="zoom-controls" role="group" aria-label="缩放模型">
            <Button className="icon-button" aria-label="放大" title="放大" onClick={() => setAction({ zoom: 0.82 })}><Plus size={16} /></Button>
            <Button className="icon-button" aria-label="缩小" title="缩小" onClick={() => setAction({ zoom: 1 / 0.82 })}><Minus size={16} /></Button>
          </div>
        </div>
        <div className="stage-bottom">
          <div className="view-controls" role="group" aria-label="预设视角">
            {(Object.keys(viewLabels) as View[]).map((view) => (
              <Button key={view} aria-pressed={activeView === view} onClick={() => setAction({ view })}>{viewLabels[view]}</Button>
            ))}
          </div>
          {pane === 'execution' && run && <p className="layer-note">
            {run.status === 'cancelled' ? '方案已结束' : run.steps[run.cursor] ? `方案第 ${run.cursor + 1} 步 · ${run.steps[run.cursor].name} · ${sides[run.steps[run.cursor].side]}` : '方案执行完成'}
          </p>}
          {pane !== 'execution' && (approximate && (layers.muscle || layers.bone)
            ? <p className="layer-note">肌肉与骨骼为配准示意</p>
            : <p>拖动旋转 · 滚轮缩放 · 右键平移</p>)}
        </div>
      </section>

      <aside className="detail-rail" aria-label="穴位与模拟">
        <div className="detail-heading">
          <h2 className="panel-heading"><Crosshair size={17} aria-hidden="true" />
            {pane === 'execution' ? '方案进度' : pane === 'needles' ? '留针与起针' : '穴位与下针'}
          </h2>
          <div className="detail-heading-actions">
            {run && pane !== 'execution' && <Button onClick={() => showPane('execution')}>方案进度</Button>}
            {pane !== 'point' && <Button onClick={() => showPane('point')}>单穴下针</Button>}
            {pane !== 'needles' && <Button onClick={showNeedles}>留针与起针</Button>}
          </div>
        </div>
        <div className="detail-scroll">
          <div hidden={pane !== 'needles'}>
            <NeedleManagement state={simulation} dispatch={dispatchSimulation} onLocate={focusNeedle} />
            {withdrawalError && <p className="plan-error" role="alert">{withdrawalError}</p>}
          </div>
          <div hidden={pane !== 'execution'}>
            {run && <PlanExecution key={run.id} run={run} setRun={setRun} catalog={catalog}
              active={pane === 'execution' && !overlayOpen && !defaultsOpen} startWithSingleStep={startWithSingleStep} getTarget={getRunTarget}
              onFocus={focusNeedle} onPlace={placeRunNeedle} onExit={showNeedles}
              onRecord={() => {
                void persistRun(run, generation).then(() => onRecord(run.id), () => setAuditError('无法读取本次执行。请检查本地存储后重试。'))
              }} />}
            {auditError && <p className="plan-error" role="alert">{auditError}</p>}
          </div>
          <div hidden={pane !== 'point'}>
            {point && <Physiology point={point} side={selection.side} meridian={selectedMeridian} approximate={approximate} canFocus={Boolean(selectedPosition && ready)}
              onSide={(side) => selectPoint(point.id, side)}
              onFocus={() => {
                if (!selectedPosition) return
                setAction({ focus: selectedPosition })
                stageRef.current?.scrollIntoView({ block: 'nearest' })
              }}>
              <SingleNeedleForm key={`${point.id}:${JSON.stringify(needleDefaults)}`} point={point} target={target} ready={ready}
                lockedReason={!sex ? '请先选择患者性别。' : sex !== body ? '请切换到当前患者对应的人体模型。' : ''}
                defaults={needleDefaults} state={simulation} dispatch={dispatchSimulation} onPlace={focusNeedle} />
            </Physiology>}
            {vessels.length > 0 && <section className="vessel-details" aria-label="奇经八脉详情">
              <h3>奇经八脉</h3>
              {vessels.map((vessel) => {
                const confluent = vessel.confluent
                return <details key={vessel.id}>
                  <summary>{vessel.name}{vessel.schematic && <span>体表循行示意</span>}</summary>
                  {vessel.course && <p>{vessel.course}</p>}
                  {confluent && <div className="vessel-points"><strong>八脉交会穴</strong>
                    <button type="button" onClick={() => selectPoint(confluent)}>{pointById.get(confluent)?.name}</button>
                  </div>}
                  {vessel.intersections.length > 0 && <div className="vessel-points"><strong>交会穴</strong>
                    {vessel.intersections.map((id) => <button type="button" key={id} onClick={() => selectPoint(id)}>{pointById.get(id)?.name}</button>)}
                  </div>}
                </details>
              })}
            </section>}
          </div>
        </div>
      </aside>
    </main>
    {libraryMode && <PlanLibrary initialMode={libraryMode} catalog={catalog} generation={generation}
      results={savedPlans} onClose={onCloseLibrary} />}
    {defaultsOpen && <NeedleDefaultsDialog defaults={needleDefaults} onClose={() => setDefaultsOpen(false)}
      onSave={(defaults) => { setNeedleDefaults(defaults); setDefaultsOpen(false) }} />}
    </>
  )
}

export function App() {
  const dark = useSettings((settings) => settings.dark)
  const [atlas, setAtlas] = useState<Atlas>()
  const [libraryMode, setLibraryMode] = useState<PlanLibraryEntry | null>(null)
  const [recordPanel, setRecordPanel] = useState<string | null | undefined>()
  const [offlineOpen, setOfflineOpen] = useState(false)
  const storedGeneration = useLiveQuery(() => dataGeneration().catch(() => 0), [])
  const generation = storedGeneration ?? 0
  const previousGeneration = useRef<number | undefined>(undefined)
  useEffect(() => {
    if (storedGeneration === undefined) return
    if (previousGeneration.current !== undefined && generation > previousGeneration.current) {
      useSettings.getState().resetPreferences()
      setLibraryMode(null)
    }
    previousGeneration.current = generation
  }, [generation, storedGeneration])
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    document.documentElement.dataset.theme = dark ? 'dark' : 'light'
  }, [dark])

  useEffect(() => {
    const controller = new AbortController()
    fetch(assetUrl('data/atlas.v1.json'), { signal: controller.signal })
      .then((response) => {
        if (!response.ok) throw new Error(`Atlas request failed: ${response.status}`)
        return response.json() as Promise<Atlas>
      })
      .then((data) => {
        if (data.schemaVersion !== 1 || data.units !== 'mm') throw new Error('Unsupported atlas schema')
        setAtlas(data)
      })
      .catch(() => { if (!controller.signal.aborted) setFailed(true) })
    return () => controller.abort()
  }, [])

  return (
    <div className="app-shell">
      <Heading ready={Boolean(atlas)} onPlans={() => setLibraryMode('library')} onRecords={() => setRecordPanel(null)} />
      {atlas ? <Workspace key={generation} atlas={atlas} generation={generation} libraryMode={libraryMode}
        overlayOpen={Boolean(libraryMode) || recordPanel !== undefined || offlineOpen}
        onImport={() => setLibraryMode('import')} onCloseLibrary={() => setLibraryMode(null)} onRecord={setRecordPanel} /> : <main className="app-status">
        {failed
          ? <div role="alert"><h2>图谱数据无法载入</h2><p>请在项目目录运行 <code>npm run setup</code> 后刷新页面。</p></div>
          : <p role="status">正在载入图谱数据…</p>}
      </main>}
      <SafetyNotice open={offlineOpen} onOpen={() => setOfflineOpen(true)} onClose={() => setOfflineOpen(false)} />
      {recordPanel !== undefined && <TreatmentLibrary key={recordPanel ?? 'list'} initialRunId={recordPanel} generation={generation}
        onClose={() => setRecordPanel(undefined)} />}
    </div>
  )
}

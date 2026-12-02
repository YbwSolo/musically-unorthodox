import { useEffect, useRef, useState } from 'react'
import { engine, useNote, useParam } from '../bridge/engine'
import { Control } from '../hw/Control'
import { Module } from '../hw/Module'
import { ToolScope } from '../hw/Scope'
import { ChordGrid, NoteKeys } from '../hw/Notes'
import { MasteringPanel } from './MasteringPanel'
import { StutterPanel } from './StutterPanel'
import { FxOrder } from './FxOrder'
import { CLASSIC_ONLY, type Group, type Tool } from './spec'

// Sixteen parameters shown as a row of bars (a drawn curve, a step pattern). Dragging across them sets each
// one passed over; each bar touched is its own gesture for the host.
function Bars({ ids }: { ids: string[] }) {
  const el = useRef<HTMLDivElement>(null)
  const held = useRef(new Set<string>())
  const [, redraw] = useState(0)
  useEffect(() => { engine.want(ids); const offs = ids.map((id) => engine.subscribe('p:' + id, () => redraw((n) => n + 1))); return () => offs.forEach((off) => off()) }, [ids.join()])
  const set = (e: React.PointerEvent) => {
    const r = el.current!.getBoundingClientRect()
    const i = Math.min(ids.length - 1, Math.max(0, Math.floor(((e.clientX - r.left) / r.width) * ids.length)))
    const n = Math.min(1, Math.max(0, 1 - (e.clientY - r.top) / r.height))
    if (!held.current.has(ids[i])) { held.current.add(ids[i]); engine.begin(ids[i]) }
    engine.setNorm(ids[i], n)
  }
  const done = () => { held.current.forEach((id) => engine.end(id)); held.current.clear() }
  return (
    <div ref={el} className="bars" role="group" aria-label="Sixteen steps"
      onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); set(e) }}
      onPointerMove={(e) => { if (held.current.size) set(e) }} onPointerUp={done} onPointerCancel={done}>
      {ids.map((id, i) => <i key={id} className={i % 4 === 0 ? 'bar bar-beat' : 'bar'} style={{ ['--n' as string]: engine.values.get(id)?.[1] ?? 0 }} />)}
    </div>
  )
}

function Groups({ groups, size }: { groups: Group[]; size: 'lg' | 'md' | 'sm' }) {
  return (
    <>
      {groups.map((g, i) => (
        <div className="module-group" key={i}>
          {g.label && <span className="group-label">{g.label}</span>}
          {g.bars ? <Bars ids={g.ids} /> : g.ids.length > 0 && <div className="module-controls">{g.ids.map((id) => <Control key={id} id={id} size={size} />)}</div>}
          {g.notes && <NoteKeys id={g.notes} label="Custom scale" help="The notes the voice may be pulled to when Scale is set to Custom. Lit keys are in the scale. Switch off a note the singer never means to hit and the correction will stop landing on it." />}
          {g.chords && <ChordGrid count="hmChordCount" slots={g.chords} />}
        </div>
      ))}
    </>
  )
}

// The tool's display: the sound that is playing with the tool's own settings drawn over it.
function Display({ tool }: { tool: Tool }) {
  const { value } = useParam(tool.power ?? '')
  const on = tool.power ? (value?.[0] ?? 0) > 0.5 : true
  return <ToolScope scope={tool.scope ?? { kind: 'spectrum' }} on={on} name={tool.title} />
}

const count = (t: Tool) => t.groups.reduce((n, g) => n + (g.bars || g.chords ? 8 : g.notes ? 4 : g.ids.length), 0)

function Lamp({ id }: { id?: string }) {
  const { value } = useParam(id ?? '')
  useEffect(() => { if (id) engine.want([id]) }, [id])
  return <i className="rail-lamp" data-lit={(!id || (value?.[0] ?? 0) > 0.5) || undefined} />
}

// A page of tools. With a few tools they all sit side by side; with many, a rail on the left chooses the one
// whose controls are shown.
export function ModulesPage({ page, tools }: { page: string; tools: Tool[] }) {
  const rail = tools.length > 4
  const [at, setAt] = useState(0)
  const note = useNote()
  const said = note && performance.now() - note.at < 8000 ? note.text : ''
  const action = (t: Tool) => t.action && <button className="plate-button plate-small" onClick={() => engine.action(t.action!.name)}>{t.action.label}</button>
  const foot = (said || CLASSIC_ONLY[page]) && <p className="page-foot" role="status">{said || CLASSIC_ONLY[page]}</p>

  if (!rail)
    return (
      <div className="page page-mods">
        <div className="mods">
          {tools.map((t) => (
            <Module key={t.id} title={t.title} power={t.power} tools={action(t)} className={t.groups.length > 2 ? 'module-wide' : ''}>
              <p className="module-about">{t.about}</p>
              {tools.length === 1 && <Display tool={t} />}
              <Groups groups={t.groups} size="sm" />
            </Module>
          ))}
        </div>
        {foot}
      </div>
    )
  const t = tools[Math.min(at, tools.length - 1)]
  return (
    <div className="page page-rail">
      <nav className="rail" aria-label="Tools">
        {tools.map((tool, i) => (
          <button key={tool.id} className="rail-key" aria-pressed={i === at} onClick={() => setAt(i)}><Lamp id={tool.power} /><span>{tool.title}</span></button>
        ))}
      </nav>
      <Module key={t.id} title={t.title} power={t.power} tools={action(t)} className="module-stage">
        <p className="module-about">{t.about}</p>
        {t.panel === 'mastering' && <MasteringPanel />}
        {t.panel === 'stutter' && <StutterPanel />}
        {!t.panel && <Display tool={t} />}
        <div className="stage-controls" hidden={!!t.panel} data-fill={count(t) <= 6 || undefined}>
          <Groups groups={t.groups} size={count(t) <= 3 ? 'lg' : t.groups.length > 3 || count(t) > 14 ? 'sm' : 'md'} />
        </div>
      </Module>
      {page === 'fx' && <FxOrder />}
      {foot}
    </div>
  )
}

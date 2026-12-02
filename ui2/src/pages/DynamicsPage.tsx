import { useEffect, useRef } from 'react'
import { engine, SCOPE, useNote } from '../bridge/engine'
import { gainDb } from './curve'
import { Choice } from '../hw/Choice'
import { Knob } from '../hw/Knob'
import { Module } from '../hw/Module'
import { Strip } from '../hw/Strip'
import { Switch } from '../hw/Switch'
import { useTicker } from '../hw/ticker'

const FLOOR = -60
const real = (id: string, fallback: number) => engine.values.get(id)?.[0] ?? fallback
const fresh = () => performance.now() - engine.dynAt < 600

function sized(c: HTMLCanvasElement) {
  const dpr = Math.min(2, window.devicePixelRatio || 1)
  const w = c.clientWidth, h = c.clientHeight
  if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) { c.width = Math.round(w * dpr); c.height = Math.round(h * dpr) }
  const g = c.getContext('2d')!
  g.setTransform(dpr, 0, 0, dpr, 0, 0)
  g.clearRect(0, 0, w, h)
  return { g, w, h }
}

// The last five seconds through the compressor: the level arriving (the pale shape), how much it was turned
// down (the yellow shape hanging from the top), and the threshold as a line that can be dragged.
function Scope() {
  const canvas = useRef<HTMLCanvasElement>(null)
  const read = useRef<HTMLSpanElement>(null)
  const drag = useRef(false)
  const yOf = (db: number, h: number) => 10 + (1 - (Math.max(FLOOR, Math.min(0, db)) - FLOOR) / -FLOOR) * (h - 20)
  const dbOf = (y: number, h: number) => Math.max(FLOOR, Math.min(0, FLOOR + (1 - (y - 10) / (h - 20)) * -FLOOR))

  useTicker(() => {
    const c = canvas.current
    if (!c) return
    const { g, w, h } = sized(c)
    const u = w / 600
    g.lineWidth = 1; g.strokeStyle = 'rgba(255,255,255,0.07)'; g.fillStyle = 'rgba(255,255,255,0.4)'; g.font = `600 ${10 * u}px Inter, sans-serif`
    for (const db of [-48, -36, -24, -12]) { const y = Math.round(yOf(db, h)) + 0.5; g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); g.fillText(`${db}`, 6 * u, y - 3 * u) }
    const s = engine.scope, on = real('compEnabled', 0) > 0.5
    // the level arriving
    g.beginPath(); g.moveTo(0, h)
    for (let i = 0; i < SCOPE; i++) g.lineTo((i / (SCOPE - 1)) * w, yOf(s.lv[(s.at + i) % SCOPE], h))
    g.lineTo(w, h); g.closePath()
    const fill = g.createLinearGradient(0, 0, 0, h); fill.addColorStop(0, 'rgba(232,232,224,0.55)'); fill.addColorStop(1, 'rgba(232,232,224,0.08)')
    g.fillStyle = fill; g.fill()
    // what was taken off, hanging from the top at the same scale
    g.beginPath(); g.moveTo(0, 10)
    for (let i = 0; i < SCOPE; i++) g.lineTo((i / (SCOPE - 1)) * w, 10 + (Math.min(-FLOOR, s.gr[(s.at + i) % SCOPE]) / -FLOOR) * (h - 20))
    g.lineTo(w, 10); g.closePath()
    g.fillStyle = on ? 'rgba(251,242,13,0.85)' : 'rgba(251,242,13,0.25)'; g.shadowColor = 'rgba(251,242,13,0.5)'; g.shadowBlur = on ? 8 : 0; g.fill(); g.shadowBlur = 0
    // the threshold
    const ty = Math.round(yOf(real('compThreshold', -18), h)) + 0.5
    g.setLineDash([6 * u, 5 * u]); g.strokeStyle = on ? '#fbf20d' : 'rgba(251,242,13,0.5)'; g.lineWidth = 1.5 * u
    g.beginPath(); g.moveTo(0, ty); g.lineTo(w, ty); g.stroke(); g.setLineDash([])
    g.fillStyle = '#fbf20d'; g.beginPath(); g.moveTo(w, ty); g.lineTo(w - 12 * u, ty - 7 * u); g.lineTo(w - 12 * u, ty + 7 * u); g.closePath(); g.fill()
    if (read.current) {
      const d = engine.dyn
      read.current.textContent = !fresh() || !d ? 'No sound is arriving' : `in ${d.in > -90 ? d.in.toFixed(1) : '--'} dB   out ${d.out > -90 ? d.out.toFixed(1) : '--'} dB   ${on ? `turning down ${d.comp.toFixed(1)} dB` : 'compressor off'}`
    }
  }, 30)

  const set = (e: React.PointerEvent) => { const r = canvas.current!.getBoundingClientRect(); engine.setReal('compThreshold', dbOf(e.clientY - r.top, r.height)) }
  return (
    <div className="display dyn-scope">
      <canvas ref={canvas} className="display-canvas scope-canvas" aria-label="Level and gain reduction over the last five seconds. Drag to move the threshold."
        onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); drag.current = true; engine.begin('compThreshold'); set(e) }}
        onPointerMove={(e) => { if (drag.current) set(e) }}
        onPointerUp={() => { if (drag.current) { drag.current = false; engine.end('compThreshold') } }}
        onPointerCancel={() => { if (drag.current) { drag.current = false; engine.end('compThreshold') } }} />
      <div className="display-caption"><span className="display-title">Compressor</span><span className="display-read" ref={read} /></div>
    </div>
  )
}

// Level in against level out: the bend is the threshold and knee, the slope above it the ratio. The dot is the
// sound at this moment. Dragging sideways moves the threshold; dragging up and down changes the ratio.
function Curve() {
  const canvas = useRef<HTMLCanvasElement>(null)
  const drag = useRef<{ x: number; y: number; t: number; r: number } | null>(null)
  useTicker(() => {
    const c = canvas.current
    if (!c) return
    const { g, w, h } = sized(c)
    const pad = 12, span = Math.min(w, h) - pad * 2, x0 = (w - span) / 2, y0 = (h - span) / 2
    const X = (db: number) => x0 + ((db - FLOOR) / -FLOOR) * span, Y = (db: number) => y0 + span - ((Math.max(FLOOR, db) - FLOOR) / -FLOOR) * span
    g.strokeStyle = 'rgba(255,255,255,0.07)'; g.lineWidth = 1
    for (const db of [-48, -36, -24, -12]) { g.beginPath(); g.moveTo(X(db) + 0.5, y0); g.lineTo(X(db) + 0.5, y0 + span); g.moveTo(x0, Y(db) + 0.5); g.lineTo(x0 + span, Y(db) + 0.5); g.stroke() }
    g.strokeStyle = 'rgba(255,255,255,0.18)'; g.beginPath(); g.moveTo(X(FLOOR), Y(FLOOR)); g.lineTo(X(0), Y(0)); g.stroke()
    const T = real('compThreshold', -18), R = real('compRatio', 3), W = real('compKnee', 6), on = real('compEnabled', 0) > 0.5
    g.beginPath()
    for (let i = 0; i <= 120; i++) { const db = FLOOR + (i / 120) * -FLOOR; const y = Y(db + gainDb(db, T, R, W)); if (i === 0) g.moveTo(X(db), y); else g.lineTo(X(db), y) }
    g.strokeStyle = on ? '#fbf20d' : 'rgba(251,242,13,0.45)'; g.lineWidth = 2.2; g.shadowColor = 'rgba(251,242,13,0.6)'; g.shadowBlur = on ? 8 : 0; g.stroke(); g.shadowBlur = 0
    g.fillStyle = '#fbf20d'; g.beginPath(); g.arc(X(T), Y(T + gainDb(T, T, R, W)), 4, 0, Math.PI * 2); g.fill()
    const d = engine.dyn
    if (fresh() && d && d.in > FLOOR) {
      const out = d.in + (on ? gainDb(d.in, T, R, W) : 0)
      g.fillStyle = '#ffffff'; g.shadowColor = '#ffffff'; g.shadowBlur = 10; g.beginPath(); g.arc(X(d.in), Y(out), 4.5, 0, Math.PI * 2); g.fill(); g.shadowBlur = 0
    }
  }, 30)
  const end = () => { if (drag.current) { drag.current = null; engine.end('compThreshold'); engine.end('compRatio') } }
  return (
    <div className="display dyn-curve">
      <canvas ref={canvas} className="display-canvas scope-canvas" aria-label="Level in against level out. Drag sideways for the threshold, up and down for the ratio."
        onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); drag.current = { x: e.clientX, y: e.clientY, t: real('compThreshold', -18), r: engine.values.get('compRatio')?.[1] ?? 0.3 }; engine.begin('compThreshold'); engine.begin('compRatio') }}
        onPointerMove={(e) => {
          const d = drag.current
          if (!d) return
          const span = Math.min(e.currentTarget.clientWidth, e.currentTarget.clientHeight) - 24
          engine.setReal('compThreshold', Math.max(FLOOR, Math.min(0, d.t + ((e.clientX - d.x) / span) * -FLOOR)))
          engine.setNorm('compRatio', d.r + (e.clientY - d.y) / 160)
        }}
        onPointerUp={end} onPointerCancel={end} />
    </div>
  )
}

export function DynamicsPage() {
  const note = useNote()
  useEffect(() => { engine.want(['compEnabled', 'compThreshold', 'compRatio', 'compKnee']) }, [])
  const said = note && note.name === 'comp.auto' && performance.now() - note.at < 9000 ? note.text : ''
  return (
    <div className="page page-dyn">
      <div className="dyn-top"><Scope /><Curve /></div>
      <div className="dyn-modules">
        <Module title="Gate" power="gateOn">
          <div className="module-controls"><Knob id="gateThreshold" label="Threshold" size="md" /><Knob id="gateRange" label="Range" size="md" /></div>
          <div className="module-controls"><Knob id="gateAttack" label="Attack" size="sm" /><Knob id="gateHold" label="Hold" size="sm" /><Knob id="gateRelease" label="Release" size="sm" /></div>
          <Strip label="Closing" max={40} read={() => (fresh() ? engine.dyn!.gate : 0)} />
        </Module>
        <Module title="Compressor" power="compEnabled" className="module-comp"
          tools={<button className="plate-button plate-small" onClick={() => engine.action('comp.auto')}>Auto set</button>}>
          <div className="comp-style"><Choice id="compStyle" label="Style" keys /></div>
          <div className="module-controls comp-main">
            <Knob id="compThreshold" label="Threshold" /><Knob id="compRatio" label="Ratio" /><Knob id="compAttack" label="Attack" /><Knob id="compRelease" label="Release" />
          </div>
          <div className="module-controls">
            <Knob id="compKnee" label="Knee" size="sm" /><Knob id="compMakeup" label="Make-up" size="sm" /><Switch id="compAutoMakeup" label="Auto" /><Knob id="compMix" label="Mix" size="sm" /><Knob id="compScHp" label="Ignore lows" size="sm" />
          </div>
          {said ? <p className="module-note" role="status">{said}</p> : <Strip label="Reduction" max={24} read={() => (fresh() ? engine.dyn!.comp : 0)} />}
        </Module>
        <Module title="De-esser" power="dsOn">
          <div className="module-controls"><Knob id="dsFreq" label="Frequency" size="md" /><Knob id="dsThreshold" label="Threshold" size="md" /></div>
          <div className="module-controls"><Knob id="dsRange" label="Range" size="sm" /><Choice id="dsMode" label="Mode" keys={false} /></div>
          <Strip label="Esses" max={18} read={() => (fresh() ? engine.dyn!.ds : 0)} />
        </Module>
      </div>
    </div>
  )
}

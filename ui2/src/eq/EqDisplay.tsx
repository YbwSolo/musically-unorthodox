import { useEffect, useRef, useState } from 'react'
import { engine, useEq } from '../bridge/engine'
import { eqId, type EqBand } from '../bridge/protocol'
import { useTicker } from '../hw/ticker'

// The EQ on the unit's display. Everything drawn here comes from the engine: the curve is the engine's own
// response for its eight bands, and the two spectra are its analysers before and after the chain. Dragging a
// point moves that band's real frequency and gain; the wheel changes its width; a double click switches it.
const MIN_HZ = 20, MAX_HZ = 20000, RANGE_DB = 18
const GRID_HZ = [50, 100, 200, 500, 1000, 2000, 5000, 10000]
const CUT_TYPES = new Set([0, 4, 5])             // high-pass, low-pass, notch: their gain is not a height

const xOf = (hz: number, w: number) => (Math.log(hz / MIN_HZ) / Math.log(MAX_HZ / MIN_HZ)) * w
const hzOf = (x: number, w: number) => MIN_HZ * Math.pow(MAX_HZ / MIN_HZ, Math.min(1, Math.max(0, x / w)))
const yOf = (db: number, h: number) => h / 2 - (db / RANGE_DB) * (h / 2 - 14)
const dbOf = (y: number, h: number) => Math.min(RANGE_DB, Math.max(-RANGE_DB, ((h / 2 - y) / (h / 2 - 14)) * RANGE_DB))
const hzText = (hz: number) => (hz >= 1000 ? `${(hz / 1000).toFixed(hz >= 10000 ? 1 : 2)} kHz` : `${Math.round(hz)} Hz`)

export function EqDisplay() {
  const eq = useEq()
  const canvas = useRef<HTMLCanvasElement>(null)
  const drawnSpec = useRef(-1)
  const dirty = useRef(true)
  const drag = useRef<{ band: number; hz: number; db: number } | null>(null)
  const hover = useRef(-1)
  const wheelTimer = useRef(0)
  const [readout, setReadout] = useState('')

  useEffect(() => {
    const ids: string[] = ['eqEnabled']
    for (let b = 0; b < 8; b++) ids.push(eqId(b, 'On'), eqId(b, 'Freq'), eqId(b, 'Gain'), eqId(b, 'Q'), eqId(b, 'Type'))
    engine.want(ids)
  }, [])
  useEffect(() => { dirty.current = true }, [eq])

  const bandAt = (x: number, y: number, w: number, h: number): number => {
    const bands = engine.eq?.bands ?? []
    let best = -1, bestD = 16 * 16
    bands.forEach((b, i) => {
      const dx = xOf(b.f, w) - x, dy = yOf(CUT_TYPES.has(b.type) ? 0 : b.g, h) - y
      const d = dx * dx + dy * dy
      if (d < bestD && (b.on || d < 100)) { bestD = d; best = i }
    })
    return best
  }
  const describe = (b: EqBand, i: number) => `Band ${i + 1}  ${hzText(b.f)}  ${CUT_TYPES.has(b.type) ? '' : (b.g >= 0 ? '+' : '') + b.g.toFixed(1) + ' dB  '}Q ${b.q.toFixed(2)}${b.dyn && b.range ? `  dynamic, up to ${b.range > 0 ? '+' : ''}${b.range.toFixed(1)} dB` : ''}${b.on ? '' : '  (off)'}`

  useTicker(() => {
    const c = canvas.current
    if (!c) return
    if (!dirty.current && drawnSpec.current === engine.specVersion) return
    dirty.current = false; drawnSpec.current = engine.specVersion
    const dpr = Math.min(2, window.devicePixelRatio || 1)
    const w = c.clientWidth, h = c.clientHeight
    if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) { c.width = Math.round(w * dpr); c.height = Math.round(h * dpr) }
    const g = c.getContext('2d')!
    g.setTransform(dpr, 0, 0, dpr, 0, 0)
    g.clearRect(0, 0, w, h)
    const unit = w / 760            // the display was drawn for a width of 760; text and line weights follow it

    // grid
    g.lineWidth = 1; g.font = `${10 * unit}px Inter, sans-serif`; g.textBaseline = 'bottom'
    for (const hz of GRID_HZ) {
      const x = Math.round(xOf(hz, w)) + 0.5
      g.strokeStyle = 'rgba(255,255,255,0.06)'; g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke()
      g.fillStyle = 'rgba(255,255,255,0.34)'; g.fillText(hz >= 1000 ? `${hz / 1000}k` : `${hz}`, x + 4 * unit, h - 3 * unit)
    }
    for (const db of [-12, -6, 0, 6, 12]) {
      const y = Math.round(yOf(db, h)) + 0.5
      g.strokeStyle = db === 0 ? 'rgba(255,255,255,0.2)' : 'rgba(255,255,255,0.06)'
      g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke()
      if (db !== 0) { g.fillStyle = 'rgba(255,255,255,0.34)'; g.fillText(`${db > 0 ? '+' : ''}${db}`, 4 * unit, y - 2 * unit) }
    }

    // the sound itself: before the chain as a faint shape, after it as a yellow line
    const spec = engine.spec
    const specY = (db: number) => h - ((Math.max(-90, Math.min(-6, db)) + 90) / 84) * h
    const live = performance.now() - engine.frameAt < 800
    if (spec && live) {
      const n = spec.pre.length
      g.beginPath(); g.moveTo(0, h)
      for (let i = 0; i < n; i++) g.lineTo((i / (n - 1)) * w, specY(spec.pre[i]))
      g.lineTo(w, h); g.closePath(); g.fillStyle = 'rgba(255,255,255,0.07)'; g.fill()
      g.beginPath()
      for (let i = 0; i < n; i++) { const x = (i / (n - 1)) * w, y = specY(spec.post[i]); if (i === 0) g.moveTo(x, y); else g.lineTo(x, y) }
      g.strokeStyle = 'rgba(251,242,13,0.6)'; g.lineWidth = 1.4 * unit; g.stroke()
    }

    const state = engine.eq
    if (!state) return
    // the EQ's response, as the engine works it out
    const n = state.curve.length
    const zero = yOf(0, h)
    g.beginPath()
    for (let i = 0; i < n; i++) { const x = (i / (n - 1)) * w, y = yOf(Math.max(-RANGE_DB - 4, Math.min(RANGE_DB + 4, state.curve[i])), h); if (i === 0) g.moveTo(x, y); else g.lineTo(x, y) }
    g.strokeStyle = state.on ? '#f6f6f1' : 'rgba(246,246,241,0.35)'
    g.lineWidth = 2.2 * unit; g.setLineDash(state.on ? [] : [6 * unit, 5 * unit]); g.stroke(); g.setLineDash([])
    g.lineTo(w, zero); g.lineTo(0, zero); g.closePath()
    g.fillStyle = state.on ? 'rgba(251,242,13,0.10)' : 'rgba(255,255,255,0.03)'; g.fill()

    // Dynamic bands have no fixed gain, so the white curve alone shows them as flat. The dashed line is where the
    // EQ goes when every dynamic band is working fully, and the shading between the two is their travel.
    if (state.reach && state.on) {
      const yAt = (v: number) => yOf(Math.max(-RANGE_DB - 4, Math.min(RANGE_DB + 4, v)), h)
      g.beginPath()
      for (let i = 0; i < n; i++) { const x = (i / (n - 1)) * w; if (i === 0) g.moveTo(x, yAt(state.curve[i])); else g.lineTo(x, yAt(state.curve[i])) }
      for (let i = n - 1; i >= 0; i--) g.lineTo((i / (n - 1)) * w, yAt(state.reach[i]))
      g.closePath(); g.fillStyle = 'rgba(251,242,13,0.16)'; g.fill()
      g.beginPath()
      for (let i = 0; i < n; i++) { const x = (i / (n - 1)) * w, y = yAt(state.reach[i]); if (i === 0) g.moveTo(x, y); else g.lineTo(x, y) }
      g.strokeStyle = 'rgba(251,242,13,0.9)'; g.lineWidth = 1.5 * unit; g.setLineDash([5 * unit, 4 * unit]); g.stroke(); g.setLineDash([])
    }

    // one point for each band
    g.font = `600 ${10.5 * unit}px Inter, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'
    state.bands.forEach((b, i) => {
      const held = drag.current?.band === i
      const x = xOf(held ? drag.current!.hz : b.f, w)
      const y = yOf(CUT_TYPES.has(b.type) ? 0 : held ? drag.current!.db : b.g, h)
      const r = (held || hover.current === i ? 11 : 9) * unit
      if (b.on && b.dyn && b.range && !CUT_TYPES.has(b.type)) {
        // a dynamic band: a stem down to the end of its travel, and a marker riding it as the band moves
        const end = yOf(b.g + b.range, h)
        g.strokeStyle = 'rgba(251,242,13,0.75)'; g.lineWidth = 2 * unit
        g.beginPath(); g.moveTo(x, y); g.lineTo(x, end); g.stroke()
        g.beginPath(); g.moveTo(x - 5 * unit, end); g.lineTo(x + 5 * unit, end); g.stroke()
        const moving = live ? (engine.spec?.dyn?.[i] ?? 0) : 0
        if (Math.abs(moving) > 0.05) { g.beginPath(); g.arc(x, yOf(b.g + moving, h), 4.5 * unit, 0, Math.PI * 2); g.fillStyle = '#ffffff'; g.fill() }
      }
      g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2)
      if (b.on) { g.fillStyle = '#fbf20d'; g.shadowColor = '#fbf20d'; g.shadowBlur = held ? 16 : 8; g.fill(); g.shadowBlur = 0; g.fillStyle = '#0a0a0a' }
      else { g.strokeStyle = 'rgba(255,255,255,0.38)'; g.lineWidth = 1.4 * unit; g.stroke(); g.fillStyle = 'rgba(255,255,255,0.5)' }
      g.fillText(String(i + 1), x, y + 0.5)
    })
    g.textAlign = 'start'
  }, 30)

  // the wheel changes the width of the band under the pointer
  useEffect(() => {
    const c = canvas.current
    if (!c) return
    const onWheel = (e: WheelEvent) => {
      const r = c.getBoundingClientRect()
      const band = bandAt(e.clientX - r.left, e.clientY - r.top, r.width, r.height)
      if (band < 0) return
      e.preventDefault()
      const id = eqId(band, 'Q')
      const q = engine.values.get(id)?.[0] ?? engine.eq?.bands[band].q ?? 1
      engine.begin(id)
      engine.setReal(id, Math.min(18, Math.max(0.1, q * Math.pow(2, -Math.sign(e.deltaY) * 0.25))))
      window.clearTimeout(wheelTimer.current)
      wheelTimer.current = window.setTimeout(() => engine.end(id), 350)
    }
    c.addEventListener('wheel', onWheel, { passive: false })
    return () => c.removeEventListener('wheel', onWheel)
  }, [])

  const local = (e: React.PointerEvent | React.MouseEvent) => {
    const r = canvas.current!.getBoundingClientRect()
    return { x: e.clientX - r.left, y: e.clientY - r.top, w: r.width, h: r.height }
  }

  return (
    <div className="display">
      <canvas
        ref={canvas}
        className="display-canvas"
        aria-label="Equaliser. Drag a numbered point to change that band."
        onPointerDown={(e) => {
          const p = local(e)
          const band = bandAt(p.x, p.y, p.w, p.h)
          if (band < 0) return
          e.currentTarget.setPointerCapture(e.pointerId)
          const b = engine.eq!.bands[band]
          drag.current = { band, hz: b.f, db: b.g }
          engine.begin(eqId(band, 'Freq')); engine.begin(eqId(band, 'Gain'))
          dirty.current = true
        }}
        onPointerMove={(e) => {
          const p = local(e)
          const d = drag.current
          if (!d) {
            const band = bandAt(p.x, p.y, p.w, p.h)
            if (band !== hover.current) { hover.current = band; dirty.current = true; setReadout(band >= 0 && engine.eq ? describe(engine.eq.bands[band], band) : '') }
            return
          }
          d.hz = hzOf(p.x, p.w); d.db = dbOf(p.y, p.h)
          engine.setReal(eqId(d.band, 'Freq'), d.hz); engine.setReal(eqId(d.band, 'Gain'), d.db)
          if (engine.eq) setReadout(describe({ ...engine.eq.bands[d.band], f: d.hz, g: d.db }, d.band))
          dirty.current = true
        }}
        onPointerUp={() => {
          const d = drag.current
          if (!d) return
          engine.end(eqId(d.band, 'Freq')); engine.end(eqId(d.band, 'Gain'))
          drag.current = null; dirty.current = true
        }}
        onPointerCancel={() => {
          const d = drag.current
          if (d) { engine.end(eqId(d.band, 'Freq')); engine.end(eqId(d.band, 'Gain')); drag.current = null }
        }}
        onPointerLeave={() => { if (!drag.current && hover.current >= 0) { hover.current = -1; dirty.current = true; setReadout('') } }}
        onDoubleClick={(e) => {
          const p = local(e)
          const state = engine.eq
          if (!state) return
          const band = bandAt(p.x, p.y, p.w, p.h)
          if (band >= 0) { engine.tap(eqId(band, 'On'), state.bands[band].on ? 0 : 1); return }
          // an empty spot: the first band that is off is switched on there
          const free = state.bands.findIndex((b) => !b.on)
          if (free < 0) return
          engine.tap(eqId(free, 'Freq'), hzOf(p.x, p.w)); engine.tap(eqId(free, 'Gain'), dbOf(p.y, p.h)); engine.tap(eqId(free, 'On'), 1)
          if (!state.on) engine.tap('eqEnabled', 1)
        }}
      />
      <div className="display-caption">
        <span className="display-title">EQ</span>
        <span className="display-read">{readout || (eq ? `${eq.bands.filter((b) => b.on).length} of 8 bands on${eq.bands.some((b) => b.on && b.dyn) ? `, ${eq.bands.filter((b) => b.on && b.dyn).length} dynamic (dashed: where they reach)` : ''}${eq.on ? '' : '  (EQ is off)'}` : 'Waiting for the engine')}</span>
      </div>
    </div>
  )
}

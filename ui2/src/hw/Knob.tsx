import { useEffect, useRef } from 'react'
import { engine, useParam } from '../bridge/engine'

export type KnobSize = 'lg' | 'md' | 'sm'

// The knob itself: turned metal, a lit pointer, a legend and a small window with the value. It knows nothing
// about what it controls. `n` is its position from 0 to 1; the owner is told when it is pressed, moved (with the
// new position) and let go.
export function Dial({ n, text, label, name, size = 'lg', onStart, onMove, onEnd, onReset }: {
  n: number; text: string; label: string; name?: string; size?: KnobSize
  onStart: () => void; onMove: (n: number) => void; onEnd: () => void; onReset?: () => void
}) {
  const el = useRef<HTMLDivElement>(null)
  const drag = useRef<{ y: number; n: number } | null>(null)
  const wheelTimer = useRef(0)
  const live = useRef({ n, onStart, onMove, onEnd })
  live.current = { n, onStart, onMove, onEnd }

  // a wheel listener that may stop the page from scrolling has to be attached by hand
  useEffect(() => {
    const node = el.current
    if (!node) return
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      const c = live.current
      if (!wheelTimer.current) c.onStart()
      c.onMove(Math.min(1, Math.max(0, c.n - Math.sign(e.deltaY) * (e.shiftKey ? 0.004 : 0.02))))
      window.clearTimeout(wheelTimer.current)
      wheelTimer.current = window.setTimeout(() => { wheelTimer.current = 0; live.current.onEnd() }, 350)
    }
    node.addEventListener('wheel', onWheel, { passive: false })
    return () => { node.removeEventListener('wheel', onWheel); if (wheelTimer.current) { window.clearTimeout(wheelTimer.current); wheelTimer.current = 0; live.current.onEnd() } }
  }, [])

  const nudge = (by: number) => { onStart(); onMove(Math.min(1, Math.max(0, n + by))); onEnd() }
  return (
    <div className={`control control-${size}`}>
      <div
        ref={el}
        className="knob"
        role="slider"
        tabIndex={0}
        aria-label={name ?? label}
        aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(n * 100)} aria-valuetext={text}
        onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); drag.current = { y: e.clientY, n }; onStart() }}
        onPointerMove={(e) => {
          if (!drag.current) return
          onMove(Math.min(1, Math.max(0, drag.current.n + (drag.current.y - e.clientY) / (e.shiftKey ? 900 : 180))))
        }}
        onPointerUp={() => { if (drag.current) { drag.current = null; onEnd() } }}
        onPointerCancel={() => { if (drag.current) { drag.current = null; onEnd() } }}
        onDoubleClick={() => onReset?.()}
        onKeyDown={(e) => {
          if (e.key === 'ArrowUp' || e.key === 'ArrowRight') { e.preventDefault(); nudge(e.shiftKey ? 0.002 : 0.01) }
          if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') { e.preventDefault(); nudge(e.shiftKey ? -0.002 : -0.01) }
        }}
      >
        <div className="knob-skirt" />
        <div className="knob-cap" />
        {/* only the pointer turns: the light on the metal stays where the light is */}
        <div className="knob-turn" style={{ transform: `rotate(${-135 + n * 270}deg)` }}>
          <div className="knob-mark" />
        </div>
      </div>
      <div className="legend">{label}</div>
      <div className="lcd lcd-small">{text}</div>
    </div>
  )
}

// A knob bound to one engine parameter. Dragging it is one gesture as far as the host is concerned: it starts
// when the knob is pressed and ends when it is let go, so automation is written properly.
export function Knob({ id, label, size = 'lg' }: { id: string; label?: string; size?: KnobSize }) {
  const { value, meta } = useParam(id)
  useEffect(() => { engine.want([id]) }, [id])
  useEffect(() => () => engine.end(id), [id])
  return (
    <Dial
      n={value?.[1] ?? 0} text={value?.[2] ?? '--'} label={label ?? meta?.name ?? ''} name={meta?.name} size={size}
      onStart={() => engine.begin(id)} onMove={(n) => engine.setNorm(id, n)} onEnd={() => engine.end(id)}
      onReset={() => { if (meta) { engine.begin(id); engine.setNorm(id, meta.defN); engine.end(id) } }}
    />
  )
}

// A knob that belongs to a lesson, not to the plugin: it turns a number the lesson owns. `curve` above 1 gives
// the low end of the range more of the travel (times and frequencies).
export function FreeKnob({ value, min, max, curve = 1, def, label, format, size = 'md', onChange }: {
  value: number; min: number; max: number; curve?: number; def?: number; label: string; format: (v: number) => string; size?: KnobSize; onChange: (v: number) => void
}) {
  const toN = (v: number) => Math.pow(Math.min(1, Math.max(0, (v - min) / (max - min))), 1 / curve)
  const fromN = (n: number) => min + Math.pow(n, curve) * (max - min)
  return (
    <Dial n={toN(value)} text={format(value)} label={label} size={size}
      onStart={() => {}} onMove={(n) => onChange(fromN(n))} onEnd={() => {}} onReset={() => { if (def !== undefined) onChange(def) }} />
  )
}

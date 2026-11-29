import { useEffect, useRef } from 'react'
import { engine, useParam } from '../bridge/engine'

// A turned-metal knob bound to one engine parameter. Dragging it is one gesture as far as the host is
// concerned: it starts when the knob is pressed and ends when it is let go, so automation is written properly.
export function Knob({ id, label }: { id: string; label: string }) {
  const { value, meta } = useParam(id)
  const el = useRef<HTMLDivElement>(null)
  const drag = useRef<{ y: number; n: number } | null>(null)
  const wheelTimer = useRef(0)
  useEffect(() => { engine.want([id]) }, [id])

  const n = value?.[1] ?? 0
  const set = (next: number) => engine.setNorm(id, next)
  const nudge = (by: number) => { engine.begin(id); set(n + by); engine.end(id) }

  // a wheel listener that may stop the page from scrolling has to be attached by hand
  useEffect(() => {
    const node = el.current
    if (!node) return
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      engine.begin(id)
      engine.setNorm(id, (engine.values.get(id)?.[1] ?? 0) - Math.sign(e.deltaY) * (e.shiftKey ? 0.004 : 0.02))
      window.clearTimeout(wheelTimer.current)
      wheelTimer.current = window.setTimeout(() => engine.end(id), 350)
    }
    node.addEventListener('wheel', onWheel, { passive: false })
    return () => { node.removeEventListener('wheel', onWheel); window.clearTimeout(wheelTimer.current); engine.end(id) }
  }, [id])

  return (
    <div className="control">
      <div
        ref={el}
        className="knob"
        role="slider"
        tabIndex={0}
        aria-label={meta?.name ?? label}
        aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(n * 100)} aria-valuetext={value?.[2] ?? ''}
        onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); drag.current = { y: e.clientY, n }; engine.begin(id) }}
        onPointerMove={(e) => {
          if (!drag.current) return
          const travel = (drag.current.y - e.clientY) / (e.shiftKey ? 900 : 180)
          set(drag.current.n + travel)
        }}
        onPointerUp={() => { drag.current = null; engine.end(id) }}
        onPointerCancel={() => { drag.current = null; engine.end(id) }}
        onDoubleClick={() => { if (meta) { engine.begin(id); set(meta.defN); engine.end(id) } }}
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
      <div className="lcd lcd-small">{value?.[2] ?? '--'}</div>
    </div>
  )
}

import { useEffect } from 'react'
import { engine, useParam } from '../bridge/engine'

// A control with named positions (a style, a type, a mode). With a few short names it is a row of keys, one
// lit; with more it is a small window showing the name, stepped through with the two keys beside it.
export function Choice({ id, label, keys }: { id: string; label?: string; keys?: boolean }) {
  const { value, meta } = useParam(id)
  useEffect(() => { engine.want([id]) }, [id])
  const names = meta?.choices ?? []
  const at = Math.round(value?.[0] ?? 0)
  const asKeys = keys ?? (names.length > 0 && names.length <= 5 && names.join('').length <= 30)
  const title = label ?? meta?.name ?? ''
  if (asKeys)
    return (
      <div className="choice" role="group" aria-label={meta?.name ?? title} data-help={meta?.help ? `${meta.name}\n${meta.help}` : undefined}>
        {title && <span className="legend">{title}</span>}
        <div className="segment-keys choice-keys">
          {names.map((n, i) => <button key={n} aria-pressed={i === at} onClick={() => engine.tap(id, i)}>{n}</button>)}
        </div>
      </div>
    )
  const step = (by: number) => { if (names.length) engine.tap(id, (at + by + names.length) % names.length) }
  return (
    <div className="choice choice-step" role="group" aria-label={meta?.name ?? title} data-help={meta?.help ? `${meta.name}\n${meta.help}` : undefined}>
      {title && <span className="legend">{title}</span>}
      <div className="stepper">
        <button aria-label="Previous" onClick={() => step(-1)}>‹</button>
        <span className="lcd lcd-small stepper-read" title={value?.[2] ?? ''}>{value?.[2] ?? '--'}</span>
        <button aria-label="Next" onClick={() => step(1)}>›</button>
      </div>
    </div>
  )
}

import { useEffect, type ReactNode } from 'react'
import { engine, useParam } from '../bridge/engine'

// One tool of the chain as a module of the unit: a plate with its name, its own power key with a lamp, and
// its controls. A module that is switched off stays fully usable (it can be set up before it is switched in)
// but its legends dim, the way an unlit section of a console reads.
export function Module({ title, power, inverted = false, tools, children, className = '' }: {
  title: string; power?: string; inverted?: boolean; tools?: ReactNode; children: ReactNode; className?: string
}) {
  const { value } = useParam(power ?? '')
  useEffect(() => { if (power) engine.want([power]) }, [power])
  const raw = (value?.[0] ?? 0) > 0.5
  const on = power ? (inverted ? !raw : raw) : true
  return (
    <section className={`module ${className}`} data-on={on || undefined} aria-label={title}>
      <header className="module-head">
        {power && (
          <button className="power" aria-pressed={on} aria-label={`${title} ${on ? 'on' : 'off'}`} onClick={() => engine.tap(power, raw ? 0 : 1)}>
            <i className="power-lamp" />
          </button>
        )}
        <h2 className="module-title">{title}</h2>
        {tools && <div className="module-tools">{tools}</div>}
      </header>
      <div className="module-body">{children}</div>
    </section>
  )
}

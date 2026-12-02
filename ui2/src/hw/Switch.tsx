import { useEffect } from 'react'
import { engine, useParam } from '../bridge/engine'

// An illuminated push switch bound to an on/off parameter. `inverted` is for Bypass, whose lamp is lit when
// the plugin is working (bypass off).
export function Switch({ id, label, inverted = false }: { id: string; label: string; inverted?: boolean }) {
  const { value, meta } = useParam(id)
  useEffect(() => { engine.want([id]) }, [id])
  const on = (value?.[0] ?? 0) > 0.5
  const lit = inverted ? !on : on
  return (
    <button className="switch" aria-pressed={lit} data-help={meta?.help ? `${meta.name}\n${meta.help}` : undefined} onClick={() => engine.tap(id, on ? 0 : 1)}>
      <span className="switch-lamp" data-lit={lit || undefined} />
      <span className="legend">{label}</span>
    </button>
  )
}

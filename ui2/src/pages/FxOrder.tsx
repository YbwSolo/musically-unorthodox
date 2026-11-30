import { useEffect } from 'react'
import { engine, useParam } from '../bridge/engine'
import { FX_TOOLS, decodeOrder, encodeOrder } from './orderCode'

// The order the in-line FX tools run in, left to right. Moving one a place is one change to the engine's own
// order parameter, so it automates, undoes and saves like any other control.
export function FxOrder() {
  const { value } = useParam('fxOrder')
  useEffect(() => { engine.want(['fxOrder']) }, [])
  const order = decodeOrder(value?.[0] ?? 0)
  const move = (at: number, by: number) => {
    const next = order.slice(), to = at + by
    if (to < 0 || to >= next.length) return
    ;[next[at], next[to]] = [next[to], next[at]]
    engine.begin('fxOrder'); engine.setReal('fxOrder', encodeOrder(next)); engine.end('fxOrder')
  }
  return (
    <div className="fx-order" data-help={'Order of the effects\nThe sound runs through these six tools from left to right. Order changes the result: a reverb before the lo-fi gets crushed with the voice, a reverb after it stays clean. Use the arrows to move a tool earlier or later.'}>
      <span className="legend">Order</span>
      {order.map((tool, i) => (
        <span className="fx-step" key={tool}>
          <button aria-label={`Move ${FX_TOOLS[tool]} earlier`} disabled={i === 0} onClick={() => move(i, -1)}>‹</button>
          <b>{FX_TOOLS[tool]}</b>
          <button aria-label={`Move ${FX_TOOLS[tool]} later`} disabled={i === order.length - 1} onClick={() => move(i, 1)}>›</button>
        </span>
      ))}
    </div>
  )
}

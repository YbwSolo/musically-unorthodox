import { useEffect, useState } from 'react'
import { engine, useEq, useNote } from '../bridge/engine'
import { EqDisplay } from '../eq/EqDisplay'
import { Control } from '../hw/Control'
import { Switch } from '../hw/Switch'

// The EQ with every setting of every band: the display to drag on, a key for each band, and the chosen band's
// controls underneath.
export function EqPage() {
  const eq = useEq()
  const [band, setBand] = useState(1)
  const note = useNote()
  useEffect(() => { engine.want(['eqEnabled', 'eqAutoGain']) }, [])
  const b = eq?.bands[band]
  const cut = b ? b.type === 0 || b.type === 4 : false
  const said = note && (note.name === 'tone.fit' || note.name === 'eq.reset') && performance.now() - note.at < 9000 ? note.text : ''
  const p = (what: string) => `eqB${band}${what}`
  return (
    <div className="page page-eq">
      <EqDisplay />
      <div className="eq-bands" role="group" aria-label="Bands">
        <Switch id="eqEnabled" label="EQ" />
        {Array.from({ length: 8 }, (_, i) => (
          <button key={i} className="band-key" aria-pressed={i === band} data-on={eq?.bands[i]?.on || undefined} onClick={() => setBand(i)}>
            <i className="rail-lamp" data-lit={eq?.bands[i]?.on || undefined} /><span>{i + 1}</span>
          </button>
        ))}
        <Switch id="eqAutoGain" label="Match level" />
        <button className="plate-button plate-small" onClick={() => engine.action('tone.fit')}>Fit to this voice</button>
        <button className="plate-button plate-small" onClick={() => engine.action('eq.reset')}>Reset</button>
      </div>
      <div className="eq-strip" key={band}>
        <Control id={p('On')} label={`Band ${band + 1}`} />
        <Control id={p('Type')} label="Shape" />
        <Control id={p('Freq')} label="Frequency" size="md" />
        {!cut && <Control id={p('Gain')} label="Gain" size="md" />}
        <Control id={p('Q')} label="Width" size="md" />
        {cut && <Control id={p('Slope')} label="Slope" />}
        <Control id={p('Mode')} label="Channel" />
        {!cut && <Control id={p('Dyn')} label="Dynamic" />}
        {!cut && b?.dyn && <Control id={p('Thr')} label="Threshold" size="sm" />}
        {!cut && b?.dyn && <Control id={p('Range')} label="Range" size="sm" />}
      </div>
      {said && <p className="page-foot" role="status">{said}</p>}
    </div>
  )
}

import { EqDisplay } from '../eq/EqDisplay'
import { Circuit } from '../hw/Circuit'
import { Knob } from '../hw/Knob'
import { Switch } from '../hw/Switch'
import { useState } from 'react'
import { useSession } from '../bridge/engine'
import { SessionPanel } from './SessionPanel'

// The whole chain at a glance: the EQ, the signal path with what is switched in, and the controls reached for most.
export function OverviewPage() {
  const session = useSession()
  const count = session?.tracks.length ?? 1
  // with the plugin on several tracks the page opens on the session; the choice made by hand is kept after that
  const [chosen, setChosen] = useState<'eq' | 'session' | null>(null)
  const show = chosen ?? (count > 1 ? 'session' : 'eq')
  return (
    <div className="page page-overview">
      <div className="overview-top">
        {show === 'eq' ? <EqDisplay /> : <SessionPanel />}
        <div className="segment-keys overview-switch" role="group" aria-label="What the display shows">
          <button aria-pressed={show === 'eq'} onClick={() => setChosen('eq')}>This track</button>
          <button aria-pressed={show === 'session'} onClick={() => setChosen('session')}>Session{count > 1 ? ` · ${count}` : ''}</button>
        </div>
      </div>
      <Circuit />
      <div className="controls">
        <div className="group">
          <Switch id="eqEnabled" label="EQ" />
          <Switch id="compEnabled" label="Comp" />
          <Switch id="satOn" label="Sat" />
          <Switch id="rvOn" label="Reverb" />
        </div>
        <div className="group knobs">
          <Knob id="compThreshold" label="Threshold" />
          <Knob id="compRatio" label="Ratio" />
          <Knob id="satDrive" label="Drive" />
          <Knob id="rvMix" label="Reverb" />
          <Knob id="outputGain" label="Output" />
        </div>
      </div>
    </div>
  )
}
